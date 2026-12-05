/**
 * Netlify Function（Functions v2 / ESM）
 * ------------------------------------------------------------------
 * 与 server.js 同一套核心逻辑（lib/upstream.mjs），区别只有一点：
 * 这里没有 ffmpeg 二进制，所以 /api/download?fmt=mp3 只做「原样转发」，
 * 并回一个 X-Transcode: none —— 前端收到后自动用浏览器里的 ffmpeg.wasm 转码。
 */
import {
  listSources,
  search,
  recommend,
  suggest,
  resolveSong,
  getLyrics,
  openStream,
  pickQuality,
  extOfType,
  contentTypeOfType,
  safeName,
  contentDisposition,
  assertAllowedUrl,
  sourceOf,
  UA,
} from '../../lib/upstream.mjs';
import { recordVisit } from '../../lib/visits.mjs';

export const config = { path: '/api/*' };

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export default async function handler(req) {
  const url = new URL(req.url);
  const orig = req.headers.get('x-nf-original-request-path');
  const q = url.searchParams;
  /* 路由段：线上 req.url 就是站点地址；Netlify CLI 本地模拟时真实路径在
   * x-nf-original-request-path 头里。统一收成 /api/<name>，
   * /api/search、/api/search/、/.netlify/functions/api/search（redirect 转发后的形态）
   * 以及裸 /api 全都认 */
  const raw = orig || url.pathname;
  const seg = /\/api(?:\/([^/?#]*))?\/?$/.exec(raw);
  const pathname = seg === null ? raw : seg[1] ? `/api/${seg[1]}` : '/api';

  try {
    if (pathname === '/api' || pathname === '/api/health') {
      return json({
        ok: true,
        engine: 'netlify',
        transcode: 'none',
        clientTranscode: true,
        sources: listSources(),
      });
    }

    if (pathname === '/api/sources') return json({ ok: true, sources: listSources() });

    if (pathname === '/api/visits') {
      if (req.method !== 'POST') return json({ ok: false, error: 'Method Not Allowed' }, 405);
      return json(await recordVisit());
    }

    if (pathname === '/api/search') {
      const r = await search({ key: (q.get('key') || '').trim(), page: q.get('pn') || 1, source: q.get('source') });
      return json({ ok: true, ...r });
    }

    if (pathname === '/api/recommend') {
      const r = await recommend({ page: q.get('pn') || 1 });
      return json({ ok: true, ...r });
    }

    if (pathname === '/api/suggest') {
      const r = await suggest({ key: (q.get('key') || '').trim() });
      return json({ ok: true, ...r });
    }

    if (pathname === '/api/song') {
      const r = await resolveSong({ id: q.get('id'), source: q.get('source'), plat: q.get('plat') || '', fresh: q.get('fresh') === '1' });
      return json({ ok: true, ...r });
    }

    if (pathname === '/api/lyrics') {
      const r = await getLyrics({
        id: q.get('id'),
        source: q.get('source'),
        plat: q.get('plat') || '',
        title: q.get('title') || '',
        artist: q.get('artist') || '',
        dur: q.get('dur') || 0,
      });
      return json({ ok: true, ...r });
    }

    if (pathname === '/api/stream') {
      const u = q.get('u');
      if (!u) return json({ ok: false, error: '缺少 u' }, 400);
      const { res } = await openStream(u, req.headers.get('range'));
      if (!res.ok && res.status !== 206) {
        return json({ ok: false, error: `音频源返回 ${res.status}` }, 502);
      }
      const headers = {
        'content-type': res.headers.get('content-type') || 'application/octet-stream',
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
      };
      for (const k of ['content-length', 'content-range']) {
        const v = res.headers.get(k);
        if (v) headers[k] = v;
      }
      return new Response(res.body, { status: res.status, headers });
    }

    if (pathname === '/api/download') {
      const id = q.get('id');
      const src = sourceOf(q.get('source'));
      const wantType = (q.get('type') || '').toLowerCase();
      const fmt = (q.get('fmt') || 'mp3').toLowerCase();
      const title = safeName(q.get('title') || 'audio');
      const artist = safeName(q.get('artist') || '');
      if (!id) return json({ ok: false, error: '缺少 id' }, 400);

      const resolved = await resolveSong({ id, source: src.key, plat: q.get('plat') || '', fresh: q.get('fresh') === '1' });
      const picked = pickQuality(resolved.qualities, wantType || resolved.qualities[0].type);
      const srcType = String(picked.type || 'mp3').toLowerCase();
      const wantMp3 = fmt !== 'original';
      const alreadyMp3 = srcType === 'mp3';
      const ext = wantMp3 && !alreadyMp3 ? 'mp3' : extOfType(srcType);

      assertAllowedUrl(picked.url);
      const up = await fetch(picked.url, {
        headers: {
          'user-agent': UA,
          referer: 'https://www.feiniaoyun.top/',
        },
        redirect: 'follow',
      });
      if (!up.ok) return json({ ok: false, error: `音频源返回 ${up.status}` }, 502);

      const filename = `${[artist, title].filter(Boolean).join(' - ') || title}.${ext}`;
      const headers = {
        'content-type': wantMp3 && !alreadyMp3 ? 'audio/mpeg' : contentTypeOfType(srcType),
        'content-disposition': contentDisposition(filename),
        'cache-control': 'no-store',
        'x-transcode': alreadyMp3 || !wantMp3 ? 'pass' : 'none',
        'x-audio-type': srcType,
        'x-audio-size': picked.size || '',
      };
      /* 原样转发拿不到总长时给个估算值，前端据此画进度 */
      const durSec = Number(q.get('dur')) || 0;
      const estBitrate = /^\d+k$/.test(q.get('bitrate') || '320k') ? parseInt(q.get('bitrate'), 10) * 1000 : 320000;
      if (durSec > 1) headers['x-audio-estimate'] = String(Math.round((durSec * estBitrate) / 8));
      const len = up.headers.get('content-length');
      if (len) headers['content-length'] = len;
      return new Response(up.body, { status: 200, headers });
    }

    return json({ ok: false, error: '未知接口 ' + pathname }, 404);
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) }, (err && err.status) || 500);
  }
}

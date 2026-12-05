#!/usr/bin/env node
/**
 * unknown 音乐搜索 · 本地 / 自建服务器
 * ------------------------------------------------------------------
 * 静态站点 + 三个代理接口，转码用本机 ffmpeg（比浏览器 wasm 快得多）。
 *
 * 接口：
 *   GET /api/health
 *   GET /api/sources
 *   GET /api/search?key=&pn=&source=
 *   GET /api/recommend?pn=
 *   GET /api/suggest?key=
 *   GET /api/song?id=&source=&fresh=
 *   GET /api/lyrics?id=&source=
 *   GET /api/stream?u=            透传 Range，可拖动进度
 *   GET /api/download?id=&source=&type=&fmt=mp3|original&bitrate=
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  FEINIAO,
  sourceOf,
  listSources,
  search as coreSearch,
  recommend as coreRecommend,
  suggest as coreSuggest,
  resolveSong,
  getLyrics,
  openStream,
  pickQuality,
  extOfType,
  contentTypeOfType,
  safeName,
  contentDisposition,
  assertAllowedUrl,
  audioHeaders,
} from './lib/upstream.mjs';
import { recordVisit } from './lib/visits.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 5178);
const HOST = process.env.HOST || '0.0.0.0';

/* ------------------------------------------------------------------ */
/* ffmpeg                                                              */
/* ------------------------------------------------------------------ */
function resolveFfmpeg() {
  const cands = [
    process.env.FFMPEG_PATH,
    path.join(__dirname, 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
    path.join(__dirname, 'node_modules', '@ffmpeg-installer', 'linux-x64', 'ffmpeg'),
  ];
  for (const c of cands) if (c && fs.existsSync(c)) return c;
  const pnpmDir = path.join(__dirname, 'node_modules', '.pnpm');
  if (fs.existsSync(pnpmDir)) {
    for (const d of fs.readdirSync(pnpmDir)) {
      if (!d.startsWith('@ffmpeg-installer')) continue;
      for (const sub of ['win32-x64', 'linux-x64', 'darwin-x64']) {
        for (const bin of ['ffmpeg.exe', 'ffmpeg']) {
          const p = path.join(pnpmDir, d, 'node_modules', '@ffmpeg-installer', sub, bin);
          if (fs.existsSync(p)) return p;
        }
      }
    }
  }
  return 'ffmpeg';
}
const FFMPEG = resolveFfmpeg();
const HAS_FFMPEG = FFMPEG.includes(path.sep) ? fs.existsSync(FFMPEG) : false;

/* ------------------------------------------------------------------ */
/* 响应工具                                                            */
/* ------------------------------------------------------------------ */
function sendJSON(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

async function pipeBody(res, body) {
  if (!body) return res.end();
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) await new Promise((r) => res.once('drain', r));
    }
  } catch {
    /* 客户端取消 / 切歌 */
  } finally {
    res.end();
  }
}

/* ------------------------------------------------------------------ */
/* 音频流代理                                                          */
/* ------------------------------------------------------------------ */
async function handleStream(req, res, u) {
  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });
  let out;
  try {
    out = await openStream(u, req.headers.range, ac.signal);
  } catch (e) {
    return sendJSON(res, 502, { ok: false, error: '音频源不可用：' + e.message });
  }
  const up = out.res;
  if (!up.ok && up.status !== 206) {
    return sendJSON(res, 502, { ok: false, error: `音频源返回 ${up.status}，链接可能已过期` });
  }
  const headers = {
    'Content-Type': up.headers.get('content-type') || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  };
  const range = up.headers.get('content-range');
  const len = up.headers.get('content-length') || (() => {
    const m = range && /^bytes\s+(\d+)-(\d+)\//i.exec(range);
    return m ? String(Number(m[2]) - Number(m[1]) + 1) : '';
  })();
  if (len) headers['Content-Length'] = len;
  if (range) headers['Content-Range'] = range;
  res.writeHead(up.status, headers);
  await pipeBody(res, up.body);
}

/* ------------------------------------------------------------------ */
/* 下载：原格式 / 转 MP3                                               */
/* ------------------------------------------------------------------ */
async function handleDownload(req, res, q) {
  const id = q.get('id');
  const source = q.get('source') || 'kuwo';
  const wantType = (q.get('type') || '').toLowerCase();
  const fmt = (q.get('fmt') || 'mp3').toLowerCase();
  const title = safeName(q.get('title') || 'audio');
  const artist = safeName(q.get('artist') || '');
  const album = safeName(q.get('album') || '');
  const bitrate = /^\d{2,3}k$/.test(q.get('bitrate') || '') ? q.get('bitrate') : '320k';
  if (!id) return sendJSON(res, 400, { ok: false, error: '缺少 id' });

  const src = sourceOf(source);
  const resolved = await resolveSong({ id, source: src.key, plat: q.get('plat') || '', fresh: q.get('fresh') === '1' });
  const picked = pickQuality(resolved.qualities, wantType || resolved.qualities[0].type);
  const srcType = String(picked.type || 'mp3').toLowerCase();
  const wantMp3 = fmt !== 'original';
  const alreadyMp3 = srcType === 'mp3';

  const ext = wantMp3 && !alreadyMp3 && HAS_FFMPEG ? 'mp3' : extOfType(srcType);
  const filename = `${[artist, title].filter(Boolean).join(' - ') || title}.${ext}`;
  const baseHeaders = {
    'Content-Disposition': contentDisposition(filename),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'X-Audio-Type': srcType,
    'X-Audio-Size': picked.size || '',
  };
  /* 直链拿不到总长时，给前端一个估算值：时长 × 码率 / 8 */
  const durSec = Number(q.get('dur')) || 0;
  const estBitrate = /^\d+k$/.test(bitrate) ? parseInt(bitrate, 10) * 1000 : 320000;
  if (durSec > 1) baseHeaders['X-Audio-Estimate'] = String(Math.round((durSec * estBitrate) / 8));

  /* 原样转发 */
  if (!wantMp3 || alreadyMp3 || !HAS_FFMPEG) {
    assertAllowedUrl(picked.url);
    const up = await fetch(picked.url, {
      headers: {
        ...audioHeaders(),
        Referer: FEINIAO + '/',
      },
      redirect: 'follow',
    });
    if (!up.ok) return sendJSON(res, 502, { ok: false, error: `音频源返回 ${up.status}` });
    const headers = {
      ...baseHeaders,
      'Content-Type': contentTypeOfType(srcType),
      'X-Transcode': alreadyMp3 || !wantMp3 ? 'pass' : 'none',
    };
    const len = up.headers.get('content-length');
    if (len) headers['Content-Length'] = len;
    res.writeHead(200, headers);
    return pipeBody(res, up.body);
  }

  /* ffmpeg 转码：直读远端，边转边发 */
  assertAllowedUrl(picked.url);
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-i',
    picked.url,
    '-vn',
    '-map',
    '0:a:0',
    '-ac',
    '2',
    '-acodec',
    'libmp3lame',
    '-b:a',
    bitrate,
    '-id3v2_version',
    '3',
    '-metadata',
    `title=${title}`,
  ];
  if (artist) args.push('-metadata', `artist=${artist}`);
  if (album) args.push('-metadata', `album=${album}`);
  args.push('-f', 'mp3', 'pipe:1');

  const ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let aborted = false;
  const kill = () => {
    if (aborted) return;
    aborted = true;
    try {
      ff.kill('SIGKILL');
    } catch {}
  };
  res.on('close', () => {
    if (!res.writableEnded) kill();
  });

  let stderr = '';
  ff.stderr.on('data', (d) => {
    stderr += d.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-2000);
  });
  ff.once('error', (e) => {
    if (res.headersSent) return res.end();
    sendJSON(res, 500, { ok: false, error: 'ffmpeg 启动失败：' + e.message });
  });

  let started = false;
  ff.stdout.once('data', (chunk) => {
    started = true;
    res.writeHead(200, {
      ...baseHeaders,
      'Content-Type': 'audio/mpeg',
      'X-Accel-Buffering': 'no',
      'X-Transcode': `${srcType}->mp3@${bitrate}`,
    });
    res.write(chunk);
  });
  ff.stdout.on('data', (chunk) => {
    if (!res.write(chunk)) {
      ff.stdout.pause();
      res.once('drain', () => ff.stdout.resume());
    }
  });
  ff.on('close', (code) => {
    if (!started) {
      const msg = (stderr || '').split('\n').filter(Boolean).pop() || `ffmpeg 退出码 ${code}`;
      if (!res.headersSent) sendJSON(res, 502, { ok: false, error: '转码失败：' + msg });
      else res.end();
      return;
    }
    res.end();
  });
}

/* ------------------------------------------------------------------ */
/* 静态资源                                                            */
/* ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
      return;
    }
    const ext = path.extname(target).toLowerCase();
    const isFont = ext === '.ttf' || ext === '.woff2' || ext === '.woff';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': isFont ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(target).pipe(res);
  });
}

/* ------------------------------------------------------------------ */
/* 路由                                                                */
/* ------------------------------------------------------------------ */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const q = url.searchParams;

  try {
    switch (url.pathname) {
      case '/api/health':
        return sendJSON(res, 200, {
          ok: true,
          engine: 'node',
          transcode: HAS_FFMPEG ? 'server' : 'none',
          ffmpeg: FFMPEG,
          upstream: FEINIAO,
          sources: listSources(),
        });

      case '/api/sources':
        return sendJSON(res, 200, { ok: true, sources: listSources() });

      case '/api/visits': {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Method Not Allowed' });
        return sendJSON(res, 200, await recordVisit());
      }

      case '/api/search': {
        const r = await coreSearch({ key: (q.get('key') || '').trim(), page: q.get('pn') || 1, source: q.get('source') });
        return sendJSON(res, 200, { ok: true, ...r });
      }

      case '/api/recommend': {
        const r = await coreRecommend({ page: q.get('pn') || 1 });
        return sendJSON(res, 200, { ok: true, ...r });
      }

      case '/api/suggest': {
        const r = await coreSuggest({ key: (q.get('key') || '').trim() });
        return sendJSON(res, 200, { ok: true, ...r });
      }

      case '/api/song': {
        const r = await resolveSong({
          id: q.get('id'),
          source: q.get('source'),
          plat: q.get('plat') || '',
          fresh: q.get('fresh') === '1',
        });
        return sendJSON(res, 200, { ok: true, ...r });
      }

      case '/api/lyrics': {
        const r = await getLyrics({
          id: q.get('id'),
          source: q.get('source'),
          plat: q.get('plat') || '',
          title: q.get('title') || '',
          artist: q.get('artist') || '',
          dur: q.get('dur') || 0,
        });
        return sendJSON(res, 200, { ok: true, ...r });
      }

      case '/api/stream': {
        const u = q.get('u');
        if (!u) return sendJSON(res, 400, { ok: false, error: '缺少 u' });
        return await handleStream(req, res, u);
      }

      case '/api/download':
        return await handleDownload(req, res, q);

      default:
        return serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    if (res.headersSent) return res.end();
    const code = err && err.status ? err.status : 500;
    return sendJSON(res, code, { ok: false, error: String((err && err.message) || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`unknown 音乐搜索 → http://127.0.0.1:${PORT}`);
  console.log(`上游：${FEINIAO}  |  24bit: https://www.24bit.net`);
  console.log(`ffmpeg：${FFMPEG}${HAS_FFMPEG ? '' : '（未找到，转码交给浏览器）'}`);
});

process.on('SIGINT', () => server.close(() => process.exit(0)));

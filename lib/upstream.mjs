/**
 * unknown · 上游核心逻辑
 * ------------------------------------------------------------------
 * 同一份代码给两种运行时用：
 *   - server.js        （本机 / 自建服务器，带 ffmpeg 服务端转码）
 *   - netlify/functions/api.mjs（纯 Serverless，转码交给浏览器 ffmpeg.wasm）
 *
 * 上游一：飞鸟·轻音同款 ?api=xxx（酷我 / QQ音乐 / 网易云）
 * 上游二：24bit.net 的 REST + RSC 页面（24bit 母带 FLAC）
 */

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

export const FEINIAO = process.env.UPSTREAM || 'http://music.xn--q35am7h.site';
export const BIT24 = process.env.UPSTREAM_24BIT || 'https://www.24bit.net';

/* ------------------------------------------------------------------ */
/* 音源表                                                              */
/* ------------------------------------------------------------------ */
export const SOURCES = {
  kuwo: { key: 'kuwo', name: '酷我', apiName: '酷我音乐', kind: 'feiniao', badge: 'K' },
  qq: { key: 'qq', name: 'QQ', apiName: 'QQ音乐', kind: 'feiniao', badge: 'Q' },
  netease: { key: 'netease', name: '网易云', apiName: '网易云音乐', kind: 'feiniao', badge: 'N' },
  bit24: { key: 'bit24', name: '24bit', kind: 'bit24', badge: '24' },
};

const ALIAS = {
  酷我音乐: 'kuwo',
  酷我: 'kuwo',
  QQ音乐: 'qq',
  qq音乐: 'qq',
  网易云音乐: 'netease',
  网易云: 'netease',
  '24bit': 'bit24',
  '24BIT': 'bit24',
};

export function sourceOf(raw) {
  const k = String(raw || '').trim();
  if (SOURCES[k]) return SOURCES[k];
  const a = ALIAS[k];
  if (a && SOURCES[a]) return SOURCES[a];
  return SOURCES.kuwo;
}

export function listSources() {
  return Object.values(SOURCES).map((s) => ({ key: s.key, name: s.name, badge: s.badge }));
}

/* ------------------------------------------------------------------ */
/* 缓存 / 工具                                                         */
/* ------------------------------------------------------------------ */
const cache = new Map();
const CACHE_MAX = 600;

function cacheGet(k) {
  const e = cache.get(k);
  if (!e) return null;
  if (e.exp < Date.now()) {
    cache.delete(k);
    return null;
  }
  return e.v;
}

function cacheSet(k, v, ttl) {
  if (cache.size >= CACHE_MAX) {
    const now = Date.now();
    for (const [kk, vv] of cache) if (vv.exp < now) cache.delete(kk);
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  cache.set(k, { v, exp: Date.now() + ttl });
}

export class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function withTimeout(fn, ms = 15000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('timeout')), ms);
  try {
    return await fn(ac.signal);
  } catch (e) {
    if (e && e.name === 'AbortError') throw new UpstreamError('上游超时', 504);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* 允许代理的音频 / 图片 CDN（防止被当成开放代理） */
export const ALLOWED_HOSTS = [
  'kuwo.cn',
  'qqmusic.qq.com',
  'y.qq.com',
  'qq.com',
  '126.net',
  '163.com',
  'kugou.com',
  'migu.cn',
  'bilibili.com',
  '24bit.net',
  'segmentfault.com',
];

export function assertAllowedUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new UpstreamError('直链格式不对', 400);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new UpstreamError('协议不允许', 400);
  const h = u.hostname.toLowerCase();
  const ok = ALLOWED_HOSTS.some((s) => h === s || h.endsWith('.' + s));
  if (!ok) throw new UpstreamError('域名不在允许列表: ' + h, 403);
  return u;
}

/* ------------------------------------------------------------------ */
/* 上游一：飞鸟同款                                                     */
/* ------------------------------------------------------------------ */
async function feiniao(action, params = {}, ttl = 30000) {
  const key = 'f|' + action + '|' + JSON.stringify(params);
  const hit = cacheGet(key);
  if (hit) return hit;

  const url = new URL(FEINIAO + '/');
  url.searchParams.set('api', action);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, String(v));
  }

  const text = await withTimeout(async (signal) => {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: FEINIAO + '/', Accept: 'application/json,text/plain,*/*' },
      signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new UpstreamError(`上游 ${res.status}`, 502);
    return res.text();
  });

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new UpstreamError('上游返回非 JSON：' + text.slice(0, 100), 502);
  }
  cacheSet(key, json, ttl);
  return json;
}

function normSong(s) {
  if (!s) return null;
  return {
    id: String(s.rid ?? s.id ?? ''),
    name: s.name || s.songname || '',
    artist: s.artist || s.singername || s.singer || '',
    album: s.album || s.albumname || '',
    pic: s.pic || '',
    duration: Number(s.duration || s.duration_s || 0) || 0,
    badge: '',
  };
}

function qualityCode(label, type) {
  const l = String(label || '');
  if (l.startsWith('SQ')) return 'SQ';
  if (l.startsWith('HQ')) return 'HQ';
  if (l.startsWith('MQ')) return 'MQ';
  if (l.startsWith('LQ')) return 'LQ';
  if (type === 'flac') return 'SQ';
  if (type === 'm4a') return 'HQ';
  return 'MQ';
}

/* ------------------------------------------------------------------ */
/* 上游二：24bit.net                                                   */
/*   搜索：POST /api/player/searchOnlineMusicOne | Two {keyword, page}
 *   直链：GET /music/a/<id>（24bit 192kHz）/ /music/c/<id>（24bit 96kHz）
 *        地址与歌词都埋在 React Server Component 的 push 载荷里
 * ------------------------------------------------------------------ */
async function bit24Post(action, body, ttl = 60000) {
  const key = 'b|' + action + '|' + JSON.stringify(body);
  const hit = cacheGet(key);
  if (hit) return hit;

  const json = await withTimeout(async (signal) => {
    const res = await fetch(`${BIT24}/api/player/${action}`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Referer: BIT24 + '/',
        Origin: BIT24,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new UpstreamError(`24bit 搜索 ${res.status}`, 502);
    return res.json();
  }, 20000);
  cacheSet(key, json, ttl);
  return json;
}

/** 把 RSC 载荷里的自执行 push 片段解出来拼成纯文本 */
function decodeRsc(html) {
  const out = [];
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      out.push(JSON.parse('"' + m[1] + '"'));
    } catch {
      out.push(m[1]);
    }
  }
  return out.join('');
}

/** 从解出来的文本里挑最长的一段「时间戳行」当歌词 */
function extractLrc(text) {
  /* 形态一：载荷里自带 "lrc":"[00:00.000] 作词 …\n[00:00.000] 作曲 …"
     形态二：载荷里只有引用 "lrc":"$c"，正文在别的片段 —— 那就退回整段文本去扫 */
  const cands = [];
  const re = /"(?:lrc|lyric|lyrics|lrcText)":"((?:[^"\\]|\\.)*)"/gi;
  let m;
  while ((m = re.exec(text))) {
    let s = m[1];
    if (s.length < 8) continue;
    try {
      s = JSON.parse('"' + s + '"');
    } catch {
      /* 保持原样 */
    }
    cands.push(s);
  }
  cands.push(text);

  const stamp = /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/;
  let best = [];
  for (const c of cands) {
    let cur = [];
    let run = [];
    for (const raw of String(c).split(/\r?\n/)) {
      if (stamp.test(raw)) cur.push(raw.trim());
      else {
        if (cur.length > run.length) run = cur;
        cur = [];
      }
    }
    if (cur.length > run.length) run = cur;
    if (run.length > best.length) best = run;
  }
  return best.length >= 3 ? best.join('\n') : '';
}

async function bit24Detail(id, kind) {
  const key = `b|detail|${kind}|${id}`;
  const hit = cacheGet(key);
  if (hit) return hit;

  const html = await withTimeout(async (signal) => {
    const res = await fetch(`${BIT24}/music/${kind}/${id}`, {
      headers: { 'User-Agent': UA, Referer: BIT24 + '/', Accept: 'text/html,application/xhtml+xml' },
      signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new UpstreamError(`24bit 详情 ${res.status}`, 502);
    return res.text();
  }, 20000);

  const text = decodeRsc(html);
  const urlM = text.match(/"url":"(https?:\/\/[^"]+?\.(?:flac|mp3|m4a|wav|ape|ogg)[^"]*)"/i);
  const sizeM = text.match(/"size":"([^"]+)"/);
  const qualityM = text.match(/"quality":"([^"]+)"/);
  const formatM = text.match(/"format":"([^"]+)"/);
  const coverM =
    html.match(/property="og:image" content="([^"]+)"/) || html.match(/name="thumbnail" content="([^"]+)"/);

  const out = {
    url: urlM ? urlM[1].replace(/\\u0026/g, '&') : '',
    size: sizeM ? sizeM[1] : '',
    quality: qualityM ? qualityM[1] : '',
    format: (formatM ? formatM[1] : 'flac').toLowerCase(),
    pic: coverM ? coverM[1] : '',
    lrc: extractLrc(text),
  };
  cacheSet(key, out, 300000);
  return out;
}

async function bit24Search(key, page) {
  const body = { keyword: encodeURIComponent(key), page };
  const [two, one] = await Promise.allSettled([
    bit24Post('searchOnlineMusicTwo', body),
    bit24Post('searchOnlineMusicOne', body),
  ]);
  const pick = (r) => (r.status === 'fulfilled' && Array.isArray(r.value && r.value.result) ? r.value.result : []);
  const real = pick(two);
  const ai = pick(one);

  const merged = [];
  const seen = new Set();
  for (let i = 0; i < Math.max(real.length, ai.length); i++) {
    for (const item of [real[i], ai[i]]) {
      if (!item || !item.id) continue;
      const k = item.id;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push({
        id: String(item.id),
        name: item.name || '',
        artist: item.player || '',
        album: item.album || '',
        pic: item.cover || '',
        duration: 0,
        badge: item.player && /周杰伦|陈奕迅|邓紫棋/.test(item.player) ? '' : '',
      });
    }
  }
  return {
    songs: merged,
    total: merged.length,
    page: Number(page) || 1,
    hasMore: merged.length >= 20,
  };
}

/* ------------------------------------------------------------------ */
/* 对外：搜索 / 推荐 / 联想                                            */
/* ------------------------------------------------------------------ */
export async function search({ key, page = 1, source }) {
  const src = sourceOf(source);
  if (!key) throw new UpstreamError('缺少关键词', 400);

  if (src.kind === 'bit24') {
    const r = await bit24Search(key, Number(page) || 1);
    return { keyword: key, ...r, source: src.key, sourceName: src.name };
  }

  const json = await feiniao('search_with_source', { key, pn: page, source: src.apiName }, 60000);
  const d = json.data || {};
  const songs = (d.songs || []).map(normSong).filter((s) => s && s.id);
  return {
    keyword: d.keyword || key,
    page: Number(d.page || page),
    total: Number(d.total || 0),
    hasMore: !!d.hasMore,
    songs,
    source: src.key,
    sourceName: src.name,
  };
}

export async function recommend({ page = 1 } = {}) {
  const json = await feiniao('recommend', { pn: page }, 120000);
  return { page: Number(page), songs: (json.data || []).map(normSong).filter((s) => s && s.id) };
}

export async function suggest({ key }) {
  if (!key) return { items: [] };
  const json = await feiniao('search_suggest', { key }, 60000);
  const items = (json.data || [])
    .map((x) => (typeof x === 'string' ? x : (x && (x.name || x.key)) || ''))
    .filter(Boolean);
  return { items: items.slice(0, 8) };
}

/* ------------------------------------------------------------------ */
/* 对外：直链 / 音质档位                                               */
/* ------------------------------------------------------------------ */
export async function resolveSong({ id, source, fresh = false, plat }) {
  const src = sourceOf(source);
  if (!id) throw new UpstreamError('缺少 id', 400);

  if (src.kind === 'bit24') {
    const key = `q|bit24|${id}`;
    if (!fresh) {
      const hit = cacheGet(key);
      if (hit) return hit;
    }
    const [master, hires] = await Promise.allSettled([bit24Detail(id, 'a'), bit24Detail(id, 'c')]);
    const qualities = [];
    if (master.status === 'fulfilled' && master.value.url) {
      qualities.push({
        index: 0,
        type: master.value.format || 'flac',
        code: 'MASTER',
        label: '至臻母带 24bit 192kHz',
        short: '192k',
        size: master.value.size || '',
        url: master.value.url,
      });
    }
    if (hires.status === 'fulfilled' && hires.value.url) {
      qualities.push({
        index: 1,
        type: hires.value.format || 'flac',
        code: 'HIRES',
        label: '高解析 24bit 96kHz',
        short: '96k',
        size: hires.value.size || '',
        url: hires.value.url,
      });
    }
    if (!qualities.length) throw new UpstreamError('24bit 没有取到直链（可能已下架）', 404);
    const pic =
      (master.status === 'fulfilled' && master.value.pic) || (hires.status === 'fulfilled' && hires.value.pic) || '';
    const out = { qualities, pic, note: '', source: src.key, sourceName: src.name };
    cacheSet(key, out, 300000);
    return out;
  }

  const key = `q|${src.key}|${id}`;
  if (!fresh) {
    const hit = cacheGet(key);
    if (hit) return hit;
  }
  const json = await feiniao('get_song_with_source', { id, source: src.apiName }, 6000);
  const list = Array.isArray(json.data) ? json.data : [];
  const out = {
    qualities: list
      .filter((q) => q && q.url)
      .map((q, i) => {
        const type = String(q.type || '').toLowerCase();
        return {
          index: i,
          type,
          code: qualityCode(q.ts, type),
          label: q.ts || type.toUpperCase(),
          short: qualityCode(q.ts, type),
          size: q.size || '',
          url: q.url,
        };
      }),
    pic: json.pic || '',
    note: json.gc || '',
    source: src.key,
    sourceName: src.name,
  };
  if (!out.qualities.length) throw new UpstreamError('没有可用的音源', 404);
  cacheSet(key, out, 20000);
  return out;
}

export async function getLyrics({ id, source, title = '', dur = 0, artist = '', plat }) {
  const src = sourceOf(source);
  if (!id) throw new UpstreamError('缺少 id', 400);

  if (src.kind === 'bit24') {
    try {
      const [a, c] = await Promise.allSettled([bit24Detail(id, 'a'), bit24Detail(id, 'c')]);
      const lrc = (a.status === 'fulfilled' && a.value.lrc) || (c.status === 'fulfilled' && c.value.lrc) || '';
      return { gc: lrc, msg: lrc ? '' : '该音源没有提供歌词' };
    } catch {
      return { gc: '', msg: '歌词获取失败' };
    }
  }

  const json = await feiniao('get_lyrics_with_source', { id, source: src.apiName, title, dur }, 300000);
  return { gc: json.gc || json.lrc || '', msg: json.msg || '' };
}

/* ------------------------------------------------------------------ */
/* 对外：音频 / 文件流                                                 */
/* ------------------------------------------------------------------ */
export function audioHeaders(range) {
  const h = { 'User-Agent': UA, 'Accept-Encoding': 'identity' };
  if (range) h.Range = range;
  return h;
}

export async function openStream(targetUrl, range, reqSignal) {
  const url = assertAllowedUrl(targetUrl);
  const ac = new AbortController();
  if (reqSignal) {
    if (reqSignal.aborted) ac.abort();
    else reqSignal.addEventListener('abort', () => ac.abort(), { once: true });
  }
  const headers = { ...audioHeaders(range), Referer: FEINIAO + '/' };
  const res = await fetch(url, {
    headers,
    signal: ac.signal,
    redirect: 'follow',
  });
  return { res, url };
}

/* ------------------------------------------------------------------ */
/* 对外：下载选档                                                      */
/* ------------------------------------------------------------------ */
export function pickQuality(qualities, want) {
  const w = String(want || '').toLowerCase();
  if (!w) return qualities[0];
  return (
    qualities.find((q) => String(q.type).toLowerCase() === w) ||
    qualities.find((q) => String(q.code).toLowerCase() === w) ||
    qualities.find((q) => String(q.short).toLowerCase() === w) ||
    qualities[0]
  );
}

export function extOfType(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'm4a' || t === 'aac') return 'm4a';
  if (t === 'flac') return 'flac';
  if (t === 'ogg' || t === 'opus') return 'ogg';
  if (t === 'wav') return 'wav';
  if (t === 'ape') return 'ape';
  return 'mp3';
}

export function contentTypeOfType(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'm4a' || t === 'aac') return 'audio/mp4';
  if (t === 'flac') return 'audio/flac';
  if (t === 'ogg' || t === 'opus') return 'audio/ogg';
  if (t === 'wav') return 'audio/wav';
  return 'audio/mpeg';
}

export function safeName(s) {
  return String(s || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

export function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

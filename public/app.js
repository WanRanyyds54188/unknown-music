/**
 * unknown 音乐搜索 · 前端
 * ------------------------------------------------------------------
 * 结构：状态 → 渲染列表 → 播放 → 播放界面/歌词 → 下载（可选转 mp3）
 * 所有上游请求都走 /api/*，本地 Node 与 Netlify Functions 行为一致。
 */

/* ================================================================== */
/* 0. 小工具                                                          */
/* ================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const el = {
  q: $('#q'),
  qClear: $('#qClear'),
  suggest: $('#suggest'),
  sources: $('#sources'),
  seg: $('#sources .seg'),
  eyebrow: $('#eyebrow'),
  heading: $('#heading'),
  meta: $('#meta'),
  rows: $('#rows'),
  pull: $('#pull'),
  state: $('#state'),
  more: $('#more'),

  dock: $('#dock'),
  dockArt: $('#dockArt'),
  dockCover: $('#dockCover'),
  dockTitle: $('#dockTitle'),
  dockArtist: $('#dockArtist'),
  bar: $('#bar'),
  prev: $('#prev'),
  play: $('#play'),
  next: $('#next'),
  dQuality: $('#dQuality'),
  dDownload: $('#dDownload'),
  dLyric: $('#dLyric'),

  stage: $('#stage'),
  stageBg: $('#stageBg'),
  stageGrip: $('#stageGrip'),
  stageCover: $('#stageCover'),
  stageSource: $('#stageSource'),
  stageTitle: $('#stageTitle'),
  stageArtist: $('#stageArtist'),
  sQuality: $('#sQuality'),
  sDownload: $('#sDownload'),
  sClose: $('#sClose'),
  lyrics: $('#lyrics'),
  lyricsTrack: $('#lyricsTrack'),
  lyricsEmpty: $('#lyricsEmpty'),
  sNow: $('#sNow'),
  sDur: $('#sDur'),
  sSeek: $('#sSeek'),
  sSeekTip: $('#sSeekTip'),
  sPrev: $('#sPrev'),
  sPlay: $('#sPlay'),
  sNext: $('#sNext'),

  sheet: $('#sheet'),
  toast: $('#toast'),
  audio: $('#audio'),

  heroText: $('#heroText'),
  visitTotal: $('#visitTotal'),
  dlcard: $('#dlcard'),
  dlName: $('#dlName'),
  dlBar: $('#dlFill'),
  dlStage: $('#dlStage'),
  dlNum: $('#dlNum'),
  dlHide: $('#dlHide'),
};

const html = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtTime = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const fmtPrecise = (sec) => {
  const safe = Number.isFinite(sec) && sec >= 0 ? sec : 0;
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const hundredths = Math.floor((safe % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
};

const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : v;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

async function api(path, params = {}) {
  const u = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    u.searchParams.set(k, String(v));
  }
  const res = await fetch(u, { headers: { Accept: 'application/json' } });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok || !data || data.ok === false) {
    throw new Error((data && (data.error || data.msg)) || `请求失败 ${res.status}`);
  }
  return data;
}

/* ================================================================== */
/* 1. 状态                                                            */
/* ================================================================== */
const state = {
  source: LS.get('unknown.source', 'kuwo'),
  keyword: '',
  page: 0,
  list: [],
  hasMore: false,
  loading: false,

  current: null, // 列表里的那首歌
  playSource: null, // 正在播的这首歌来自哪个源（母带回退时和列表源不同）
  resolved: null, // /api/song 的返回
  serverTranscode: null, // 'server' | 'none' | null（未知）
  quality: null, // 当前播放档位
  queue: [], // 播放队列（= 当前列表）
  queueIndex: -1,

  lyrics: [],
  lyricIndex: -1,
  followLyrics: true,
  followPausedUntil: 0,

  stageOpen: false,
  retried: false,

  // 下载面板
  chosen: 0,
  toMp3: LS.get('unknown.toMp3', '1') === '1',
};

/* ================================================================== */
/* 2. 音源切换                                                        */
/* ================================================================== */
const SRC_NAME = { kuwo: '酷我', qq: 'QQ', netease: '网易云', bit24: '24bit' };

function placeSeg() {
  const on = $('.src.is-on', el.sources);
  if (!on || !el.seg) return;
  const x = on.offsetLeft - 3;
  const w = on.offsetWidth;
  UM.spring('seg-x', x, (v) => {
    el.seg.style.transform = `translateX(${v.toFixed(2)}px)`;
  });
  UM.spring('seg-w', w, (v) => {
    el.seg.style.width = v.toFixed(2) + 'px';
  });
}

function setSource(key, { reload = true } = {}) {
  if (!SRC_NAME[key]) key = 'kuwo';
  /* UI Moments 叶片翻页：记录滑动起止点，让 .seg 翻着过去 */
  const order = Object.keys(SRC_NAME);
  const dir = order.indexOf(key) - order.indexOf(state.source);
  const fromX = el.seg ? (parseFloat(getComputedStyle(el.seg).transform.split(',')[4]) || 0) : 0;
  const prev = state.source;
  state.source = key;
  LS.set('unknown.source', key);
  $$('.src', el.sources).forEach((b) => {
    const on = b.dataset.source === key;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  placeSeg();
  if (prev !== key && dir !== 0 && el.seg) {
    const toX = ($('.src.is-on', el.sources) || {}).offsetLeft
      ? $('.src.is-on', el.sources).offsetLeft - 3
      : fromX;
    UMX.leaf.flip(el.seg, dir, fromX, toX);
  }
  if (reload) loadList({ reset: true });
}

/* ================================================================== */
/* 3. 列表渲染                                                        */
/* ================================================================== */
const PLAY_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5-10-6.5Z" fill="currentColor"/></svg>';
const EQ_HTML = '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>';

/* 24bit 的 cover 字段常常指向网易云占位图（一张黑胶碟），这种不算真封面 */
function usablePic(pic) {
  if (!pic) return false;
  return !/segmentfault\.com/i.test(pic);
}

function rowHTML(song, i) {
  const dur = song.duration ? fmtTime(song.duration) : '';
  const cover = usablePic(song.pic)
    ? `<img src="${html(song.pic)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" />`
    : '';
  return `
    <li class="row" data-i="${i}" style="--i:${Math.min(i, 14)}" tabindex="0" role="button">
      <span class="row-index">${String(i + 1).padStart(2, '0')}</span>
      <div class="row-cover">${cover}<span class="row-play">${PLAY_SVG}</span></div>
      <div class="row-text">
        <p class="row-name"><span class="row-name-text">${html(song.name || '未知曲目')}</span><span class="row-eq"></span></p>
        <p class="row-sub">${html(song.artist || '未知歌手')}</p>
      </div>
      <p class="row-album">${html(song.album || '')}</p>
      <p class="row-dur">${dur}</p>
      <button type="button" class="ic row-more" aria-label="更多">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="6" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="18" r="1.6" fill="currentColor"/></svg>
      </button>
    </li>`;
}

function paintRows() {
  el.rows.innerHTML = state.list.map(rowHTML).join('');
  syncPlayingRow();
}

function syncPlayingRow() {
  $$('.row', el.rows).forEach((row) => {
    const i = Number(row.dataset.i);
    const on = state.queueIndex === i && !!state.current;
    row.classList.toggle('is-playing', on);
    const slot = $('.row-eq', row);
    if (slot) slot.innerHTML = on ? EQ_HTML : '';
  });
}

/* UI Moments：带文案容器的统一写入，只换 .um-text 里的字，
 * 容器里的节拍 loader（.um-beat）不会被冲掉；busy=true 时才让它跳 */
function umText(node, text, busy = false) {
  if (!node) return;
  let slot = node.querySelector(':scope > .um-text');
  if (!slot) {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) n.remove();
    });
    slot = document.createElement('span');
    slot.className = 'um-text';
    node.insertBefore(slot, node.firstChild);
  }
  slot.textContent = text;
  node.classList.toggle('is-busy', !!busy);
}

function setState(msg, { busy = false } = {}) {
  const show = !!msg;
  el.state.hidden = !show;
  umText(el.state, show ? msg : '', busy);
}

function head({ eyebrow, heading, meta }) {
  if (eyebrow !== undefined) el.eyebrow.textContent = eyebrow;
  if (heading !== undefined) el.heading.textContent = heading;
  if (meta !== undefined) el.meta.textContent = meta;
}

/* ================================================================== */
/* 4. 载入列表（推荐 / 搜索）                                          */
/* ================================================================== */
async function loadList({ reset = false } = {}) {
  /* 上一次请求还没回来时，来自搜索/切源的 reset 会被吞掉，攒着等这次回来再跑 */
  if (state.loading) {
    if (reset) state.pendingReset = true;
    return;
  }
  if (reset) {
    state.page = 0;
    state.list = [];
    state.hasMore = false;
    el.rows.innerHTML = '';
    el.more.hidden = true;
  }

  // 24bit 是母带库，没有推荐接口
  if (!state.keyword && state.source === 'bit24') {
    head({
      eyebrow: 'RESERVE SOURCE',
      heading: '24bit 母带库',
      meta: '输入关键词搜索 · 24bit / 96kHz 与 192kHz 母带',
    });
    setState('这个音源只有母带曲库，先搜点什么');
    el.more.hidden = true;
    return;
  }

  state.loading = true;
  el.more.disabled = true;
  const page = state.page + 1;
  /* UI Moments 节拍弹跳：第一页取回期间，在提示位放一个来回弹的小球 */
  if (page === 1) setState('正在找…', { busy: true });

  try {
    if (state.keyword) {
      const r = await api('/api/search', { key: state.keyword, pn: page, source: state.source });
      const fresh = (r.songs || []).filter((s) => !state.list.some((x) => x.id === s.id && (x._source || state.source) === (s._source || state.source) && (x.plat || '') === (s.plat || '')));
      state.page = r.page || page;
      state.hasMore = !!r.hasMore && fresh.length > 0;
      state.list = state.list.concat(fresh);
      head({
        eyebrow: `SEARCH · ${r.sourceName || SRC_NAME[state.source]}`,
        heading: state.keyword,
        meta: `${state.list.length} 首${r.total ? ` · 共 ${r.total} 条` : ''}`,
      });
      if (!state.list.length) setState('没搜到，换个关键词或换个音源试试');
      else if (page > 1 && !fresh.length) setState('这个音源就这些了');
      else setState('');
    } else {
      const r = await api('/api/recommend', { pn: page });
      const fresh = (r.songs || []).filter((s) => !state.list.some((x) => x.id === s.id));
      state.page = r.page || page;
      state.hasMore = false;
      state.list = state.list.concat(fresh);
      head({
        eyebrow: 'RECOMMEND',
        heading: '今天听点什么',
        meta: `${state.list.length} 首 · 来自${SRC_NAME[state.source]}`,
      });
      setState(state.list.length ? '' : '推荐为空，直接搜索吧');
    }

    paintRows();
    state.queue = state.list.slice();
    state.queueIndex = state.current ? state.queue.findIndex((s) => s.id === state.current.id) : -1;
    syncPlayingRow();
    el.more.hidden = !state.hasMore;
  } catch (e) {
    setState('出错了：' + e.message);
    if (reset) head({ meta: '取回失败，稍后再试' });
  } finally {
    state.loading = false;
    el.more.disabled = false;
    if (state.pendingReset) {
      state.pendingReset = false;
      setTimeout(() => loadList({ reset: true }), 0);
    }
  }
}

async function doSearch(keyword) {
  const k = String(keyword || '').trim();
  if (!k) return;
  closeSuggest();
  state.keyword = k;
  el.q.value = k;
  el.qClear.hidden = false;
  location.hash = `q=${encodeURIComponent(k)}&s=${state.source}`;
  /* UI Moments 纸飞机：搜索发出时飞走，回来时飞回 */
  UMX.plane.fly();
  try {
    await loadList({ reset: true });
  } finally {
    UMX.plane.back();
  }
}

/* ================================================================== */
/* 5. 搜索建议                                                        */
/* ================================================================== */
let suggestTimer = 0;
let suggestSeq = 0;

function closeSuggest() {
  clearTimeout(suggestTimer);
  el.suggest.hidden = true;
  el.suggest.innerHTML = '';
}

function renderSuggest(items) {
  if (!items.length) return closeSuggest();
  el.suggest.innerHTML = items.map((t) => `<button type="button" data-k="${html(t)}">${html(t)}</button>`).join('');
  el.suggest.hidden = false;
}

async function askSuggest(key) {
  const seq = ++suggestSeq;
  try {
    const r = await api('/api/suggest', { key });
    if (seq !== suggestSeq) return;
    renderSuggest((r.items || []).slice(0, 7));
  } catch {
    closeSuggest();
  }
}

el.q.addEventListener('input', () => {
  const v = el.q.value.trim();
  el.qClear.hidden = !v;
  clearTimeout(suggestTimer);
  if (!v) return closeSuggest();
  if (state.source === 'bit24') return closeSuggest();
  suggestTimer = setTimeout(() => askSuggest(v), 260);
});

el.q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(suggestTimer);
    closeSuggest();
    doSearch(el.q.value);
  } else if (e.key === 'Escape') {
    closeSuggest();
    el.q.blur();
  }
});

el.q.addEventListener('focus', () => {
  if (!el.q.value.trim()) return;
  if (el.suggest.innerHTML) el.suggest.hidden = false;
});

el.qClear.addEventListener('click', () => {
  el.q.value = '';
  el.qClear.hidden = true;
  closeSuggest();
  el.q.focus();
});

el.suggest.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  doSearch(b.dataset.k);
});

document.addEventListener('pointerdown', (e) => {
  if (!el.suggest.hidden && !e.composedPath().includes(el.suggest) && !e.composedPath().includes(el.q)) {
    closeSuggest();
  }
});

/* ================================================================== */
/* 6. 播放                                                            */
/* ================================================================== */
const audio = el.audio;

function streamUrl(raw) {
  return `/api/stream?u=${encodeURIComponent(raw)}`;
}

function pickPlayable(qualities) {
  if (!qualities || !qualities.length) return null;
  // 优先 mp3（所有浏览器都能播），其次 m4a，最后 flac
  const order = ['mp3', 'm4a', 'aac', 'ogg', 'flac', 'wav'];
  for (const t of order) {
    const q = qualities.find((x) => String(x.type).toLowerCase() === t);
    if (q) return q;
  }
  return qualities[0];
}

function setPlayingUI(on) {
  document.body.classList.toggle('is-playing', on);
  el.play.setAttribute('aria-label', on ? '暂停' : '播放');
  el.sPlay.setAttribute('aria-label', on ? '暂停' : '播放');
  /* UI Moments 墨滴开关：图标果冻回弹 + 黑墨铺开 + 溅点；潮汐水面随播放起波 */
  UMX.ink(on);
  UMX.tide.playing(on);
}

/* 进度条走弹簧，切歌/seek 都从当前值续跑，不会跳变 */
function paintBar(p) {
  UM.spring('bar', Math.min(1, Math.max(0, p || 0)), (v) => {
    el.bar.style.width = (v * 100).toFixed(2) + '%';
  });
}

function paintNow(song) {
  el.dockTitle.textContent = song.name || '未知曲目';
  el.dockArtist.textContent = song.artist || '未知歌手';
  el.stageTitle.textContent = song.name || '未知曲目';
  el.stageArtist.textContent = [song.artist, song.album].filter(Boolean).join(' · ') || '未知歌手';

  const pic = [song.pic, state.resolved && state.resolved.pic].find(usablePic) || '';
  if (pic) {
    el.dockCover.src = pic;
    el.dockCover.hidden = false;
    el.stageCover.src = pic;
    el.stageCover.hidden = false;
    el.stageBg.style.backgroundImage = `url("${pic}")`;
  } else {
    el.dockCover.hidden = true;
    el.dockCover.removeAttribute('src');
    el.stageCover.hidden = true;
    el.stageCover.removeAttribute('src');
    el.stageBg.style.backgroundImage = '';
  }

  el.dLyric.disabled = false;
  el.dDownload.disabled = false;

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.name || '',
        artist: song.artist || '',
        album: song.album || '',
        artwork: pic ? [{ src: pic, sizes: '500x500', type: 'image/jpeg' }] : [],
      });
    } catch {}
  }
}

function paintQuality(q) {
  const label = q ? q.short || q.code || String(q.type).toUpperCase() : '--';
  el.dQuality.textContent = label;
  el.sQuality.textContent = q ? (q.label || q.short || '') : '--';
  el.dQuality.disabled = !q;
  el.sQuality.disabled = !q;
  el.stageSource.textContent = state.resolved ? `NOW PLAYING · ${state.resolved.sourceName || ''}` : 'NOW PLAYING';
}

async function playIndex(i, { autoplay = true } = {}) {
  const song = state.queue[i];
  if (!song) return;
  state.queueIndex = i;
  state.current = song;
  state.playSource = song._source || state.source;
  state.retried = false;
  state.resolved = null;
  state.lyrics = [];
  state.lyricIndex = -1;
  syncPlayingRow();

  el.dockTitle.textContent = song.name || '正在取回…';
  el.dockArtist.textContent = song.artist || '';
  el.dQuality.textContent = '…';
  el.dQuality.disabled = true;
  el.stageTitle.textContent = song.name || '--';
  el.stageArtist.textContent = song.artist || '--';
  el.lyricsTrack.innerHTML = '';
    umText(el.lyricsEmpty, '正在取回歌词…', true);
    el.lyricsEmpty.hidden = false;
  el.sNow.textContent = '0:00';
  el.sDur.textContent = fmtTime(song.duration || 0);
  el.sSeek.value = 0;
  el.sSeek.style.setProperty('--p', '0%');
  paintBar(0);
  if (el.sSeek && window.UMX) {
    const wrap = el.sSeek.closest('.seek-wrap');
    if (wrap) UMX.tide.set(wrap, 0);
  }

  try {
    const r = await api('/api/song', { id: song.id, source: state.playSource, plat: song.plat || '' });
    if (state.current !== song) return;
    state.resolved = r;
    if (r.pic && !song.pic) {
      song.pic = r.pic;
      paintNow(song);
    }
    const q = pickPlayable(r.qualities);
    state.quality = q;
    paintNow(song);
    paintQuality(q);
    if (!q) throw new Error('没有可播放的档位');

    audio.src = streamUrl(q.url);
    audio.load();
    if (autoplay) {
      const p = audio.play();
      if (p && p.then) {
        p.then(() => {
          /* UI Moments 播放爆发：像点赞那样炸一圈火花 */
          UMX.burst(el.play);
          UMX.burst(el.sPlay);
        }).catch(() => setPlayingUI(false));
      }
    }
    loadLyrics(song);

    /* 母带库的封面多半是一张黑胶占位图，去酷我借一张真封面回来 */
    if (!usablePic(song.pic)) {
      findKuwo(song).then((alt) => {
        if (!alt || !usablePic(alt.pic) || state.current !== song) return;
        song.pic = alt.pic;
        paintNow(song);
        const box = el.rows.querySelector(`.row[data-i="${i}"] .row-cover`);
        if (box) {
          let im = box.querySelector('img');
          if (!im) {
            im = document.createElement('img');
            im.alt = '';
            im.loading = 'lazy';
            im.referrerPolicy = 'no-referrer';
            box.prepend(im);
          }
          im.src = alt.pic;
        }
      });
    }
  } catch (e) {
    /* 母带库常有下架，自动换酷我同款顶上 */
    if (state.playSource === 'bit24' && state.current === song) {
      const alt = await fallbackToKuwo(song);
      if (alt && state.current === song) {
        alt._source = 'kuwo';
        state.queue[i] = alt;
        toast('24bit 没有这首的直链，已换酷我播放');
        return playIndex(i, { autoplay });
      }
    }
    el.dockTitle.textContent = song.name || '播放失败';
    el.dockArtist.textContent = e.message;
    el.dQuality.textContent = '--';
    el.dQuality.disabled = true;
    el.sQuality.textContent = '--';
    toast('取直链失败：' + e.message);
    setPlayingUI(false);
  }
}

/** 母带库里没有直链的歌，去酷我找同名的顶上 */
async function findKuwo(song) {
  try {
    const norm = (s) => String(s || '').replace(/[\s()（）【】\[\]·,，.、\-—~～'"]/g, '').toLowerCase();
    const want = norm(song.name);
    if (!want) return null;
    /* 酷我的接口对「歌名 + 歌手」这种长关键词经常直接返回空，逐个退让 */
    const keys = [[song.name, song.artist].filter(Boolean).join(' ').trim(), song.name].filter(Boolean);
    for (const key of keys) {
      const r = await api('/api/search', { key, pn: 1, source: 'kuwo' });
      const songs = (r.songs || []).filter((s) => s.id);
      if (!songs.length) continue;
      const hit =
        songs.find((s) => norm(s.name) === want) ||
        songs.find((s) => norm(s.name).startsWith(want) || want.startsWith(norm(s.name))) ||
        songs.find((s) => norm(s.name).includes(want));
      if (hit) return hit;
    }
    return null;
  } catch {
    return null;
  }
}

/** 播放失败时用它：换歌 + 提示 */
async function fallbackToKuwo(song) {
  const hit = await findKuwo(song);
  return hit || null;
}

function togglePlay() {
  if (!state.current) {
    if (state.list.length) playIndex(0);
    return;
  }
  if (audio.paused) {
    if (!audio.src && state.quality) audio.src = streamUrl(state.quality.url);
    audio.play().catch((e) => toast('播放失败：' + e.message));
  } else {
    audio.pause();
  }
}

function step(dir) {
  if (!state.queue.length) return;
  const next = state.queueIndex + dir;
  if (next < 0) return playIndex(state.queue.length - 1);
  if (next >= state.queue.length) return playIndex(0);
  playIndex(next);
}

/* 直链过期：重新取一次，回到原来的位置 */
audio.addEventListener('error', async () => {
  if (!state.current || !audio.src) return;
  if (state.retried) {
    toast('音频源不可用，换一首吧');
    setPlayingUI(false);
    return;
  }
  state.retried = true;
  const at = audio.currentTime || 0;
  const song = state.current;
  try {
    const r = await api('/api/song', { id: song.id, source: state.playSource, plat: song.plat || '', fresh: 1 });
    if (state.current !== song) return;
    state.resolved = r;
    const q = pickPlayable(r.qualities);
    state.quality = q;
    paintQuality(q);
    audio.src = streamUrl(q.url);
    audio.load();
    audio.currentTime = at;
    audio.play().catch(() => {});
  } catch (e) {
    toast('音频源不可用：' + e.message);
    setPlayingUI(false);
  }
});

audio.addEventListener('play', () => setPlayingUI(true));
audio.addEventListener('pause', () => setPlayingUI(false));
audio.addEventListener('ended', () => {
  if (state.queueIndex >= 0 && state.queueIndex < state.queue.length - 1) step(1);
  else setPlayingUI(false);
});

audio.addEventListener('loadedmetadata', () => {
  el.sDur.textContent = fmtTime(audio.duration);
});

audio.addEventListener('timeupdate', () => {
  const d = audio.duration || 0;
  const p = d ? audio.currentTime / d : 0;
  paintBar(p);
  if (!seeking) {
    el.sNow.textContent = fmtTime(audio.currentTime);
    el.sSeek.value = Math.round(p * 1000);
    el.sSeek.style.setProperty('--p', (p * 100).toFixed(2) + '%');
    /* UI Moments 潮汐进度：水面跟着播放推进 */
    const wrap = el.sSeek.closest('.seek-wrap');
    if (wrap && window.UMX) UMX.tide.set(wrap, p);
  }
  syncLyrics(audio.currentTime);
});

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const set = (a, fn) => {
    try {
      ms.setActionHandler(a, fn);
    } catch {}
  };
  set('play', () => togglePlay());
  set('pause', () => togglePlay());
  set('previoustrack', () => step(-1));
  set('nexttrack', () => step(1));
}

/* ================================================================== */
/* 7. 进度条 / dock 进度                                              */
/* ================================================================== */
let seeking = false;
let previewTime = 0;

function previewSeek(t) {
  const d = audio.duration || 0;
  if (!d) return;
  previewTime = Math.min(d, Math.max(0, t));
  const p = previewTime / d;
  el.sSeek.value = Math.round(p * 1000);
  el.sSeek.style.setProperty('--p', (p * 100).toFixed(2) + '%');
  el.sNow.textContent = fmtTime(previewTime);
  paintBar(p);
  /* 拖动时潮汐水面被拽出浪头 */
  const wrap = el.sSeek.closest('.seek-wrap');
  if (wrap && window.UMX) UMX.tide.set(wrap, p, { dragging: true });
  state.followPausedUntil = 0;
  state.followLyrics = true;
  syncLyrics(previewTime, true);
  if (state.stageOpen) centerActiveLyric(false);
}

function commitSeek(t = previewTime) {
  if (!audio.duration) return;
  audio.currentTime = Math.min(audio.duration, Math.max(0, t));
  previewSeek(audio.currentTime);
}

el.sSeek.addEventListener('pointerdown', () => { seeking = true; });
el.sSeek.addEventListener('input', () => {
  seeking = true;
  const d = audio.duration || 0;
  previewSeek((Number(el.sSeek.value) / 1000) * d);
});
const endSeek = () => {
  if (!seeking) return;
  seeking = false;
  commitSeek((Number(el.sSeek.value) / 1000) * (audio.duration || 0));
  /* 松手后水面从浪头回落 */
  const wrap = el.sSeek.closest('.seek-wrap');
  if (wrap && window.UMX) UMX.tide.set(wrap, audio.duration ? audio.currentTime / audio.duration : 0, { dragging: false });
};
el.sSeek.addEventListener('pointerup', endSeek);
el.sSeek.addEventListener('pointercancel', endSeek);
el.sSeek.addEventListener('change', endSeek);

el.sSeek.addEventListener('pointermove', (e) => {
  if (!audio.duration || !el.sSeekTip) return;
  const r = el.sSeek.getBoundingClientRect();
  const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  el.sSeekTip.textContent = fmtPrecise(p * audio.duration);
  el.sSeekTip.style.left = `${Math.min(r.width - 8, Math.max(8, e.clientX - r.left))}px`;
});

const dockBar = $('.dock-bar', el.dock);
let dockSeeking = false;
const dockTime = (e) => {
  const r = dockBar.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (audio.duration || 0);
};
dockBar.addEventListener('pointerdown', (e) => {
  if (!audio.duration) return;
  dockSeeking = true;
  seeking = true;
  dockBar.setPointerCapture(e.pointerId);
  previewSeek(dockTime(e));
});
dockBar.addEventListener('pointermove', (e) => {
  if (dockSeeking) previewSeek(dockTime(e));
});
const endDockSeek = (e) => {
  if (!dockSeeking) return;
  dockSeeking = false;
  seeking = false;
  if (dockBar.hasPointerCapture(e.pointerId)) dockBar.releasePointerCapture(e.pointerId);
  commitSeek(dockTime(e));
};
dockBar.addEventListener('pointerup', endDockSeek);
dockBar.addEventListener('pointercancel', endDockSeek);

/* ================================================================== */
/* 8. 播放界面（抽屉）                                                */
/* ================================================================== */
function openStage() {
  if (!state.current) {
    toast('先选一首歌');
    return;
  }
  if (state.stageOpen) return;
  state.stageOpen = true;
  el.stage.classList.add('is-open');
  el.stage.setAttribute('aria-hidden', 'false');
  el.stage.style.transform = '';
  requestAnimationFrame(() => centerActiveLyric(true));
}

function closeStage() {
  if (!state.stageOpen) return;
  state.stageOpen = false;
  el.stage.classList.remove('is-open');
  el.stage.setAttribute('aria-hidden', 'true');
  el.stage.style.transform = '';
}

el.dLyric.addEventListener('click', openStage);
el.dockArt.addEventListener('click', openStage);
el.sClose.addEventListener('click', closeStage);
el.dockTitle.addEventListener('click', openStage);

/* 下拉收起：橡皮筋跟随 + 速度判定 + 弹簧回弹 */
(() => {
  const grip = el.stageGrip;
  let startY = 0;
  let dy = 0;
  let dragging = false;

  const paint = (y) => {
    el.stage.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
  };

  UM.pointerDrag(grip, {
    onStart: (e) => {
      dragging = true;
      startY = e.clientY;
      dy = 0;
      UM.springSet('stage-y', 0, paint);
      el.stage.classList.add('is-dragging');
    },
    onMove: (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - startY);
      /* 超过屏幕 42% 之后进入橡皮筋区，越拖越沉 */
      paint(UM.rubberBand(dy, 0, window.innerHeight * 0.42, 170));
    },
    onEnd: (e, { vy }) => {
      if (!dragging) return;
      dragging = false;
      el.stage.classList.remove('is-dragging');
      const thrown = vy > 620 || dy > window.innerHeight * 0.16;
      if (thrown) {
        /* 松手后就地处继续往下飞，别把位移清零再跳 */
        closeStage();
        return;
      }
      /* 没到阈值就弹回去，带一点过冲 */
      UM.spring('stage-y', 0, paint, { velocity: vy });
      setTimeout(() => {
        if (!state.stageOpen) return;
        el.stage.style.transform = '';
      }, 480);
      centerActiveLyric(false);
    },
  });

  grip.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      closeStage();
    }
  });
  window.addEventListener('resize', () => {
    if (state.stageOpen) el.stage.style.transform = '';
  });
})();

/* ================================================================== */
/* 9. 歌词                                                            */
/* ================================================================== */
function parseLrc(text) {
  const src = String(text || '');
  const stamp = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const out = [];
  for (const line of src.split(/\r?\n/)) {
    const marks = [...line.matchAll(stamp)];
    if (!marks.length) continue;
    const body = line.replace(stamp, '').trim();
    if (!body) continue;
    for (const m of marks) {
      const frac = m[3] ? Number('0.' + m[3].padEnd(3, '0')) : 0;
      out.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac, text: body });
    }
  }
  out.sort((a, b) => a.t - b.t);
  const res = [];
  for (const l of out) {
    const prev = res[res.length - 1];
    if (prev && Math.abs(prev.t - l.t) < 0.08 && prev.text === l.text) continue;
    res.push(l);
  }

  /* 丢掉开头那几条「作词 : xxx / 作曲 : xxx」字幕，它们会让同步一直卡在顶部 */
  const CREDIT = /^(作词|作曲|编曲|制作人|监制|出品|发行|词|曲|OP|SP|吉他|贝斯|鼓|和声|混音|母带|录音|统筹|宣发|企划|策划|弦乐|人声|音频)\s*[:：]/i;
  /* 上游会在歌词里塞广告和水印 */
  const WATER = /(该音源由|本歌词由|歌词来自|官网\s*[:：]|飞鸟|music\.xn--|\.site|下面是正歌部分|纯音乐，请欣赏|仅用于学习)/i;
  const isJunk = (t) =>
    !t ||
    CREDIT.test(t) ||
    WATER.test(t) ||
    /^[-—–=·。、\s~～]+$/.test(t) ||
    !/[0-9a-zA-Z\u4e00-\u9fa5]/.test(t);

  const kept = res.filter((l) => !isJunk(l.text));
  return kept.length >= 8 ? kept : res;
}

async function loadLyrics(song) {
  state.lyrics = [];
  state.lyricIndex = -1;
  lyricNodes._c = null;
  el.lyricsTrack.innerHTML = '';
  el.lyricsEmpty.hidden = false;
  umText(el.lyricsEmpty, '正在取回歌词…', true);

  const fetchOne = (src, id, title, dur) =>
    api('/api/lyrics', { id, source: src, title: title || '', artist: song.artist || '', dur: Math.round(dur || 0) });

  /* 上游习惯在 LRC 第一行写「歌名 - 歌手」，播放界面里等于重复标题，删掉 */
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s·\-—_()（）[\]「」]/g, '');
  const dropTitleLine = (lines) => {
    const t = norm(song.name);
    const a = norm(song.artist);
    if (!t) return lines;
    const out = lines.filter((l) => {
      const n = norm(l.text);
      if (!n) return false;
      if (n === t) return false;
      if (a && (n === t + a || n === a + t || n.startsWith(t + a))) return false;
      return true;
    });
    return out.length >= 6 ? out : lines;
  };

  try {
    const src = state.playSource || state.source;
    let r = { gc: '', msg: '' };
    let lines = [];

    /* 母带库的歌词经常张冠李戴（详情页载荷里塞的是另一首），优先取酷我同曲的 */
    if (src === 'bit24') {
      const alt = await findKuwo(song);
      if (alt && alt.id) {
        const r2 = await fetchOne('kuwo', alt.id, alt.name, alt.duration || song.duration);
        const l2 = parseLrc(r2.gc);
        if (l2.length) {
          r = r2;
          lines = l2;
        }
      }
    }

    if (!lines.length) {
      r = await fetchOne(src, song.id, song.name, song.duration);
      lines = parseLrc(r.gc);
    }

    /* 其他音源缺歌词时，同样可以用酷我同曲顶上，时间轴一致 */
    if (!lines.length && src !== 'kuwo') {
      const alt = await findKuwo(song);
      if (alt && alt.id) {
        const r2 = await fetchOne('kuwo', alt.id, alt.name, alt.duration || song.duration);
        const l2 = parseLrc(r2.gc);
        if (l2.length) {
          r = r2;
          lines = l2;
        }
      }
    }
    if (state.current !== song) return;
    lines = dropTitleLine(lines);
    if (!lines.length) {
      umText(el.lyricsEmpty, r.msg || '这个音源没有提供歌词', false);
      return;
    }
    state.lyrics = lines;
    el.lyricsEmpty.hidden = true;
    el.lyricsEmpty.classList.remove('is-busy');
    el.lyricsTrack.innerHTML = `<div class="lyric-provider" aria-hidden="true"><span>由 unknown 提供支持</span></div>` + lines
      .map((l, i) => `<p class="ly" data-t="${l.t}" data-i="${i}" data-tip="${fmtPrecise(l.t)}" tabindex="0" aria-label="${html(l.text)}，${fmtPrecise(l.t)}">${html(l.text)}</p>`)
      .join('');
    // 预先标出近邻，滚动时再细化
    syncLyrics(audio.currentTime || 0, true);
  } catch (e) {
    if (state.current !== song) return;
    el.lyricsEmpty.hidden = false;
    umText(el.lyricsEmpty, '歌词获取失败：' + e.message, false);
  }
}

function lyricNodes() {
  if (!lyricNodes._c || lyricNodes._n !== state.lyrics.length) {
    lyricNodes._n = state.lyrics.length;
    lyricNodes._c = $$('.ly', el.lyricsTrack);
  }
  return lyricNodes._c;
}

function syncLyrics(t, force = false) {
  if (!state.lyrics.length) return;
  let idx = -1;
  for (let i = 0; i < state.lyrics.length; i++) {
    if (state.lyrics[i].t <= t + 0.06) idx = i;
    else break;
  }
  /* 还没到第一句歌词时，高亮第一行，避免整屏无高亮、辉光与悬停提示无处落点 */
  if (idx < 0) idx = 0;
  if (idx === state.lyricIndex && !force) {
    // 仍要保证「邻近行」的淡化状态
    return;
  }
  state.lyricIndex = idx;
  const nodes = lyricNodes();
  nodes.forEach((n, i) => {
    n.classList.toggle('is-on', i === idx);
    n.classList.toggle('is-near', Math.abs(i - idx) === 1 || (idx === -1 && i === 0));
  });
  if (state.stageOpen && state.followLyrics && performance.now() > state.followPausedUntil) {
    centerActiveLyric(false);
  }
}

function centerActiveLyric(instant) {
  const nodes = lyricNodes();
  if (!nodes.length) return;
  const idx = Math.max(0, state.lyricIndex);
  const node = nodes[idx];
  if (!node) return;
  const target = node.offsetTop - el.lyrics.clientHeight * 0.42 + node.offsetHeight / 2;
  // 一律瞬时定位，不做滚动动画（跳秒感会拖慢跟随）
  el.lyrics.style.scrollBehavior = 'auto';
  el.lyrics.scrollTop = Math.max(0, target);
  if (instant) requestAnimationFrame(() => el.lyrics.style.scrollBehavior = '');
}

/* 用户自己滚歌词时，暂停自动跟随 3.5 秒 */
['wheel', 'touchmove'].forEach((ev) =>
  el.lyrics.addEventListener(
    ev,
    () => {
      state.followPausedUntil = performance.now() + 3500;
    },
    { passive: true },
  ),
);

el.lyricsTrack.addEventListener('click', (e) => {
  const p = e.target.closest('.ly');
  if (!p) return;
  const t = Number(p.dataset.t);
  if (Number.isFinite(t)) audio.currentTime = t;
  state.followPausedUntil = 0;
  state.followLyrics = true;
  syncLyrics(audio.currentTime || t, true);
  centerActiveLyric(false);
});

/* ================================================================== */
/* 10. 弹层：音质 / 下载                                              */
/* ================================================================== */
let sheetAnchor = null;
let sheetOnClose = null;

function closeSheet() {
  if (el.sheet.hidden) return;
  el.sheet.hidden = true;
  el.sheet.innerHTML = '';
  sheetAnchor = null;
  if (sheetOnClose) {
    const f = sheetOnClose;
    sheetOnClose = null;
    f();
  }
}

function placeSheet(anchor) {
  if (!anchor) return;
  const r = anchor.getBoundingClientRect();
  const s = el.sheet.getBoundingClientRect();
  const gap = 10;
  const margin = 10;

  let left = r.right - s.width;
  left = Math.min(Math.max(margin, left), window.innerWidth - s.width - margin);

  let top = r.top - s.height - gap;
  let originY = '100%';
  if (top < margin) {
    top = r.bottom + gap;
    originY = '0%';
  }
  top = Math.min(top, window.innerHeight - s.height - margin);

  const ox = Math.min(Math.max(r.left + r.width / 2 - left, 14), s.width - 14);
  el.sheet.style.left = left + 'px';
  el.sheet.style.top = Math.max(margin, top) + 'px';
  el.sheet.style.setProperty('--transform-origin', `${ox}px ${originY}`);
}

function downloadSheet(anchor) {
  if (!state.current || !state.resolved) {
    toast('先选一首歌');
    return;
  }
  const qs = state.resolved.qualities || [];
  if (!qs.length) {
    toast('没有可下载的档位');
    return;
  }
  // 默认选中正在播的那一档
  const onIdx = state.quality
    ? qs.findIndex((q) => q.type === state.quality.type && q.code === state.quality.code)
    : -1;
  state.chosen = onIdx >= 0 ? onIdx : Math.min(state.chosen, qs.length - 1);
  state.toMp3 = false;
  const cur = qs[state.chosen];

  el.sheet.innerHTML = `
    <p class="sheet-title">下载 · ${html(state.resolved.sourceName || SRC_NAME[state.source])}</p>
    ${qs
      .map(
        (q, i) => `
      <button type="button" class="q-row${i === state.chosen ? ' is-on' : ''}" data-q="${i}">
        <span class="q-dot"></span>
        <span class="q-name">${html(q.label || q.short || '')} · ${html(String(q.type).toUpperCase())}</span>
        <span class="q-meta">${html(q.size || '')}</span>
      </button>`,
      )
      .join('')}
    <div class="sheet-sep"></div>
    <div class="fmt-row">
      <button type="button" class="fmt is-on" data-fmt="original">保留原格式</button>
      <a class="fmt converter-link" href="https://www.freeconvert.com/zh-CN/mp3-converter" target="_blank" rel="noopener noreferrer">MP3 转换器 ↗</a>
    </div>
    <p class="sheet-hint" id="sheetHint">按源文件格式保存；需要转换格式时打开 MP3 转换器。</p>
    <button type="button" class="go" id="sheetGo">开始下载</button>`;

  el.sheet.hidden = false;
  sheetAnchor = anchor;
  syncGo();
  placeSheet(anchor);
}

function fmtHint() {
  return '按源文件格式保存；需要转换格式时打开 MP3 转换器。';
}

el.sheet.addEventListener('click', (e) => {
  const qBtn = e.target.closest('.q-row');
  if (qBtn) {
    state.chosen = Number(qBtn.dataset.q);
    $$('.q-row', el.sheet).forEach((b, i) => b.classList.toggle('is-on', i === state.chosen));
    const hint = $('#sheetHint', el.sheet);
    if (hint) hint.textContent = fmtHint();
    syncGo();
    return;
  }
  const fBtn = e.target.closest('.fmt');
  if (fBtn) {
    state.toMp3 = fBtn.dataset.fmt === 'mp3';
    LS.set('unknown.toMp3', state.toMp3 ? '1' : '0');
    $$('.fmt', el.sheet).forEach((b) => b.classList.toggle('is-on', b === fBtn));
    const hint = $('#sheetHint', el.sheet);
    if (hint) hint.textContent = fmtHint();
    return;
  }
  if (e.target.closest('#sheetGo')) {
    const btn = e.target.closest('#sheetGo');
    /* 超大档位改成「长按确认」，单击不触发 */
    if (btn.dataset.hold === '1') return;
    startDownload(btn);
  }
});

document.addEventListener('pointerdown', (e) => {
  if (el.sheet.hidden) return;
  if (e.composedPath().includes(el.sheet)) return;
  if (sheetAnchor && e.composedPath().includes(sheetAnchor)) return;
  closeSheet();
});

window.addEventListener('resize', () => {
  if (!el.sheet.hidden && sheetAnchor) placeSheet(sheetAnchor);
});

/* ================================================================== */
/* 11. 下载 + 可选转 MP3                                              */
/* ================================================================== */
const FF_LIMIT = { m4a: 48, aac: 48, ogg: 48, flac: 36, wav: 36 }; // MB，超过就按原格式存
const MP3_BITRATE = '320k';

function saveBlob(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}

function fileBase() {
  const s = state.current || {};
  return `${[s.artist, s.name].filter(Boolean).join(' - ') || s.name || 'audio'}`.replace(/[\\/:*?"<>|\r\n]/g, ' ').trim();
}

/* ---- 体积解析 / 下载按钮状态 ---- */
function mbOf(size) {
  const m = /([\d.]+)\s*(MB|GB)/i.exec(size || '');
  return m ? Number(m[1]) * (String(m[2]).toUpperCase() === 'GB' ? 1024 : 1) : 0;
}

const holdBound = new WeakSet();

function syncGo() {
  const btn = $('#sheetGo', el.sheet);
  if (!btn) return;
  const q = state.resolved && state.resolved.qualities[state.chosen];
  const mb = mbOf(q && q.size);
  const hold = mb > 80;
  btn.dataset.hold = hold ? '1' : '0';
  btn.classList.remove('is-busy', 'is-done', 'is-holding');
  btn.style.removeProperty('--hold');
  btn.innerHTML = `<span class="go-fill"></span><span class="go-label">${
    hold ? `长按下载 · ${mb.toFixed(0)}MB` : '开始下载'
  }</span>`;
  if (hold && !holdBound.has(btn)) {
    /* 母带动辄一百多兆，长按 800ms 才真的开始，避免误点 */
    holdBound.add(btn);
    UM.holdToConfirm(btn, { duration: 800, onConfirm: () => startDownload(btn) });
  }
}

/* ---- 站内下载 / 转码进度卡 ---- */
const dl = {
  hideTimer: 0,
  show(name, stage) {
    clearTimeout(this.hideTimer);
    if (el.dlName) el.dlName.textContent = name;
    this.stage(stage || '准备中');
    this.p(0, '');
    if (el.dlcard) {
      el.dlcard.hidden = false;
      el.dlcard.classList.remove('is-done', 'is-error');
    }
  },
  stage(text) {
    if (el.dlStage) el.dlStage.textContent = text;
  },
  /* p 为 null 表示总长未知 → 进度条跑马灯 */
  p(p, note) {
    if (!el.dlBar) return;
    const card = el.dlcard;
    if (p == null) {
      card && card.classList.add('is-indet');
    } else {
      card && card.classList.remove('is-indet');
      el.dlBar.style.setProperty('--p', String(Math.max(0, Math.min(1, p))));
    }
    /* UI Moments 下载进度环：环叠在下载按钮中心 */
    if (window.UMX) UMX.ring.state('loading', p == null ? null : Math.max(0, Math.min(1, p)));
    if (note != null && el.dlNum) el.dlNum.textContent = note;
  },
  done(text) {
    clearTimeout(this.hideTimer);
    if (el.dlcard) {
      el.dlcard.classList.remove('is-indet', 'is-error');
      el.dlcard.classList.add('is-done');
    }
    this.p(1, '100%');
    if (window.UMX) UMX.ring.state('done');
    this.stage(text || '已保存');
    this.hideTimer = setTimeout(() => this.hide(), 3200);
  },
  fail(msg) {
    clearTimeout(this.hideTimer);
    if (el.dlcard) {
      el.dlcard.classList.remove('is-indet');
      el.dlcard.classList.add('is-error');
    }
    this.stage(msg || '失败');
    this.p(0, '');
    if (window.UMX) UMX.ring.state('idle');
    this.hideTimer = setTimeout(() => this.hide(), 4200);
  },
  hide() {
    clearTimeout(this.hideTimer);
    if (el.dlcard) el.dlcard.hidden = true;
    if (window.UMX) UMX.ring.state('idle');
  },
};

const fmtMB = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);

function durationSec() {
  const d = el.audio && Number.isFinite(el.audio.duration) ? el.audio.duration : 0;
  if (d > 1) return Math.round(d);
  const s = (state.current && state.current.duration) || '';
  const m = /(\d+):(\d\d)/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

async function startDownload(btn) {
  if (!btn || btn.classList.contains('is-busy')) return;
  btn.classList.add('is-busy');
  btn.style.setProperty('--hold', '0');
  const label = $('.go-label', btn);
  if (label) label.textContent = '已在进行';
  const base = fileBase();
  const q = state.resolved && state.resolved.qualities[state.chosen];
  dl.show(base, wantsMp3Now(q) ? '准备转 MP3' : '准备下载');
  closeSheet();
  try {
    const r = await runDownload({
      onPhase: (t) => dl.stage(t),
      onBytes: (got, total) =>
        dl.p(total ? got / total : null, total ? `${fmtMB(got)} / ${fmtMB(total)}` : fmtMB(got)),
    });
    dl.done(r && r.note ? r.note : '已保存');
    UM.vibrate();
  } catch (e) {
    dl.fail(e && e.message ? e.message : '下载失败');
    toast(e && e.message ? e.message : '下载失败');
  }
  btn.classList.remove('is-busy');
}

const wantsMp3Now = (q) => !!(state.toMp3 && q && String(q.type || 'mp3').toLowerCase() !== 'mp3');

/* 读响应体并按字节回报进度；总长取 content-length，退而取 x-audio-estimate */
async function readWithProgress(res, onBytes) {
  const total = Number(res.headers.get('content-length') || res.headers.get('x-audio-estimate') || 0);
  if (!res.body) {
    const blob = await res.blob();
    onBytes?.(blob.size, blob.size);
    return blob;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes?.(got, total);
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
}

async function runDownload({ onPhase, onBytes } = {}) {
  const q = state.resolved && state.resolved.qualities[state.chosen];
  if (!q || !state.current) return;
  const type = String(q.type || 'mp3').toLowerCase();
  const wantsMp3 = state.toMp3 && type !== 'mp3';
  const song = state.current;

  const url = new URL('/api/download', location.origin);
  url.searchParams.set('id', song.id);
  url.searchParams.set('source', state.playSource || state.source);
  url.searchParams.set('plat', state.current.plat || '');
  url.searchParams.set('type', type);
  url.searchParams.set('fmt', wantsMp3 ? 'mp3' : 'original');
  url.searchParams.set('title', song.name || '');
  url.searchParams.set('artist', song.artist || '');
  url.searchParams.set('album', song.album || '');
  url.searchParams.set('bitrate', MP3_BITRATE);
  const dur = durationSec();
  if (dur) url.searchParams.set('dur', String(dur));

  // 只有「浏览器转码」才需要限制体积；服务端有 ffmpeg 就让它慢慢转
  const big = Number(FF_LIMIT[type] || 0);
  const serverCanTranscode = state.serverTranscode === 'server';
  let sizeMB = 0;
  const m = /([\d.]+)\s*(MB|GB)/i.exec(q.size || '');
  if (m) sizeMB = Number(m[1]) * (String(m[2]).toUpperCase() === 'GB' ? 1024 : 1);

  if (wantsMp3 && !serverCanTranscode && sizeMB && big && sizeMB > big) {
    const direct = new URL(url);
    direct.searchParams.set('fmt', 'original');
    location.href = direct.toString();
    return { note: `${sizeMB.toFixed(0)}MB 偏大 · 原格式` };
  }

  onPhase?.('连接音源');

  let res;
  try {
    res = await fetch(url, { headers: { Accept: '*/*' } });
  } catch (e) {
    throw new Error('下载失败：' + e.message);
  }

  if (!res.ok) {
    let msg = `下载失败 ${res.status}`;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch {}
    throw new Error(msg);
  }

  const mode = (res.headers.get('x-transcode') || '').toLowerCase();
  const srcSize = Number(res.headers.get('content-length') || 0);
  const srcType = (res.headers.get('x-audio-type') || type).toLowerCase();

  const needsClientConvert = wantsMp3 && mode === 'none' && srcType !== 'mp3';

  if (!needsClientConvert) {
    onPhase?.(mode.includes('->mp3') ? '服务端转码 MP3' : srcType === 'mp3' ? '下载 MP3' : `下载 ${srcType.toUpperCase()}`);
    const blob = await readWithProgress(res, onBytes);
    onPhase?.('写入文件');
    const ext = wantsMp3 && (mode.includes('->mp3') || srcType === 'mp3') ? 'mp3' : srcType === 'm4a' || srcType === 'aac' ? 'm4a' : srcType || 'mp3';
    saveBlob(blob, `${fileBase()}.${ext}`);
    return { note: ext === 'mp3' ? 'MP3 已保存' : `${ext.toUpperCase()} 已保存` };
  }

  // 服务端没有 ffmpeg：拿到原文件，用浏览器里的 ffmpeg.wasm 转
  onPhase?.('下载原文件');
  let bytes;
  try {
    const blob = await readWithProgress(res, onBytes);
    bytes = new Uint8Array(await blob.arrayBuffer());
  } catch (e) {
    throw new Error('读取音频失败：' + e.message);
  }
  if (srcSize && srcSize > (big || 48) * 1024 * 1024) {
    onPhase?.('写入文件');
    saveBlob(new Blob([bytes]), `${fileBase()}.${srcType}`);
    return { note: '文件太大 · 原格式保存' };
  }

  try {
    onPhase?.('初始化 ffmpeg');
    const mp3 = await convertToMp3(bytes, srcType, (p) => {
      onPhase?.('转码 MP3');
      dl.p(p, `${Math.round(p * 100)}%`);
    });
    onPhase?.('写入文件');
    saveBlob(new Blob([mp3], { type: 'audio/mpeg' }), `${fileBase()}.mp3`);
    return { note: 'MP3 已保存' };
  } catch (e) {
    onPhase?.('写入文件');
    saveBlob(new Blob([bytes]), `${fileBase()}.${srcType}`);
    return { note: '转码失败 · 原格式保存' };
  }
}

/* ---- ffmpeg.wasm（懒加载，单线程 core，不需要 COOP/COEP） ---- */
const FFMPEG_VERSION = '0.12.10';
const FFMPEG_CORE_VERSION = '0.12.6';
let ffmpegInst = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error('脚本加载失败: ' + src));
    document.head.appendChild(s);
  });
}

async function getFfmpeg() {
  if (ffmpegInst) return ffmpegInst;
  if (!window.FFmpegWASM) {
    await loadScript(`https://unpkg.com/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/ffmpeg.js`);
  }
  if (!window.FFmpegWASM || !window.FFmpegWASM.FFmpeg) throw new Error('ffmpeg 未加载');
  const ff = new window.FFmpegWASM.FFmpeg();
  await ff.load({
    coreURL: `https://unpkg.com/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd/ffmpeg-core.js`,
    wasmURL: `https://unpkg.com/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd/ffmpeg-core.wasm`,
  });
  ffmpegInst = ff;
  return ff;
}

async function convertToMp3(bytes, srcType, onProgress) {
  const ff = await getFfmpeg();
  const inName = `in.${srcType === 'aac' ? 'm4a' : srcType || 'm4a'}`;
  await ff.writeFile(inName, bytes);
  if (onProgress && typeof ff.on === 'function') {
    const handler = ({ progress }) => {
      if (typeof progress === 'number' && Number.isFinite(progress)) onProgress(Math.max(0, Math.min(1, progress)));
    };
    ff.on('progress', handler);
    try {
      await ff.exec([
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inName,
        '-vn',
        '-ac',
        '2',
        '-acodec',
        'libmp3lame',
        '-b:a',
        MP3_BITRATE,
        'out.mp3',
      ]);
    } finally {
      ff.off?.('progress', handler);
    }
  } else {
    await ff.exec([
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inName,
      '-vn',
      '-ac',
      '2',
      '-acodec',
      'libmp3lame',
      '-b:a',
      MP3_BITRATE,
      'out.mp3',
    ]);
  }
  const data = await ff.readFile('out.mp3');
  try {
    await ff.deleteFile(inName);
    await ff.deleteFile('out.mp3');
  } catch {}
  return data;
}

/* ================================================================== */
/* 12. toast                                                          */
/* ================================================================== */
let toastTimer = 0;
function toast(msg, ms = 2600) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  el.toast.classList.add('is-on');
  /* UI Moments 抖动（原 Code Shake）：提示出现时左右晃一下 */
  if (window.UMX) UMX.shake(el.toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.remove('is-on');
    setTimeout(() => {
      if (!el.toast.classList.contains('is-on')) el.toast.hidden = true;
    }, 260);
  }, ms);
}

/* ================================================================== */
/* 13. 事件绑定                                                       */
/* ================================================================== */
el.sources.addEventListener('click', (e) => {
  const b = e.target.closest('.src');
  if (!b || b.classList.contains('is-on')) return;
  setSource(b.dataset.source);
});

el.rows.addEventListener('click', (e) => {
  const more = e.target.closest('.row-more');
  const row = e.target.closest('.row');
  if (!row) return;
  const i = Number(row.dataset.i);
  if (more) {
    e.stopPropagation();
    if (i !== state.queueIndex || !state.resolved) {
      // 没在播这首：先切过去，再开下载面板
      playIndex(i, { autoplay: false }).then(() => {
        if (state.resolved) downloadSheet(more);
        else toast('这首歌没有可用档位');
      });
    } else {
      downloadSheet(el.dDownload);
    }
    return;
  }
  if (i === state.queueIndex && audio.src) {
    togglePlay();
    return;
  }
  playIndex(i);
});

el.rows.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const row = e.target.closest('.row');
  if (!row) return;
  e.preventDefault();
  playIndex(Number(row.dataset.i));
});

el.play.addEventListener('click', togglePlay);
el.sPlay.addEventListener('click', togglePlay);
el.prev.addEventListener('click', () => step(-1));
el.next.addEventListener('click', () => step(1));
el.sPrev.addEventListener('click', () => step(-1));
el.sNext.addEventListener('click', () => step(1));

el.dQuality.addEventListener('click', (e) => {
  e.stopPropagation();
  downloadSheet(el.dQuality);
});
el.sQuality.addEventListener('click', (e) => {
  e.stopPropagation();
  downloadSheet(el.sQuality);
});
el.dDownload.addEventListener('click', (e) => {
  e.stopPropagation();
  downloadSheet(el.dDownload);
});
el.sDownload.addEventListener('click', (e) => {
  e.stopPropagation();
  downloadSheet(el.sDownload);
});

el.more.addEventListener('click', () => loadList());

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
  if (e.key === 'Escape') {
    if (!el.sheet.hidden) return closeSheet();
    if (state.stageOpen) return closeStage();
  }
  if (typing) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'ArrowRight' && e.altKey) {
    step(1);
  } else if (e.key === 'ArrowLeft' && e.altKey) {
    step(-1);
  } else if (e.key === '/') {
    e.preventDefault();
    el.q.focus();
  }
});

/* ================================================================== */
/* 14. 启动                                                           */
/* ================================================================== */
function initVisitCounter() {
  if (!el.visitTotal) return;
  fetch('/api/visits', { method: 'POST', headers: { Accept: 'application/json' } })
    .then((r) => r.json())
    .then((data) => {
      const total = Number(data.total);
      if (!Number.isFinite(total)) return;
      const start = performance.now();
      const from = Math.max(0, total - 1);
      const tick = (now) => {
        const p = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, (now - start) / 520);
        const eased = 1 - Math.pow(1 - p, 3);
        el.visitTotal.textContent = Math.round(from + (total - from) * eased).toLocaleString('zh-CN');
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })
    .catch(() => { el.visitTotal.textContent = '—'; });
}

function boot() {
  initVisitCounter();
  setSource(state.source, { reload: false });
  placeSeg();
  requestAnimationFrame(placeSeg);
  window.addEventListener('resize', placeSeg);

  /* ---- 动效层接线 ---- */
  // 1. 列表行磁吸（只跟鼠标，触屏不动）
  UM.magnet(el.rows, { strength: 5, selector: '.row' });

  // 2. 全局涟漪 + 触感反馈
  document.addEventListener(
    'pointerdown',
    (e) => {
      const host = e.target.closest('.row, .src, .ic, .pill, .fmt, .q-row, .go, .more, .dock-art, .stage-close');
      if (!host || host.classList.contains('is-holding')) return;
      UM.ripple(host, e);
      UM.vibrate();
    },
    { passive: true },
  );

  // 3. 封面跟随指针微倾 + 播放中呼吸（呼吸在 CSS 里，body.is-playing 触发）
  UM.tilt($('.stage-art', el.stage) || el.stageCover, { max: 4.5 });
  UM.tilt(el.dockArt, { max: 7 });

  // 4. 下拉刷新：到顶再往下拉，橡皮筋跟手，松手刷新当前列表
  if (el.pull) {
    UM.pullToRefresh(
      document.scrollingElement || document.documentElement,
      el.pull,
      {
        threshold: 64,
        onRefresh: async () => {
          await loadList({ reset: true });
        },
      },
    );
  }

  // 5. 打字机大标题
  if (el.heroText) {
    UM.typewriter(el.heroText, {
      words: ['unknown', 'unknown music'],
      typeMs: 88,
      delMs: 44,
      holdMs: 2600,
      gapMs: 420,
    });
  }

  // 6. 进度卡上的 × 收起
  el.dlHide?.addEventListener('click', () => dl.hide());

  // 服务端能不能转码，决定下载时是就地转还是在浏览器里转
  fetch('/api/health')
    .then((r) => r.json())
    .then((h) => {
      state.serverTranscode = h.transcode || 'none';
    })
    .catch(() => {
      state.serverTranscode = 'none';
    });

  // URL 里带关键词/音源就直接搜
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const hk = hash.get('q');
  const hs = hash.get('s');
  if (hs) setSource(hs, { reload: false });
  if (hk) {
    state.keyword = hk;
    el.q.value = hk;
    el.qClear.hidden = false;
  }
  loadList({ reset: true });
}

boot();

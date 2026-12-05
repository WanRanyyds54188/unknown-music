/**
 * 改版自检：黑白 UI + 四音源 + 播放界面/歌词 + 下载（可选转 MP3）
 * 用法: node verify-v2.mjs
 */
import puppeteer from 'puppeteer-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://127.0.0.1:5178';
const log = (...a) => console.log(...a);
const errors = [];
const notes = [];

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--window-size=1440,960'],
  defaultViewport: { width: 1440, height: 960 },
});

const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200));
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 200)));

const dl = [];
page.on('response', async (r) => {
  if (r.url().includes('/api/download')) {
    dl.push({ status: r.status(), headers: r.headers() });
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 推入/弹出的 transform 过渡期里 puppeteer 偶尔会算到旧坐标，重试几次即可 */
const rawClick = page.click.bind(page);
page.click = async (sel, opts) => {
  for (let i = 0; i < 4; i++) {
    try {
      return await rawClick(sel, opts);
    } catch (e) {
      if (!/covered by/.test(e.message) || i === 3) throw e;
      await sleep(400);
    }
  }
};

async function typeQuery(text) {
  await page.evaluate((t) => {
    const q = document.querySelector('#q');
    q.value = t;
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.focus();
  }, text);
  await page.keyboard.press('Enter');
}

async function playFirstRow() {
  await page.click('.row');
  await page.waitForFunction(
    () => {
      const t = document.querySelector('#dQuality').textContent.trim();
      return t !== '…' && t !== '';
    },
    { timeout: 90000 },
  );
  await sleep(2600);
}

/* ---------------- 1. 首页 ---------------- */
await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.row', { timeout: 30000 });

const home = await page.evaluate(() => {
  const g = (s) => document.querySelector(s);
  const r = (s) => g(s).getBoundingClientRect();
  return {
    title: document.title,
    brand: g('.brand-name').textContent.trim(),
    eyebrow: g('#eyebrow').textContent.trim(),
    heading: g('#heading').textContent.trim(),
    meta: g('#meta').textContent.trim(),
    rows: document.querySelectorAll('.row').length,
    fontOk: document.fonts.check('16px "Unknown Sans"'),
    fontLoaded: [...document.fonts].map((f) => `${f.family}:${f.status}`).join(','),
    segW: Math.round(g('#sources .seg').getBoundingClientRect().width),
    dockBottom: Math.round(r('#dock').bottom),
    winH: window.innerHeight,
    scrollW: document.documentElement.scrollWidth,
    winW: window.innerWidth,
    blobs: document.querySelectorAll('.blob').length,
    favicon: g('link[rel=icon]').getAttribute('href'),
    bg: getComputedStyle(document.body).backgroundColor,
  };
});
log('首页:', JSON.stringify(home));

/* ---------------- 2. 搜 kuwo → 播放 ---------------- */
await typeQuery('告五人');
await page.waitForFunction(() => /SEARCH/.test(document.querySelector('#eyebrow').textContent), { timeout: 40000 });
const s1 = await page.evaluate(() => ({
  heading: document.querySelector('#heading').textContent,
  meta: document.querySelector('#meta').textContent,
  rows: document.querySelectorAll('.row').length,
  first: document.querySelector('.row-name-text').textContent,
  sub: document.querySelector('.row-sub').textContent,
  dur: document.querySelector('.row-dur').textContent,
}));
log('搜索(kuwo):', JSON.stringify(s1));

await playFirstRow();
const play = await page.evaluate(() => {
  const a = document.querySelector('#audio');
  return {
    dockTitle: document.querySelector('#dockTitle').textContent,
    dockArtist: document.querySelector('#dockArtist').textContent,
    playing: !a.paused,
    time: +a.currentTime.toFixed(2),
    dur: +a.duration.toFixed(1),
    quality: document.querySelector('#dQuality').textContent,
    sQuality: document.querySelector('#sQuality').textContent,
    barW: document.querySelector('#bar').style.width,
    isPlayingClass: document.body.classList.contains('is-playing'),
    rowPlaying: document.querySelectorAll('.row.is-playing').length,
    eq: document.querySelectorAll('.row.is-playing .eq i').length,
  };
});
log('播放:', JSON.stringify(play));
if (!play.playing) errors.push('音频没有播放');
if (play.time < 0.5) errors.push('播放进度没推进: ' + play.time);
await page.screenshot({ path: 'shot-v2-home.png' });

/* ---------------- 3. 播放界面 + 歌词 ---------------- */
await page.click('#dLyric');
await sleep(1500);
const stage = await page.evaluate(() => ({
  open: document.querySelector('#stage').classList.contains('is-open'),
  title: document.querySelector('#stageTitle').textContent,
  artist: document.querySelector('#stageArtist').textContent,
  source: document.querySelector('#stageSource').textContent,
  lyrics: document.querySelectorAll('.ly').length,
  active: document.querySelector('.ly.is-on')?.textContent || '',
  empty: document.querySelector('#lyricsEmpty').hidden ? '' : document.querySelector('#lyricsEmpty').textContent,
  now: document.querySelector('#sNow').textContent,
  dur: document.querySelector('#sDur').textContent,
  bg: document.querySelector('#stageBg').style.backgroundImage.slice(0, 42),
  coverShown: !document.querySelector('#stageCover').hidden,
  scrollTop: Math.round(document.querySelector('#lyrics').scrollTop),
}));
log('播放界面:', JSON.stringify(stage));
if (!stage.open) errors.push('播放界面没打开');
if (!stage.lyrics) notes.push('这首没歌词：' + stage.empty);
await page.screenshot({ path: 'shot-v2-stage.png' });

if (stage.lyrics > 6) {
  await page.click('.lyrics-track .ly:nth-child(6)');
  await sleep(800);
  const after = await page.evaluate(() => +document.querySelector('#audio').currentTime.toFixed(2));
  log('点歌词跳到:', after);
}

await page.click('#sClose');
await sleep(700);
const closed = await page.evaluate(() => document.querySelector('#stage').classList.contains('is-open'));
log('收起后 open =', closed);
if (closed) errors.push('播放界面没收起');

/* ---------------- 4. 下载面板（酷我：默认应选中正在播的档） ---------------- */
await page.click('#dDownload');
await sleep(500);
const sheet = await page.evaluate(() => ({
  hidden: document.querySelector('#sheet').hidden,
  title: document.querySelector('.sheet-title')?.textContent || '',
  rows: [...document.querySelectorAll('#sheet .q-row')].map(
    (b) => b.querySelector('.q-name').textContent.trim() + ' ' + b.querySelector('.q-meta').textContent + (b.classList.contains('is-on') ? ' *' : ''),
  ),
  fms: [...document.querySelectorAll('#sheet .fmt')].map((b) => b.textContent + (b.classList.contains('is-on') ? '*' : '')),
  hint: document.querySelector('#sheetHint')?.textContent || '',
  rect: (() => {
    const r = document.querySelector('#sheet').getBoundingClientRect();
    return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) };
  })(),
}));
log('下载面板(kuwo):', JSON.stringify(sheet));
if (sheet.hidden) errors.push('下载面板没打开');
await page.screenshot({ path: 'shot-v2-sheet.png' });
await page.keyboard.press('Escape');
await sleep(300);

/* ---------------- 5. QQ 音乐：m4a → mp3 真转码 ---------------- */
await page.click('.src[data-source="qq"]');
await sleep(600);
await typeQuery('告五人');
await page.waitForFunction(
  () =>
    /QQ/.test(document.querySelector('#eyebrow').textContent) &&
    document.querySelector('#heading').textContent.trim() === '告五人' &&
    /共/.test(document.querySelector('#meta').textContent) &&
    document.querySelectorAll('.row').length > 0,
  { timeout: 60000 },
);
await sleep(700);
await playFirstRow();
const qqPlay = await page.evaluate(() => {
  const a = document.querySelector('#audio');
  return {
    title: document.querySelector('#dockTitle').textContent,
    quality: document.querySelector('#dQuality').textContent,
    sQuality: document.querySelector('#sQuality').textContent,
    playing: !a.paused,
    time: +a.currentTime.toFixed(2),
    src: a.src.slice(0, 46),
  };
});
log('QQ 播放:', JSON.stringify(qqPlay));

await page.click('#dDownload');
await sleep(500);
const qqSheet = await page.evaluate(() => ({
  rows: [...document.querySelectorAll('#sheet .q-row')].map(
    (b) =>
      (b.querySelector('.q-name')?.textContent || '').trim() +
      ' ' +
      (b.querySelector('.q-meta')?.textContent || '') +
      (b.classList.contains('is-on') ? ' *' : ''),
  ),
  fmt: [...document.querySelectorAll('#sheet .fmt')].find((b) => b.classList.contains('is-on'))?.textContent,
  hint: document.querySelector('#sheetHint').textContent,
}));
log('QQ 下载面板:', JSON.stringify(qqSheet));

dl.length = 0;
await page.click('#sheetGo');
await sleep(9000);
log('QQ 下载响应:', JSON.stringify(dl.map((d) => ({ status: d.status, xt: d.headers['x-transcode'], ct: d.headers['content-type'], cd: (d.headers['content-disposition'] || '').slice(-24) }))));
const qqToast = await page.evaluate(() => document.querySelector('#toast').textContent);
log('QQ 下载 toast:', qqToast);

const okMp3 = dl.some((d) => /mp3/i.test(d.headers['content-type'] || ''));
if (!okMp3) notes.push('QQ 档位检查：' + JSON.stringify(dl.map((d) => d.headers['content-type'])));

/* ---------------- 6. 24bit 母带源 ---------------- */
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.querySelector('#sheet').hidden, { timeout: 8000 }).catch(() => {});
await page.click('.src[data-source="bit24"]');
await page.waitForFunction(() => /24bit/i.test(document.querySelector('#eyebrow').textContent), { timeout: 20000 });
await sleep(400);
await typeQuery('晴天');
await page.waitForFunction(
  () =>
    document.querySelector('#heading').textContent.trim() === '晴天' &&
    [...document.querySelectorAll('.row-name-text')].some((n) => /晴天/.test(n.textContent)),
  { timeout: 90000 },
);
await sleep(600);
const b24 = await page.evaluate(() => ({
  eyebrow: document.querySelector('#eyebrow').textContent,
  meta: document.querySelector('#meta').textContent,
  rows: document.querySelectorAll('.row').length,
  first: document.querySelector('.row-name-text').textContent,
  sub: document.querySelector('.row-sub').textContent,
}));
log('搜索(24bit):', JSON.stringify(b24));

/* 挑一首有直链的：优先点「晴天 - 周杰伦」那行 */
const picked = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.row')];
  const idx = rows.findIndex((r) => /晴天/.test(r.querySelector('.row-name-text').textContent) && /周杰伦/.test(r.querySelector('.row-sub').textContent));
  const use = idx >= 0 ? idx : 0;
  rows[use].click();
  return { idx: use, name: rows[use].querySelector('.row-name-text').textContent };
});
log('点第', picked.idx, '行:', picked.name);
await page.waitForFunction(() => document.querySelector('#dQuality').textContent.trim() !== '…', { timeout: 90000 });
await sleep(3200);
const b24play = await page.evaluate(() => {
  const a = document.querySelector('#audio');
  return {
    quality: document.querySelector('#dQuality').textContent,
    sQuality: document.querySelector('#sQuality').textContent,
    playing: !a.paused,
    time: +a.currentTime.toFixed(2),
    dur: +a.duration.toFixed(1),
    toast: document.querySelector('#toast').textContent,
    src: a.src.slice(0, 46),
  };
});
log('24bit 播放:', JSON.stringify(b24play));

await page.click('#dLyric');
await sleep(1800);
const b24ly = await page.evaluate(() => ({
  lyrics: document.querySelectorAll('.ly').length,
  active: document.querySelector('.ly.is-on')?.textContent || '',
  empty: document.querySelector('#lyricsEmpty').hidden ? '' : document.querySelector('#lyricsEmpty').textContent,
}));
log('24bit 歌词:', JSON.stringify(b24ly));
await page.screenshot({ path: 'shot-v2-stage-24bit.png' });
await page.click('#sClose');
await sleep(500);

await page.click('#dDownload');
await sleep(500);
const b24sheet = await page.evaluate(() => ({
  rows: [...document.querySelectorAll('#sheet .q-row')].map(
    (b) => b.querySelector('.q-name').textContent.trim() + ' ' + b.querySelector('.q-meta').textContent + (b.classList.contains('is-on') ? ' *' : ''),
  ),
  hint: document.querySelector('#sheetHint').textContent,
}));
log('24bit 下载面板:', JSON.stringify(b24sheet));
await page.screenshot({ path: 'shot-v2-sheet-24bit.png' });
await page.keyboard.press('Escape');

/* ---------------- 7. 移动端 ---------------- */
const browser2 = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
});
const m = await browser2.newPage();
await m.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const merr = [];
m.on('pageerror', (e) => merr.push(e.message.slice(0, 120)));
m.on('console', (x) => {
  if (x.type() === 'error') merr.push(x.text().slice(0, 120));
});
await m.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 60000 });
try {
  await m.waitForSelector('.row', { timeout: 20000 });
} catch {
  notes.push('移动端首屏推荐为空，重载一次');
  await sleep(2500);
  await m.reload({ waitUntil: 'networkidle2', timeout: 60000 });
  await m.waitForSelector('.row', { timeout: 30000 });
}
const mob = await m.evaluate(() => {
  const g = (s) => document.querySelector(s);
  const r = (s) => g(s).getBoundingClientRect();
  return {
    scrollW: document.documentElement.scrollWidth,
    winW: window.innerWidth,
    rows: document.querySelectorAll('.row').length,
    sourcesDisplay: getComputedStyle(g('#sources')).display,
    segDisplay: getComputedStyle(g('#sources .seg')).display,
    rowH: Math.round(r('.row').height),
    indexDisplay: getComputedStyle(g('.row-index')).display,
    dockTop: Math.round(r('#dock').top),
    dockH: Math.round(r('#dock').height),
    winH: window.innerHeight,
    topH: Math.round(r('.top').height),
  };
});
log('移动端:', JSON.stringify(mob), 'errs:', merr.length ? merr : '无');
if (mob.scrollW > mob.winW) errors.push('移动端横向溢出 ' + mob.scrollW + ' > ' + mob.winW);
await m.screenshot({ path: 'shot-v2-mobile.png' });

await m.click('.row');
await m.waitForFunction(() => document.querySelector('#dQuality').textContent.trim() !== '…', { timeout: 60000 });
await sleep(1800);
await m.click('#dockArt');
await sleep(1500);
const mstage = await m.evaluate(() => {
  const g = (s) => document.querySelector(s);
  const r = (s) => g(s).getBoundingClientRect();
  return {
    open: g('#stage').classList.contains('is-open'),
    artW: Math.round(r('.stage-art').width),
    lyricsH: Math.round(r('#lyrics').height),
    lyrics: document.querySelectorAll('.ly').length,
    footBottom: Math.round(r('.stage-foot').bottom),
    winH: window.innerHeight,
    scrollW: document.documentElement.scrollWidth,
  };
});
log('移动端播放界面:', JSON.stringify(mstage));
await m.screenshot({ path: 'shot-v2-mobile-stage.png' });
if (merr.length) errors.push(...merr.map((e) => 'mobile: ' + e));

const health = await (await fetch(BASE + '/api/health')).json();
log('health:', JSON.stringify(health));

log('\n=== 错误 ===');
log(errors.length ? errors.join('\n') : '无');
if (notes.length) log('备注:', notes.join(' | '));
await browser2.close();
await browser.close();
process.exit(errors.length ? 1 : 0);

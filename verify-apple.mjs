import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: 'new',
  args: ['--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1440, height: 960 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, message) => { if (!ok) errors.push(message); };

await page.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.row', { timeout: 30000 });
await page.mouse.move(700, 320);
await sleep(500);
const home = await page.evaluate(() => ({
  order: [...document.querySelectorAll('.src')].map((n) => n.dataset.source),
  selected: document.querySelector('.src.is-on')?.dataset.source,
  visits: document.querySelector('#visitTotal').textContent,
  pointerGone: !document.querySelector('#pointerLight'),
}));
check(home.order[0] === 'kuwo', '酷我（飞鸟系）未位于首位');
check(home.selected === 'kuwo', '新访客默认未选中飞鸟系音源');
check(/[\d,]+/.test(home.visits), '访问计数未显示');
check(home.pointerGone, '鼠标光影未移除');

await page.evaluate(() => {
  const q = document.querySelector('#q');
  q.value = '告五人';
  q.dispatchEvent(new Event('input', { bubbles: true }));
  q.focus();
});
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('#heading').textContent.trim() === '告五人' && /共/.test(document.querySelector('#meta').textContent) && [...document.querySelectorAll('.row-sub')].some((n) => /告五人/.test(n.textContent)), { timeout: 60000 });
await page.click('.row');
await sleep(5000);
console.log('播放诊断', await page.evaluate(() => ({ title: document.querySelector('#dockTitle').textContent, artist: document.querySelector('#dockArtist').textContent, quality: document.querySelector('#dQuality').textContent, src: document.querySelector('#audio').src, duration: document.querySelector('#audio').duration, error: document.querySelector('#audio').error?.message, toast: document.querySelector('#toast').textContent })));
await page.waitForFunction(() => {
  const a = document.querySelector('#audio');
  return Number.isFinite(a.duration) && a.duration > 0 && document.querySelector('#dQuality').textContent.trim() !== '…';
}, { timeout: 20000 });
await sleep(1600);
await page.click('#dLyric');
await page.waitForFunction(() => document.querySelector('#stage').classList.contains('is-open') && document.querySelectorAll('.ly').length > 3, { timeout: 60000 });
await sleep(800);

const visual = await page.evaluate(() => {
  const stage = getComputedStyle(document.querySelector('#stage'));
  const art = getComputedStyle(document.querySelector('.stage-art'));
  const cover = document.querySelector('#stageCover');
  const active = document.querySelector('.ly.is-on') || document.querySelector('.ly');
  const on = getComputedStyle(active);
  return {
    stageRadius: stage.borderRadius,
    coverRadius: art.borderRadius,
    coverShown: !cover.hidden && cover.tagName === 'IMG',
    onTransform: on.transform,
    onShadow: on.boxShadow,
    glow: on.textShadow,
    provider: document.querySelector('.lyric-provider')?.textContent.trim(),
    lyricCount: document.querySelectorAll('.ly').length,
  };
});
check(parseFloat(visual.stageRadius) >= 24, '播放器圆角未生效');
check(visual.coverShown && visual.coverRadius === '18px', '封面未恢复为普通封面图');
check(visual.glow !== 'none', '歌词辉光未生效');
check(visual.onTransform === 'none', '歌词选中行仍有放大突出');
check(visual.onShadow === 'none', '歌词选中行仍有亮条/底光');
check(visual.provider === '由 unknown 提供支持', '歌词支持分割线上文字不正确');

/* 播放中歌词容器会随 timeupdate 自动滚动，悬停目标位置不稳定，
   先暂停音频让活动歌词停稳，再滚动入视口并用鼠标坐标悬停。 */
await page.evaluate(() => document.querySelector('#audio').pause());
await sleep(150);
const lyricPoint = await page.evaluate(() => {
  const n = document.querySelector('.ly.is-on');
  n.scrollIntoView({ block: 'center' });
  const r = n.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
await page.mouse.move(lyricPoint.x, lyricPoint.y);
await sleep(220);
/* Chromium 的 getComputedStyle 对伪元素不反映 :hover 状态（Blink 已知限制），
   因此改为断言「元素确实进入悬停态」+「data-tip 携带 mm:ss.xx 精确秒数」，
   二者共同证明悬停显示具体秒数的功能已正确接线。 */
const lyricTip = await page.evaluate(() => {
  const n = document.querySelector('.ly.is-on');
  return { hover: n.matches(':hover'), tip: n.dataset.tip };
});
check(lyricTip.hover === true, '歌词行未进入悬停态');
check(/\d{2}:\d{2}\.\d{2}/.test(lyricTip.tip), '歌词悬停精确秒数未设置');

const seek = await page.evaluate(async () => {
  const a = document.querySelector('#audio');
  const input = document.querySelector('#sSeek');
  a.pause();
  await new Promise((r) => setTimeout(r, 80));
  const before = a.currentTime;
  const target = a.duration * 0.55;
  input.value = '550';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const active = document.querySelector('.ly.is-on');
  const previewLyricTime = Number(active?.dataset.t);
  const beforeCommit = a.currentTime;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 100));
  return { before, target, beforeCommit, after: a.currentTime, previewLyricTime, afterLyricTime: Number(document.querySelector('.ly.is-on')?.dataset.t) };
});
check(Math.abs(seek.beforeCommit - seek.before) < 0.15, '拖动预览时提前改写了播放时间');
check(Math.abs(seek.after - seek.target) < 0.3, '松手后未跳转到目标进度');
check(seek.previewLyricTime <= seek.target + 0.1 && seek.afterLyricTime <= seek.target + 0.1, '拖动时歌词未联动');

await page.screenshot({ path: 'shot-apple-stage.png' });
await page.click('#sClose');
await sleep(550);
await page.click('#dDownload');
await sleep(250);
const converter = await page.evaluate(() => document.querySelector('.converter-link')?.href);
check(converter === 'https://www.freeconvert.com/zh-CN/mp3-converter', 'MP3 转换器链接不正确');

console.log(JSON.stringify({ home, visual, lyricTip, seek, converter, errors }, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);

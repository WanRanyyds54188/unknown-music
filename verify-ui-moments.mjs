/* UI Moments 动效移植验收：node verify-ui-moments.mjs（需要本地 5178 服务在跑）
 * 逐项检查：挂载、多米诺入场、叶片翻页、纸飞机、节拍 loader、墨滴、播放爆发、
 * 潮汐进度、下载进度环、toast 抖动、减弱动效、移动端四列。 */
import puppeteer from 'puppeteer-core';

const BASE = 'http://127.0.0.1:5178/';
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
const results = [];
let failed = 0;
const check = (ok, name, detail) => {
  results.push({ ok, name, detail: ok ? undefined : detail });
  if (!ok) failed += 1;
};

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.row', { timeout: 30000 });
await sleep(1200);

/* ---- 1. 挂载 + 多米诺入场 + 音源四列 ---- */
const boot = await page.evaluate(() => {
  const api = (o, ...keys) => !!o && keys.every((k) => typeof o[k] === 'function');
  const srcs = [...document.querySelectorAll('.src')];
  /* 入场动画可能已结束（backwards fill 结束后 getAnimations 拿不到），
     重新渲染一次，再立刻抓元素读动画参数 */
  paintRows();
  const row = document.querySelector('.row');
  const rect = row.getBoundingClientRect();
  const r3 = document.querySelectorAll('.row')[3];
  const r3s = r3 ? getComputedStyle(r3) : null;
  const kf = row.getAnimations()[0]?.effect.getKeyframes() || [];
  return {
    umx:
      api(window.UMX?.tide, 'set', 'playing') &&
      api(window.UMX?.leaf, 'flip') &&
      api(window.UMX?.plane, 'fly', 'back') &&
      api(window.UMX?.ring, 'state', 'mount') &&
      api(window.UMX, 'burst', 'shake', 'ink', 'beat'),
    tideCanvas: !!document.querySelector('.seek-wrap > canvas.um-tide'),
    playButtons: document.querySelectorAll('.ic-play').length,
    inkFill: document.querySelectorAll('.ic-play > .ink-fill').length,
    inkSplash: document.querySelectorAll('.ic-play > .ink-splash').length,
    beats: [!!document.querySelector('#state > .um-beat'), !!document.querySelector('#lyricsEmpty > .um-beat')],
    rings: document.querySelectorAll('#dDownload > .dl-ring, #sDownload > .dl-ring').length,
    srcSameRow: srcs.length === 4 && srcs.every((s) => Math.abs(s.getBoundingClientRect().top - srcs[0].getBoundingClientRect().top) < 2),
    srcCount: srcs.length,
    rowAnim: r3s ? {
      name: r3s.animationName,
      dur: r3s.animationDuration,
      delay: r3s.animationDelay,
      originX: r3s.transformOrigin,
      layoutW: row.offsetWidth,
      layoutH: row.offsetHeight,
    } : null,
    rowKeyframe: kf.map((k) => k.transform).filter(Boolean).join(' | '),
    beatHidden: getComputedStyle(document.querySelector('#state > .um-beat')).display === 'none',
    pointerLightGone: !document.querySelector('#pointerLight'),
  };
});
check(boot.umx, 'window.UMX 接口不完整', boot);
check(boot.tideCanvas, '潮汐画布未挂到 .seek-wrap', boot);
check(boot.playButtons === 2 && boot.inkFill === 2 && boot.inkSplash === 2, '墨滴结构没有注入到两个播放键', boot);
check(boot.beats.every(Boolean), '节拍 loader 没有注入 #state / #lyricsEmpty', boot);
check(boot.rings === 2, '下载进度环没有注入两个下载键', boot);
check(boot.srcCount === 4 && boot.srcSameRow, '音源栏不是四个 / 不在同一行', boot);
const originOk =
  boot.rowAnim &&
  boot.rowAnim.name === 'row-in' &&
  boot.rowAnim.dur === '0.32s' &&
  boot.rowAnim.delay === '0.12s' &&
  /* computed transform-origin 以 px 返回，基于布局尺寸（不受动画变换影响）：
     50% 中心 x = 布局宽/2，100% 底边 y = 布局高 */
  Math.abs(parseFloat(boot.rowAnim.originX.split(' ')[0]) - boot.rowAnim.layoutW / 2) < 2 &&
  Math.abs(parseFloat(boot.rowAnim.originX.split(' ')[1]) - boot.rowAnim.layoutH) < 2 &&
  /rotateX\(28deg\)/.test(boot.rowKeyframe);
check(originOk, '列表行多米诺入场参数不对', { anim: boot.rowAnim, kf: boot.rowKeyframe });
check(boot.beatHidden, '空闲状态下节拍 loader 不该显示', boot);
check(boot.pointerLightGone, '鼠标光影元素仍在', boot);

/* ---- 2. 叶片翻页：切到第 2 个音源，.seg 应当有一段 460ms 的翻转动画 ---- */
const leaf = await page.evaluate(() => {
  const seg = document.querySelector('.seg');
  const before = seg.getBoundingClientRect().x;
  document.querySelectorAll('.src')[1].click();
  const anims = seg.getAnimations();
  const last = anims[anims.length - 1];
  return {
    count: anims.length,
    duration: last ? last.effect.getTiming().duration : 0,
    frames: last ? last.effect.getKeyframes().length : 0,
    hasRotateY: last ? /rotateY/.test(JSON.stringify(last.effect.getKeyframes())) : false,
    before,
  };
});
await sleep(1600);
const leafAfter = await page.evaluate(() => ({
  x: document.querySelector('.seg').getBoundingClientRect().x,
  on: document.querySelector('.src.is-on')?.dataset.source,
  rows: document.querySelectorAll('.row').length,
}));
check(leaf.count >= 1 && leaf.duration === 460 && leaf.frames === 3 && leaf.hasRotateY, '切音源没有触发叶片翻页动画', leaf);
check(leafAfter.on === 'qq' && leafAfter.x > leaf.before + 20 && leafAfter.rows > 0, '叶片没有滑到目标音源', { leaf, leafAfter });

/* 切回酷我，后面都用酷我测 */
await page.evaluate(() => document.querySelectorAll('.src')[0].click());
await page.waitForFunction(() => document.querySelectorAll('.row').length > 0, { timeout: 60000 });
await sleep(1500);

/* ---- 3. toast 抖动 ---- */
const toastShake = await page.evaluate(() => {
  const node = document.querySelector('#toast');
  toast('抖动测试', 600);
  const anims = node.getAnimations();
  const frames = anims[0] ? anims[0].effect.getKeyframes() : [];
  return {
    on: node.classList.contains('is-on'),
    count: anims.length,
    duration: anims[0] ? anims[0].effect.getTiming().duration : 0,
    xs: frames.map((f) => f.transform).filter(Boolean),
  };
});
check(toastShake.on && toastShake.count >= 1 && toastShake.duration === 420 && toastShake.xs.length === 6, 'toast 没有抖动', toastShake);
await sleep(900);

/* ---- 4. 纸飞机 + 节拍 loader：回车搜索的同一帧检查 ---- */
await page.evaluate(() => {
  const q = document.querySelector('#q');
  q.value = '告五人';
  q.focus();
});
await page.keyboard.press('Enter');
const search = await page.evaluate(() => {
  const icon = document.querySelector('.search-icon');
  const state = document.querySelector('#state');
  const anims = icon.getAnimations();
  return {
    planeAnims: anims.length,
    planeDuration: anims[0] ? anims[0].effect.getTiming().duration : 0,
    stateBusy: state.classList.contains('is-busy'),
    stateShown: !state.hidden,
    beatDisplay: getComputedStyle(state.querySelector('.um-beat')).display,
    stateText: state.querySelector('.um-text')?.textContent,
    beatAnim: state.querySelector('.um-beat-dot').getAnimations().length,
  };
});
await page.waitForFunction(() => [...document.querySelectorAll('.row-sub')].some((n) => /告五人/.test(n.textContent)), { timeout: 60000 });
await sleep(2300);
const searchAfter = await page.evaluate(() => {
  const icon = document.querySelector('.search-icon');
  const state = document.querySelector('#state');
  return {
    opacity: getComputedStyle(icon).opacity,
    anims: icon.getAnimations().length,
    busy: state.classList.contains('is-busy'),
    hidden: state.hidden,
  };
});
check(search.planeAnims >= 1 && search.planeDuration === 560, '搜索时纸飞机没有起飞', search);
check(
  search.stateBusy && search.stateShown && search.beatDisplay === 'inline-block' && search.beatAnim >= 1 && search.stateText === '正在找…',
  '取数据期间节拍 loader 没有出现',
  search
);
check(searchAfter.opacity === '1' && searchAfter.anims === 0 && !searchAfter.busy && searchAfter.hidden, '结果回来后纸飞机/节拍 loader 没有复位', searchAfter);

/* ---- 5. 墨滴 + 播放爆发 ---- */
await page.click('.row');
await page.waitForFunction(() => document.body.classList.contains('is-playing'), { polling: 'raf', timeout: 30000 });
/* 爆发层在 audio.play() promise 兑现后才出现，先等它出现再数火花 */
await page.waitForFunction(() => !!document.querySelector('.um-burst'), { polling: 'raf', timeout: 5000 }).catch(() => {});
const ink = await page.evaluate(() => {
  const btn = document.querySelector('#play');
  const burst = document.querySelector('.um-burst');
  return {
    splashAnims: [...btn.querySelectorAll('.ink-splash i')].reduce((n, i) => n + i.getAnimations().length, 0),
    iconAnims: [...btn.querySelectorAll('svg')].reduce((n, s) => n + s.getAnimations().length, 0),
    burst: !!burst,
    burstSparks: burst ? burst.querySelectorAll('i').length : 0,
    overflow: getComputedStyle(btn).overflow,
  };
});
await sleep(900);
const inkAfter = await page.evaluate(() => ({
  clip: getComputedStyle(document.querySelector('#play .ink-fill')).clipPath,
  burstGone: !document.querySelector('.um-burst'),
  color: getComputedStyle(document.querySelector('#play')).color,
}));
check(ink.splashAnims >= 1 && ink.iconAnims >= 1 && ink.overflow === 'visible', '播放时墨滴没有溅开', ink);
check(ink.burst && ink.burstSparks === 8, '播放爆发层没有出现（应有 8 个火花）', ink);
/* 终值必须是内切圆 circle(50%)：写成 100% 会把正方形四角染黑（"黑方块"回归） */
const inkAfterShape = await page.evaluate(() => {
  const fill = document.querySelector('#play .ink-fill');
  return {
    fillRadius: getComputedStyle(fill).borderRadius,
    btnShadow: getComputedStyle(document.querySelector('#play')).boxShadow,
  };
});
check(
  inkAfter.clip === 'circle(50% at 50% 50%)' &&
    inkAfter.color === 'rgb(255, 255, 255)' &&
    inkAfter.burstGone,
  '墨滴铺满后状态不对（应为内切圆 circle(50%)）',
  { ...inkAfter, ...inkAfterShape }
);
check(
  inkAfterShape.fillRadius === '50%' && inkAfterShape.btnShadow.includes('inset'),
  '墨滴没有裁成圆 / 播放态按钮缺少亮边',
  inkAfterShape
);

await page.evaluate(() => document.querySelector('#audio').pause());
/* clip-path 过渡是渐近曲线，等半径收敛到 0.5% 以内即可（最多 3 秒） */
await page.waitForFunction(() => {
  const m = /circle\(([\d.]+)%/.exec(getComputedStyle(document.querySelector('#play .ink-fill')).clipPath);
  return m && parseFloat(m[1]) < 0.5;
}, { polling: 'raf', timeout: 3000 }).catch(() => {});
const inkOff = await page.evaluate(() => ({
  clip: getComputedStyle(document.querySelector('#play .ink-fill')).clipPath,
  color: getComputedStyle(document.querySelector('#play')).color,
}));
const inkOffRadius = /circle\(([\d.]+)%/.exec(inkOff.clip);
check(inkOffRadius && parseFloat(inkOffRadius[1]) < 0.5 && inkOff.color === 'rgb(0, 0, 0)', '暂停后墨滴没有退回', inkOff);

/* ---- 6. 潮汐进度：打开播放页，拖到 30%，水面应只淹到 30% 附近 ---- */
await page.evaluate(() => document.querySelector('#audio').play());
await page.click('#dLyric');
await page.waitForFunction(() => document.querySelector('#stage').classList.contains('is-open') && document.querySelectorAll('.ly').length > 3, { timeout: 60000 });
await sleep(1200);
const tide = await page.evaluate(async () => {
  const input = document.querySelector('#sSeek');
  const cv = document.querySelector('.seek-wrap > canvas.um-tide');
  const ctx = cv.getContext('2d');
  const alpha = (fx) => ctx.getImageData(Math.min(cv.width - 1, Math.round(cv.width * fx)), Math.round(cv.height / 2), 1, 1).data[3];
  /* headless 下 rAF 帧率低，等水面真正前进最多 5 秒 */
  const t0 = performance.now();
  while (alpha(0.01) === 0 && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 100));
  const playingAlpha = alpha(0.01);
  input.value = '300';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const t1 = performance.now();
  while (alpha(0.15) === 0 && performance.now() - t1 < 5000) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 400));
  const out = {
    playingAlpha,
    at15: alpha(0.15),
    at45: alpha(0.45),
    at80: alpha(0.8),
    box: { w: cv.getBoundingClientRect().width, h: cv.getBoundingClientRect().height },
    bg: getComputedStyle(cv).backgroundColor,
    track: getComputedStyle(input, '::-webkit-slider-runnable-track').backgroundColor,
    inputZ: getComputedStyle(input).zIndex,
    now: document.querySelector('#sNow').textContent,
  };
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return out;
});
check(tide.playingAlpha > 0, '播放一段时间后水位没有前进', tide);
check(tide.at15 > 0 && tide.at45 === 0 && tide.at80 === 0, '拖到 30% 后水面范围不对', tide);
check(tide.box.h === 10 && tide.bg === 'rgba(255, 255, 255, 0.16)', '水槽外观不对', tide);
check(tide.track === 'rgba(0, 0, 0, 0)' && tide.inputZ === '1', '原生轨道没有让位给水面', tide);

/* 拖动途中截一张水面的图（速度最大的时候） */
const seekRect = await page.evaluate(() => {
  const r = document.querySelector('.seek-wrap').getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
});
await page.evaluate(() => {
  const input = document.querySelector('#sSeek');
  input.value = '640';
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(170);
await page.screenshot({ path: 'shot-ui-tide.png', clip: { x: seekRect.x - 20, y: seekRect.y - 46, width: seekRect.width + 40, height: 100 } });
await sleep(900);
await page.screenshot({ path: 'shot-ui-stage.png' });
await page.evaluate(() => {
  const input = document.querySelector('#sSeek');
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

/* 歌词加载位的节拍 loader 结构（此时已加载完，应只剩文字） */
const lyricBeat = await page.evaluate(() => {
  const node = document.querySelector('#lyricsEmpty');
  return { busy: node.classList.contains('is-busy'), hidden: node.hidden, hasBeat: !!node.querySelector('.um-beat'), hasText: !!node.querySelector('.um-text') };
});
check(!lyricBeat.busy && lyricBeat.hasBeat && lyricBeat.hasText, '歌词提示位结构不对', lyricBeat);

/* ---- 7. 下载进度环 ---- */
await page.click('#sClose');
await sleep(600);
/* CSS 观感直接在真实按钮上临时加 class 验证：ID 特异性规则（#dDownload.is-dl-loading）才生效
   headless 下没有动画帧时 opacity 过渡会停滞，用 raf 轮询驱动过渡走完 */
await page.evaluate(() => {
  const btn = document.querySelector('#dDownload');
  window.UMX.ring.mount(btn);
  btn.classList.add('is-dl-loading');
});
await page
  .waitForFunction(() => getComputedStyle(document.querySelector('#dDownload .dl-ring')).opacity === '1', { polling: 'raf', timeout: 3000 })
  .catch(() => {});
const ringCss = await page.evaluate(() => {
  const btn = document.querySelector('#dDownload');
  return {
    opacity: getComputedStyle(btn.querySelector('.dl-ring')).opacity,
    width: getComputedStyle(btn).width,
    color: getComputedStyle(btn).color,
    ringSize: btn.querySelector('.dl-ring').getBoundingClientRect().width,
  };
});
await page.evaluate(() => document.querySelector('#dDownload').classList.remove('is-dl-loading'));
await page.click('#dDownload');
await sleep(300);
/* 下载可能很快直接进 done：挂钩只证明确实进入了 loading 状态 */
await page.evaluate(() => {
  window.__umRingEntered = 0;
  const orig = window.UMX.ring.state.bind(window.UMX.ring);
  window.UMX.ring.state = (mode, frac) => {
    if (mode === 'loading') window.__umRingEntered += 1;
    return orig(mode, frac);
  };
});
const ringLoading = await page.evaluate(async () => {
  const btn = document.querySelector('#dDownload');
  const go = document.querySelector('.go');
  if (!go) return { noGoButton: true };
  go.click();
  const t0 = performance.now();
  while (!btn.classList.contains('is-dl-loading') && !btn.classList.contains('is-dl-done') && performance.now() - t0 < 20000) {
    await new Promise((r) => setTimeout(r, 16));
  }
  await new Promise((r) => setTimeout(r, 300));
  return {
    loading: btn.classList.contains('is-dl-loading'),
    done: btn.classList.contains('is-dl-done'),
    indet: btn.classList.contains('is-dl-indet'),
    entered: window.__umRingEntered,
  };
});
await page.waitForFunction(() => document.querySelector('#dDownload').classList.contains('is-dl-done'), { timeout: 150000 }).catch(() => {});
/* 对勾过渡 0.25s + 0.15s，轮询等它落定 */
await page.waitForFunction(() => getComputedStyle(document.querySelector('#dDownload .dl-check')).opacity === '1', { polling: 'raf', timeout: 3000 }).catch(() => {});
const ringDone = await page.evaluate(() => {
  const btn = document.querySelector('#dDownload');
  const check = btn.querySelector('.dl-check path');
  return {
    done: btn.classList.contains('is-dl-done'),
    checkOpacity: getComputedStyle(btn.querySelector('.dl-check')).opacity,
    checkOffset: check.style.strokeDashoffset,
    bg: getComputedStyle(btn).backgroundColor,
  };
});
await page.screenshot({ path: 'shot-ui-done.png', clip: { x: 880, y: 820, width: 540, height: 130 } });
await sleep(4200);
const ringIdle = await page.evaluate(() => {
  const btn = document.querySelector('#dDownload');
  return { done: btn.classList.contains('is-dl-done'), loading: btn.classList.contains('is-dl-loading'), width: getComputedStyle(btn).width, color: getComputedStyle(btn).color };
});
check(!ringLoading.noGoButton, '下载面板里没有找到开始按钮', ringLoading);
check(ringLoading.entered >= 1, '下载没有进入 loading 状态（ring.state 未被调用）', ringLoading);
check(
  ringCss.opacity === '1' && ringCss.width === '46px' && ringCss.color === 'rgba(0, 0, 0, 0)' && ringCss.ringSize === 20,
  '下载中进度环的 CSS 观感不对',
  ringCss
);
check(ringDone.done && ringDone.checkOpacity === '1' && ringDone.bg === 'rgb(255, 255, 255)', '下载完成后对勾没有落下', ringDone);
check(!ringIdle.done && !ringIdle.loading && ringIdle.width !== '46px', '进度条收起后下载键没有复原', ringIdle);

/* ---- 8. 移动端：音源四列 ---- */
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await sleep(500);
const mobile = await page.evaluate(() => ({
  cols: getComputedStyle(document.querySelector('#sources')).gridTemplateColumns.split(' ').length,
  overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
}));
await page.screenshot({ path: 'shot-ui-mobile.png', fullPage: false });
check(mobile.cols === 4 && !mobile.overflow, '移动端音源栏不是四列或出现横向溢出', mobile);
await page.setViewport({ width: 1440, height: 960, isMobile: false, hasTouch: false });

/* ---- 9. 减弱动效 ---- */
const calm = await browser.newPage();
calm.on('pageerror', (e) => errors.push('reduced: ' + e.message));
await calm.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await calm.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await calm.waitForSelector('.row', { timeout: 30000 });
await calm.click('.row');
await calm.waitForFunction(() => document.body.classList.contains('is-playing'), { polling: 'raf', timeout: 30000 });
const reduced = await calm.evaluate(() => {
  const btn = document.querySelector('#play');
  return {
    splashAnims: [...btn.querySelectorAll('.ink-splash i')].reduce((n, i) => n + i.getAnimations().length, 0),
    burst: !!document.querySelector('.um-burst'),
    inkTransition: getComputedStyle(btn.querySelector('.ink-fill')).transitionDuration,
    beatAnim: getComputedStyle(document.querySelector('#state .um-beat-wall')).animationName,
    rowAnim: getComputedStyle(document.querySelector('.row')).animationName,
    splashWhite: getComputedStyle(btn.querySelector('.ink-splash i')).backgroundColor,
  };
});
check(reduced.splashAnims === 0 && !reduced.burst && reduced.inkTransition === '0s' && reduced.beatAnim === 'none' && reduced.rowAnim === 'none', '减弱动效下仍有动画', reduced);

/* ---- 10. 桌面首页截图 ---- */
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await sleep(1500);
await page.screenshot({ path: 'shot-ui-home.png' });

check(errors.length === 0, '页面报错', errors);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  → ' + JSON.stringify(r.detail)}`);
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
await browser.close();
process.exit(failed ? 1 : 0);

/* ================================================================
 * UI Moments 动效移植 · github.com/guanmo-ai/ui-moments (MIT)
 * 参数均取自原仓库 gallery/originals 的实现：
 *   潮汐进度(原 Tide Progress)、叶片翻页(原 Leaf Tabs)、
 *   墨滴开关(原 Ink Switch)、纸飞机(原 Paper Plane)、
 *   下载进度环(原 Download Ring)、播放爆发(原 Like Burst)、
 *   抖动(原 Code Shake)、节拍弹跳(原 Beat Bounce)
 * 暴露 window.UMX = { tide, leaf, plane, ring, burst, shake, ink }
 * ================================================================ */
(() => {
  'use strict';

  const reduced = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------
   * 潮汐进度 · 原 index.html Tide Progress (JS:922-1023)
   * 弹簧: acc = 46*(target-level) - 10.5*velocity
   * 水面: slosh/phase/tilt 双层填充。站内改为水平填充：
   * level = 宽度分数，波动边界沿 y 方向正弦。
   * ---------------------------------------------------------- */
  const tide = (() => {
    const instances = new Map();

    function mount(host) {
      if (!host || instances.has(host)) return instances.get(host) || null;
      if (host.querySelector('.um-tide')) return null;
      const cv = document.createElement('canvas');
      cv.className = 'um-tide';
      cv.setAttribute('aria-hidden', 'true');
      host.insertBefore(cv, host.firstChild);
      const st = {
        host, cv, ctx: cv.getContext('2d'), ratio: 1, w: 0, h: 10,
        level: 0, target: 0, velocity: 0, slosh: 0, phase: 0, tilt: 0, tiltPx: 0,
        playing: false, dragging: false, raf: 0, last: 0,
      };
      const size = () => {
        const r = host.getBoundingClientRect();
        st.ratio = Math.min(2, window.devicePixelRatio || 1);
        st.w = Math.max(1, Math.round(r.width));
        cv.width = Math.round(st.w * st.ratio);
        cv.height = Math.round(st.h * st.ratio);
        paint(st);
      };
      size();
      if (window.ResizeObserver) new ResizeObserver(size).observe(host);
      instances.set(host, st);
      return st;
    }

    function layer(st, base, amp, offset) {
      const { ctx, h } = st;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let y = 0; y <= h; y += 1) {
        const t = y / h;
        ctx.lineTo(
          base + (t - 0.5) * st.tiltPx + Math.sin(t * Math.PI + st.phase + offset) * amp,
          y
        );
      }
      ctx.lineTo(0, h);
      ctx.closePath();
    }

    function paint(st) {
      const { ctx, w, h, ratio } = st;
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const base = w * st.level;
      if (base < 0.5) return;
      /* 原型容器高 64px、进度条只有 10px：波幅与倾角换算成像素后再用 */
      const amp = st.level <= 0.002 || st.level >= 0.998 ? 0 : Math.min(h * 0.42, st.slosh * 46);
      st.tiltPx = st.tilt * 28;
      layer(st, base, amp * 0.8, 1.6);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fill();
      layer(st, base, amp, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
    }

    function step(st, now) {
      /* 子步进消化真实时间差：帧率再低，模拟步长都固定 ≤ dtMax，
         否则低帧率环境下潮汐会明显追不上播放进度 */
      const realDt = Math.min(0.2, ((now - st.last) || 16) / 1000);
      st.last = now;
      const dtMax = 0.034;
      for (let remaining = realDt; remaining > 0; remaining -= dtMax) {
        const dt = Math.min(dtMax, remaining);
        const acc = 46 * (st.target - st.level) - 10.5 * st.velocity;
        st.velocity += acc * dt;
        st.level = Math.max(0, Math.min(1, st.level + st.velocity * dt));
        /* 播放中保留一层细浪（原型的静止波幅 .016），暂停且没拖动时让水面平静下来 */
        const rest = st.playing ? 0.016 : 0;
        st.slosh +=
          (rest + Math.min(0.09, Math.abs(st.velocity) * 0.22) - st.slosh) * Math.min(1, dt * 3.2);
        st.phase += dt * (2.2 + Math.abs(st.velocity) * 6);
        st.tilt = Math.max(-0.25, Math.min(0.25, st.velocity * 0.5));
        paint(st);
        const settled =
          !st.playing &&
          !st.dragging &&
          Math.abs(st.target - st.level) < 0.0009 &&
          Math.abs(st.velocity) < 0.004 &&
          st.slosh < 0.002;
        if (settled) {
          st.level = st.target;
          st.velocity = 0;
          st.raf = 0;
          st.last = 0;
          paint(st);
          return;
        }
      }
      st.raf = requestAnimationFrame((t) => step(st, t));
    }

    function wake(st) {
      if (reduced()) {
        st.level = st.target;
        paint(st);
        return;
      }
      if (!st.raf) {
        st.last = 0;
        st.raf = requestAnimationFrame((t) => step(st, t));
      }
    }

    function set(host, frac, opts) {
      const st = instances.get(host) || mount(host);
      if (!st) return;
      if (opts) {
        if ('playing' in opts) st.playing = !!opts.playing;
        if ('dragging' in opts) st.dragging = !!opts.dragging;
      }
      st.target = Math.max(0, Math.min(1, frac || 0));
      wake(st);
    }

    function playingAll(on) {
      for (const st of instances.values()) {
        st.playing = !!on;
        wake(st);
      }
    }

    document.addEventListener('visibilitychange', () => {
      for (const st of instances.values()) {
        if (document.hidden) {
          if (st.raf) cancelAnimationFrame(st.raf);
          st.raf = 0;
          st.level = st.target;
          paint(st);
        } else {
          wake(st);
        }
      }
    });

    return { mount, set, playing: playingAll };
  })();

  /* ------------------------------------------------------------
   * 叶片翻页 · 原 index.html Leaf Tabs (JS:853-920)
   * turn = 向右切 -180deg，向左切 +180deg；
   * 460ms cubic-bezier(.45,.05,.25,1)，中途 translateZ+scaleY。
   * 站内 .seg 由弹簧位移，翻转叠加其上（动画内含位置插值）。
   * ---------------------------------------------------------- */
  const leaf = (() => {
    function flip(seg, dir, from, to) {
      if (!seg || !seg.animate || reduced() || dir === 0) return;
      const turn = dir > 0 ? -180 : 180;
      const mid = (from + to) / 2;
      seg.animate(
        [
          {
            transform: `translateX(${from}px) rotateY(0deg)`,
            filter: 'brightness(1)',
          },
          {
            transform: `translateX(${mid}px) translateZ(14px) rotateY(${turn / 2}deg) scaleY(1.08)`,
            filter: 'brightness(0.82)',
            offset: 0.5,
          },
          {
            transform: `translateX(${to}px) rotateY(${turn}deg)`,
            filter: 'brightness(1)',
          },
        ],
        { duration: 460, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)' }
      );
    }
    return { flip };
  })();

  /* ------------------------------------------------------------
   * 纸飞机 · 原 actions.html Paper Plane (JS:392-419)
   * 飞出 560ms cubic-bezier(.5,0,.75,0) fill forwards；
   * 1600ms 后回程 480ms cubic-bezier(.2,.8,.3,1.15)。
   * ---------------------------------------------------------- */
  const plane = (() => {
    let icon = null;
    let away = false;
    let flyAt = 0;
    let timer = 0;

    const find = () =>
      document.querySelector('.search > .search-icon') || document.querySelector('.search-icon');

    function back() {
      if (!away) return;
      away = false;
      clearTimeout(timer);
      const wait = Math.max(0, 620 - (Date.now() - flyAt));
      setTimeout(() => {
        icon = icon || find();
        if (!icon || !icon.animate) return;
        /* 清掉上一次 fill:forwards 的残留，避免元素上永远挂着一条结束的动画 */
        icon.getAnimations().forEach((a) => a.cancel());
        const anim = icon.animate(
          [
            { transform: 'translate(-60px, 18px) rotate(10deg) scale(.6)', opacity: 0 },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 480, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.15)', fill: 'forwards' }
        );
        /* 回程结束后撤销 fill，让元素回到 CSS 状态，不留空挂的动画 */
        anim.onfinish = () => anim.cancel();
      }, wait);
    }

    function fly() {
      icon = find();
      if (!icon || !icon.animate || reduced() || away) return;
      away = true;
      flyAt = Date.now();
      icon.getAnimations().forEach((a) => a.cancel());
      icon.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: 'translate(-4px, 3px) rotate(8deg)', offset: 0.2 },
          { transform: 'translate(70px, -46px) rotate(-14deg) scale(.5)', opacity: 0 },
        ],
        { duration: 560, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' }
      );
      clearTimeout(timer);
      timer = setTimeout(back, 1600);
    }

    return { fly, back };
  })();

  /* ------------------------------------------------------------
   * 下载进度环 · 原 actions.html Download Ring (JS:421-458)
   * r=8 → CIRC=50.27；loading/done 切换、check 描边落笔。
   * ---------------------------------------------------------- */
  const ring = (() => {
    const CIRC = 50.27;

    function mount(btn) {
      if (!btn || btn.querySelector('.dl-ring')) return;
      btn.insertAdjacentHTML(
        'beforeend',
        '<svg class="dl-ring" viewBox="0 0 20 20" aria-hidden="true">' +
          '<circle class="track" cx="10" cy="10" r="8"></circle>' +
          '<circle class="bar" cx="10" cy="10" r="8" stroke-dasharray="50.27" stroke-dashoffset="50.27"></circle>' +
          '</svg>' +
          '<svg class="dl-check" viewBox="0 0 20 20" aria-hidden="true">' +
          '<path d="M5 10.5l3.2 3.2L15 7" pathLength="18" stroke-dasharray="18" stroke-dashoffset="18"></path>' +
          '</svg>'
      );
    }

    function state(mode, frac) {
      for (const btn of document.querySelectorAll('#dDownload, #sDownload')) {
        if (!btn) continue;
        mount(btn);
        const bar = btn.querySelector('.dl-ring .bar');
        btn.classList.toggle('is-dl-loading', mode === 'loading');
        btn.classList.toggle('is-dl-done', mode === 'done');
        btn.classList.toggle('is-dl-indet', mode === 'loading' && frac == null);
        if (bar) {
          const f = Math.max(0, Math.min(1, frac || 0));
          bar.style.strokeDashoffset = String(mode === 'loading' ? CIRC * (1 - f) : CIRC);
        }
        /* 内联样式不能留在 18：它会压过 CSS 的 .is-dl-done stroke-dashoffset:0，
           第二次下载的对勾就画不出来了 */
        const check = btn.querySelector('.dl-check path');
        if (check) check.style.strokeDashoffset = '';
      }
    }

    return { state, mount };
  })();

  /* ------------------------------------------------------------
   * 播放爆发 · 原 actions.html Like Burst (JS:347-390)
   * ring scale .4→1.55 520ms；8 火花 distance 偶34/奇42。
   * 站内按钮 overflow hidden，改为 body 下 fixed 覆盖层。
   * ---------------------------------------------------------- */
  function burst(btn) {
    if (!btn || !btn.animate || reduced()) return;
    const r = btn.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;

    const host = document.createElement('span');
    host.className = 'um-burst';
    host.style.left = cx + 'px';
    host.style.top = cy + 'px';
    host.innerHTML =
      '<span class="um-burst-ring"></span>' + '<i></i>'.repeat(8);
    document.body.appendChild(host);

    const ringEl = host.querySelector('.um-burst-ring');
    ringEl.animate(
      [
        { transform: 'scale(.4)', opacity: 0.9 },
        { transform: 'scale(1.55)', opacity: 0 },
      ],
      { duration: 520, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
    );
    host.querySelectorAll('i').forEach((s, i) => {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const d = i % 2 === 0 ? 34 : 42;
      s.animate(
        [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          {
            transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(.2)`,
            opacity: 0,
          },
        ],
        { duration: 560, delay: 60, easing: 'cubic-bezier(0.15, 0.75, 0.3, 1)' }
      );
    });

    btn.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(0.7)' },
        { transform: 'scale(1.28)' },
        { transform: 'scale(0.95)' },
        { transform: 'scale(1)' },
      ],
      { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );

    setTimeout(() => host.remove(), 700);
  }

  /* ------------------------------------------------------------
   * 抖动 · 原 actions.html Code Shake (JS:484-486)
   * [{0},{-9px},{8px},{-6px},{4px},{0}] 420ms ease-out
   * ---------------------------------------------------------- */
  function shake(el) {
    if (!el || !el.animate || reduced()) return;
    el.animate(
      [
        { transform: 'translate(0, 0)' },
        { transform: 'translate(-9px, 0)' },
        { transform: 'translate(8px, 0)' },
        { transform: 'translate(-6px, 0)' },
        { transform: 'translate(4px, 0)' },
        { transform: 'translate(0, 0)' },
      ],
      { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  }

  /* ------------------------------------------------------------
   * 墨滴开关 · 原 index.html Ink Switch (JS:508-547)
   * knob 果冻 scale [{1 1},{1.3 .84},{.94 1.06},{1 1}] 520ms；
   * 墨水 clip-path circle 由 CSS transition 完成；
   * 溅点 angle=-60+i*60，距离 22+i*4 / y=14。
   * 站内 .ic-play 白底黑图标 → 播放时黑墨铺满、图标反白。
   * ---------------------------------------------------------- */
  function ink(on) {
    if (reduced()) return;
    for (const btn of document.querySelectorAll('.ic-play')) {
      /* 同一个状态不重复播放（play 事件与手动调用可能前后脚到） */
      if (btn._umInk === on) continue;
      btn._umInk = on;
      /* ▶ / ⏸ 两个图标由 body.is-playing 切换显示，只弹当前露出的那个 */
      for (const icon of btn.querySelectorAll('svg')) {
        if (!icon.animate || getComputedStyle(icon).display === 'none') continue;
        icon.animate(
          [
            { transform: 'scale(1, 1)' },
            { transform: 'scale(1.3, 0.84)', offset: 0.32 },
            { transform: 'scale(0.94, 1.06)', offset: 0.68 },
            { transform: 'scale(1, 1)' },
          ],
          { duration: 520, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' }
        );
      }
      if (!on) continue;
      const splash = btn.querySelector('.ink-splash');
      if (!splash) continue;
      splash.querySelectorAll('i').forEach((drop, index) => {
        const a = ((-60 + index * 60) * Math.PI) / 180;
        const x = Math.cos(a) * (22 + index * 4);
        const y = Math.sin(a) * 14;
        drop.animate(
          [
            { opacity: 1, transform: 'translate(0, 0) scale(1)' },
            {
              opacity: 1,
              transform: `translate(${x}px, ${y}px) scale(.9)`,
              offset: 0.55,
            },
            {
              opacity: 0,
              transform: `translate(${x * 1.25}px, ${y * 1.25}px) scale(0)`,
            },
          ],
          { duration: 460, delay: 40 + index * 30, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }
        );
      });
    }
  }

  /* ------------------------------------------------------------
   * 节拍弹跳 loader · 原 gallery/loaders motifs.mjs:75-115
   * 墙壁 opacity .35 → hit .9 scaleY 1.15；小球往返 255%。
   * ---------------------------------------------------------- */
  function beat(host) {
    if (!host || host.querySelector('.um-beat')) return;
    host.insertAdjacentHTML(
      'beforeend',
      '<span class="um-beat" aria-hidden="true">' +
        '<i class="um-beat-wall um-beat-l"></i>' +
        '<i class="um-beat-wall um-beat-r"></i>' +
        '<i class="um-beat-dot"></i>' +
        '</span>'
    );
  }

  /* ---------------------------- 启动 ---------------------------- */
  function boot() {
    tide.mount(document.querySelector('.seek-wrap'));
    for (const btn of document.querySelectorAll('.ic-play')) {
      if (btn && !btn.querySelector('.ink-fill')) {
        btn.insertAdjacentHTML(
          'afterbegin',
          '<span class="ink-fill" aria-hidden="true"></span>' +
            '<span class="ink-splash" aria-hidden="true"><i></i><i></i><i></i></span>'
        );
      }
    }
    beat(document.querySelector('#state'));
    beat(document.querySelector('#lyricsEmpty'));
    for (const btn of document.querySelectorAll('#dDownload, #sDownload')) {
      ring.mount(btn);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.UMX = { tide, leaf, plane, ring, burst, shake, ink, beat };
})();

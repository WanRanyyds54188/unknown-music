/* ==================================================================
   motion.js — 动效层
   采样阻尼弹簧 / 橡皮筋 / 涟漪 / 里程表数字 / 磁吸 / 倾斜 / 呼吸
   / 下载进度 / 长按确认 / 下拉刷新 / 拖拽回弹
   弹簧参数与观默 UI Moments（interaction.mjs）保持一致：
     value = target + e^(-15t) · (d·cos(13t) + (v + 15d)/13 · sin(13t))
   时长 0.48s，速度上限 ±1100 px/s。
   ================================================================== */
(() => {
  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const motionEnabled = () => !reduceQuery.matches;

  /* ---------- 弹簧 ---------- */
  const running = new Map(); // key -> { value, frame }

  /**
   * 把 key 对应的数值用弹簧推到 to，每帧回调 paint。
   * 动画中途再次调用会从当前值继续，不会跳变。
   */
  function spring(key, to, paint, { velocity = 0, duration = 0.48 } = {}) {
    const prev = running.get(key);
    const from = prev ? prev.value : to;
    if (prev && prev.frame) cancelAnimationFrame(prev.frame);

    const rec = { value: from, frame: 0 };
    running.set(key, rec);

    if (!motionEnabled() || Math.abs(to - from) < 0.0005) {
      rec.value = to;
      paint(to);
      return;
    }

    const start = performance.now();
    const omega = 13;
    const decay = 15;
    const dist = from - to;
    const v0 = clamp(velocity, -1100, 1100);

    const tick = (now) => {
      const t = Math.max(0, now - start) / 1000;
      if (!motionEnabled() || t >= duration) {
        rec.value = to;
        rec.frame = 0;
        paint(to);
        return;
      }
      const d = Math.exp(-decay * t);
      const cos = Math.cos(omega * t);
      const sin = Math.sin(omega * t);
      rec.value = to + d * (dist * cos + ((v0 + decay * dist) / omega) * sin);
      paint(rec.value);
      rec.frame = requestAnimationFrame(tick);
    };
    rec.frame = requestAnimationFrame(tick);
  }

  /** 只取当前值，不启动动画 */
  function springSet(key, value, paint) {
    const prev = running.get(key);
    if (prev && prev.frame) cancelAnimationFrame(prev.frame);
    running.set(key, { value, frame: 0 });
    paint?.(value);
  }

  /* ---------- 橡皮筋 ---------- */
  function rubberBand(value, min, max, limit = 28) {
    const edge = clamp(value, min, max);
    const excess = (value - edge) * 0.35;
    return edge + excess / (1 + Math.abs(excess) / limit);
  }

  /* ---------- 涟漪 ---------- */
  function ripple(host, event) {
    if (!motionEnabled() || !host) return;
    const rect = host.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.35;
    const x = (event?.clientX ?? rect.left + rect.width / 2) - rect.left;
    const y = (event?.clientY ?? rect.top + rect.height / 2) - rect.top;
    const dot = document.createElement('span');
    dot.className = 'ripple';
    dot.style.width = dot.style.height = size + 'px';
    dot.style.left = x - size / 2 + 'px';
    dot.style.top = y - size / 2 + 'px';
    host.appendChild(dot);
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
    setTimeout(() => dot.remove(), 900);
  }

  /* ---------- 里程表数字 ---------- */
  function odometer(el, text) {
    const next = String(text ?? '');
    if (el.dataset.od === next) return;
    const prev = el.dataset.od || '';
    el.dataset.od = next;

    if (!motionEnabled() || prev.length !== next.length) {
      el.textContent = next;
      return;
    }
    if (el.childElementCount !== next.length) {
      el.textContent = '';
      for (const ch of next) {
        const cell = document.createElement('span');
        cell.className = 'od';
        cell.textContent = ch;
        el.appendChild(cell);
      }
      return;
    }
    const cells = el.children;
    for (let i = 0; i < next.length; i++) {
      const cell = cells[i];
      if (cell.textContent === next[i]) continue;
      const old = document.createElement('span');
      old.className = 'od-in is-out';
      old.textContent = cell.textContent;
      const fresh = document.createElement('span');
      fresh.className = 'od-in is-in';
      fresh.textContent = next[i];
      cell.textContent = '';
      cell.append(old, fresh);
      setTimeout(() => {
        cell.textContent = next[i];
      }, 300);
    }
  }

  /* ---------- 磁吸（列表行跟随指针轻移） ---------- */
  function magnet(container, { strength = 5, selector = '.row' } = {}) {
    if (!motionEnabled()) return;
    let raf = 0;
    container.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const row = e.target.closest(selector);
        const nodes = container.querySelectorAll(selector);
        nodes.forEach((n) => {
          if (n !== row) {
            n.style.transform = '';
            return;
          }
          const r = n.getBoundingClientRect();
          const dx = ((e.clientX - (r.left + r.width / 2)) / r.width) * strength * 2;
          const dy = ((e.clientY - (r.top + r.height / 2)) / r.height) * strength * 2;
          n.style.setProperty('--mx', clamp(dx, -strength, strength).toFixed(2) + 'px');
          n.style.setProperty('--my', clamp(dy, -strength * 0.5, strength * 0.5).toFixed(2) + 'px');
          n.style.transform = 'translate3d(var(--mx,0), var(--my,0), 0)';
        });
      });
    });
    container.addEventListener('pointerleave', () => {
      container.querySelectorAll(selector).forEach((n) => {
        n.style.transform = '';
      });
    });
  }

  /* ---------- 3D 倾斜 ---------- */
  function tilt(el, { max = 5 } = {}) {
    if (!el || !motionEnabled()) return;
    let raf = 0;
    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.transform = `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg) scale(1.015)`;
      });
    };
    const reset = () => {
      cancelAnimationFrame(raf);
      el.style.transform = '';
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', reset);
    el.addEventListener('pointercancel', reset);
  }

  /* ---------- 长按确认 ---------- */
  function holdToConfirm(el, { duration = 720, onConfirm, onCancel } = {}) {
    let raf = 0;
    let start = 0;
    let holding = false;

    const stop = (confirmed) => {
      if (!holding) return;
      holding = false;
      cancelAnimationFrame(raf);
      el.classList.remove('is-holding');
      el.style.removeProperty('--hold');
      if (confirmed) onConfirm?.();
      else onCancel?.();
    };

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (el.classList.contains('is-busy')) return;
      holding = true;
      start = performance.now();
      el.classList.add('is-holding');
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {}
      const tick = () => {
        if (!holding) return;
        const p = Math.min(1, (performance.now() - start) / duration);
        el.style.setProperty('--hold', p.toFixed(3));
        if (p >= 1) return stop(true);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      el.addEventListener(type, () => stop(false));
    }
  }

  /* ---------- 下拉刷新 ---------- */
  function pullToRefresh(scroller, indicator, { threshold = 64, onRefresh } = {}) {
    let y0 = 0;
    let dy = 0;
    let active = false;
    let busy = false;

    const set = (v) => {
      const h = clamp(v, 0, 120);
      indicator.style.height = h + 'px';
      indicator.style.opacity = String(clamp(h / threshold, 0, 1));
      indicator.style.transform = `rotate(${h * 3}deg)`;
    };

    scroller.addEventListener(
      'pointerdown',
      (e) => {
        if (busy || scroller.scrollTop > 0 || e.pointerType === 'mouse') return;
        y0 = e.clientY;
        dy = 0;
        active = true;
      },
      { passive: true },
    );

    window.addEventListener(
      'pointermove',
      (e) => {
        if (!active) return;
        dy = e.clientY - y0;
        if (dy <= 0) {
          set(0);
          return;
        }
        if (scroller.scrollTop > 0) return;
        const h = rubberBand(dy, 0, 400, 90);
        set(h);
      },
      { passive: true },
    );

    const finish = async () => {
      if (!active) return;
      active = false;
      const h = parseFloat(indicator.style.height || '0');
      if (h < threshold) {
        set(0);
        return;
      }
      busy = true;
      indicator.classList.add('is-busy');
      await onRefresh?.();
      busy = false;
      indicator.classList.remove('is-busy');
      set(0);
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  /* ---------- 拖拽（带速度采样，能区分横竖意图） ---------- */
  function pointerDrag(handle, { onStart, onMove, onEnd } = {}) {
    let origin;
    let samples = [];
    let started = false;

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      origin = e;
      samples = [{ x: e.clientX, y: e.clientY, time: e.timeStamp }];
      started = false;
      try {
        handle.setPointerCapture?.(e.pointerId);
      } catch {}
    });

    handle.addEventListener('pointermove', (e) => {
      if (!origin || e.pointerId !== origin.pointerId) return;
      if (!started) {
        const dx = Math.abs(e.clientX - origin.clientX);
        const dyy = Math.abs(e.clientY - origin.clientY);
        if (dx < 4 && dyy < 4) return;
        started = true;
        onStart?.(origin);
      }
      samples.push({ x: e.clientX, y: e.clientY, time: e.timeStamp });
      while (samples.length > 2 && e.timeStamp - samples[1].time >= 100) samples.shift();
      onMove?.(e);
    });

    const finish = (e, released) => {
      if (!origin) return;
      const o = origin;
      origin = undefined;
      if (!started) return;
      const last = samples.at(-1);
      const first = samples[0];
      const seconds = Math.max(0.008, (last.time - first.time) / 1000);
      const age = released ? e.timeStamp - last.time : Infinity;
      const weight = Math.max(0, 1 - age / 100);
      onEnd?.(e, {
        released,
        vx: ((last.x - first.x) * weight) / seconds,
        vy: ((last.y - first.y) * weight) / seconds,
        dx: last.x - first.x,
        dy: last.y - first.y,
      });
      if (handle.hasPointerCapture?.(o.pointerId)) handle.releasePointerCapture(o.pointerId);
    };
    handle.addEventListener('pointerup', (e) => finish(e, true));
    handle.addEventListener('pointercancel', (e) => finish(e, false));
    handle.addEventListener('lostpointercapture', (e) => {
      if (origin && e.target === handle) finish(e, false);
    });
  }

  function vibrate() {
    if (!motionEnabled()) return;
    navigator.vibrate?.(10);
  }

  /*
   * typewriter —— 打字机：
   * 打满整词 → 停一会 → 随机删掉 k 个字符 → 停一下 → 逐字补回同一个词；
   * 每轮有 ~45% 概率整词删光换下一个词（多词时）。
   */
  function typewriter(target, options = {}) {
    const list = (options.words && options.words.length ? options.words : ['unknown']).filter(Boolean);
    const typeMs = options.typeMs ?? 92;
    const delMs = options.delMs ?? 46;
    const holdMs = options.holdMs ?? 2400;
    const gapMs = options.gapMs ?? 470;
    if (!target) return () => {};

    const wait = (ms) =>
      new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      });
    const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

    if (!motionEnabled()) {
      target.textContent = list[0];
      return () => {};
    }

    let stopped = false;
    let timer = 0;

    (async () => {
      let wi = 0;
      let text = '';
      while (!stopped) {
        const word = list[wi % list.length];

        /* 打满 */
        while (!stopped && text.length < word.length) {
          text = word.slice(0, text.length + 1);
          target.textContent = text;
          await wait(rand(Math.round(typeMs * 0.55), Math.round(typeMs * 1.4)));
        }
        if (stopped) break;
        await wait(holdMs);
        if (stopped) break;

        /* 整词换词 */
        if (list.length > 1 && Math.random() < 0.45) {
          while (!stopped && text.length) {
            text = text.slice(0, -1);
            target.textContent = text;
            await wait(delMs);
          }
          wi += 1;
          continue;
        }

        /* 随机删 k 个，再补回来 */
        if (text.length < 3) continue;
        const k = rand(2, text.length - 1);
        const keep = text.slice(0, text.length - k);
        for (let i = 0; i < k && !stopped; i += 1) {
          text = text.slice(0, -1);
          target.textContent = text;
          await wait(delMs);
        }
        if (stopped) break;
        await wait(gapMs);
        for (let i = 1; i <= k && !stopped; i += 1) {
          text = word.slice(0, keep.length + i);
          target.textContent = text;
          await wait(rand(Math.round(typeMs * 0.7), Math.round(typeMs * 1.5)));
        }
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  window.UM = {
    spring,
    springSet,
    rubberBand,
    ripple,
    odometer,
    magnet,
    tilt,
    holdToConfirm,
    pullToRefresh,
    pointerDrag,
    typewriter,
    vibrate,
    motionEnabled,
  };
})();

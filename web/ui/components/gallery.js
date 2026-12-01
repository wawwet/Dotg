// Gallery：共享灯箱（图片 / 视频）。外观与交互逐条对齐 cardboard.ai 画廊实测（G1-G17，token 在 design/tokens/gallery.css）。
//   const [view, setView] = useState(null); // { items, index }
//   view && html`<${Gallery} items=${view.items} index=${view.index} onClose=${() => setView(null)} />`
// item：{ type: "image" | "video", src, poster?, thumb?, caption, width?, height? }（type/poster/thumb 等为派生规则，经 Ibrahim 批准）。
import { h } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import htm from "htm";

const html = htm.bind(h);
const cx = (...a) => a.filter(Boolean).join(" ");

const RATES = [1, 1.25, 1.5, 2, 0.5]; // G8：点速度钮按这个顺序循环
const SEEK = 5; // G15：← → 快退 / 快进约 5 秒
const SWITCH_SWAP = 330; // G13：淡出 300ms，约 330ms 时换掉内容
const CENTER_MS = 350, CENTER_TAU = 65; // G13：当前缩略图回中，约 350ms 的指数减速（实测时间常数约 65ms）
const DRAG_GAIN = 1.175; // G16：拖 200px 条带移动 235px
const GLOW_W = 32, GLOW_H = 18; // G6：发光 canvas 的内部尺寸

// 灯箱自带的图标（实心，cardboard 风格；库里没有对应的播放 / 音量 / 全屏图标）
const path = (d, attrs = {}) => h("path", { d, ...attrs });
const SHAPES = {
  play: [path("M8 5.5v13l11-6.5z")],
  pause: [path("M6.5 5h3.6v14H6.5zM13.9 5h3.6v14h-3.6z")],
  volume: [
    path("M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.51c-1.14 0-2.32.664-2.66 1.905A9.76 9.76 0 0 0 1.5 12c0 .898.12 1.768.35 2.595.34 1.24 1.52 1.905 2.66 1.905h1.93l4.5 4.5c.944.945 2.56.276 2.56-1.06V4.06z"),
    path("M18.58 5.11a.75.75 0 0 1 1.06 0c3.81 3.807 3.81 9.98 0 13.787a.75.75 0 1 1-1.06-1.06 8.25 8.25 0 0 0 0-11.667.75.75 0 0 1 0-1.06zM15.93 7.76a.75.75 0 0 1 1.06 0 6 6 0 0 1 0 8.485.75.75 0 1 1-1.06-1.06 4.5 4.5 0 0 0 0-6.365.75.75 0 0 1 0-1.06z"),
  ],
  muted: [
    path("M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.51c-1.14 0-2.32.664-2.66 1.905A9.76 9.76 0 0 0 1.5 12c0 .898.12 1.768.35 2.595.34 1.24 1.52 1.905 2.66 1.905h1.93l4.5 4.5c.944.945 2.56.276 2.56-1.06V4.06z"),
    path("M16.72 9.22l4.5 4.5m0-4.5l-4.5 4.5", { fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" }),
  ],
  expand: [path("M4 4h5.2v2H6.2v3.2H4zM14.8 4H20v5.2h-2V6.2h-3.2zM4 14.8h2.2V18h3.2v2H4zM17.8 14.8H20V20h-5.2v-2h3z")],
  close: [path("M6 6l12 12M18 6L6 18", { fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" })],
  chevLeft: [path("M14.5 5.5L8 12l6.5 6.5", { fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" })],
  chevRight: [path("M9.5 5.5L16 12l-6.5 6.5", { fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" })],
};
const GIcon = ({ name, class: cls }) => html`<svg class=${cx("gallery-ic", cls)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${SHAPES[name]}</svg>`;

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};
// 每个条目的宽高比：优先 width/height，否则按 16:9 占位（加载后再由 naturalWidth/Height 或 videoWidth/Height 修正）
const ratioOf = (item) => (item.width > 0 && item.height > 0 ? item.width / item.height : 16 / 9);

/** 灯箱本体。打开时 body 锁定滚动（G2），焦点落在容器上（G15）；关闭先播退场动画再 onClose（G13）。 */
export function Gallery({ items, index = 0, onClose }) {
  const [cur, setCur] = useState(index);
  const [closing, setClosing] = useState(false);
  const [fading, setFading] = useState(false); // 切换内容的淡出（G13）
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [hover, setHover] = useState(false); // 指针在容器上（G7）
  const [scrubbing, setScrubbing] = useState(false);
  const [shift, setShift] = useState(0); // 缩略图条相对「当前居中」的偏移（拖动 / 回中动画）
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef(null);
  const videoRef = useRef(null);
  const glowRef = useRef(null);
  const timers = useRef(new Set());
  const later = (fn, t) => {
    const id = setTimeout(() => { timers.current.delete(id); fn(); }, t);
    timers.current.add(id);
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const item = items[cur] || {};
  const isVideo = item.type !== "image";
  const ar = ratioOf(item);

  // G2：打开期间 body 不滚动，关闭后恢复（滚动位置不变）
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // G15：打开后焦点在容器上
  useLayoutEffect(() => { frameRef.current?.focus(); }, []);

  // 关闭：先播 280/200ms 退场再卸载（G13）
  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    later(() => onClose?.(), 300);
  };

  // 切换（G13）：淡出 300ms，约 330ms 换内容并立刻回到不透明（实测无淡入）
  const go = (next) => {
    if (fading || closing || next === cur) return;
    setFading(true);
    later(() => {
      setCur(next);
      setFading(false);
      setTime(0);
      setPaused(false);
      setShift(0); // G16：切换后条带 transform 复位
    }, SWITCH_SWAP);
  };
  const prev = () => go((cur - 1 + items.length) % items.length);
  const next = () => go((cur + 1) % items.length);

  // 播放 / 暂停（G5）；视频播完停在最后一帧（G9，浏览器默认行为）
  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { v.play().catch(() => {}); } else { v.pause(); }
  };

  // G8：速度循环、静音切换、全屏目标是容器
  const cycleRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    if (videoRef.current) videoRef.current.playbackRate = r;
  };
  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else frameRef.current?.requestFullscreen?.();
  };
  const seekTo = (t) => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration, t));
  };

  // G15：Esc 关闭（全屏时 Esc 先退全屏，灯箱不关）；空格 / m / f / ← → 仅视频且焦点不在按钮上。
  // 监听挂在 document 上：Tab 可以把焦点移出对话框（无 focus trap），Esc 照样要关。
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (document.fullscreenElement) return;
        e.stopPropagation();
        requestClose();
        return;
      }
      if (!isVideo || e.target.closest?.("button")) return;
      const v = videoRef.current;
      if (e.key === " ") { e.preventDefault(); toggle(); }
      else if (e.key === "m") toggleMute();
      else if (e.key === "f") toggleFull();
      else if (e.key === "ArrowRight") { e.preventDefault(); seekTo((v?.currentTime || 0) + SEEK); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); seekTo((v?.currentTime || 0) - SEEK); }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  });

  // G6：发光。视频播放中每帧把画面画进 32x18 的 canvas（更新频率未实测，U-d）；图片加载后画一次（派生）。
  useEffect(() => {
    const cv = glowRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    let raf = 0;
    const draw = (src) => { try { ctx.drawImage(src, 0, 0, GLOW_W, GLOW_H); } catch (_) {} };
    if (isVideo) {
      const v = videoRef.current;
      if (!v) return;
      const loop = () => { if (!v.paused && !v.ended) { draw(v); raf = requestAnimationFrame(loop); } };
      const onPlay = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); };
      v.addEventListener("play", onPlay);
      if (!v.paused) onPlay();
      return () => { v.removeEventListener("play", onPlay); cancelAnimationFrame(raf); };
    }
    const img = frameRef.current?.querySelector("img");
    if (!img) return;
    const paint = () => draw(img);
    if (img.complete && img.naturalWidth) paint();
    else img.addEventListener("load", paint, { once: true });
    return () => img.removeEventListener("load", paint);
  }, [cur, isVideo]);

  // 缩略图几何（G11）：高 48，宽随各自宽高比；环形取最短距离，当前对准条带中心
  const gap = 8; // 缩略图间距（派生，cardboard 未实测）
  const widths = items.map((it) => Math.round(48 * ratioOf(it)));
  const centers = items.map((_, i) => {
    const n = items.length;
    let d = (i - cur) % n; // 环形最短距离：+ 在右，- 在左
    if (d > n / 2) d -= n;
    if (d < -n / 2) d += n;
    let p = 0;
    for (let k = 1; k <= Math.abs(d); k++) {
      const a = d > 0 ? (cur + k - 1) % n : (cur - k + 1 + n) % n;
      const b = d > 0 ? (cur + k) % n : (cur - k + n) % n;
      p += Math.sign(d) * ((widths[a] + widths[b]) / 2 + gap);
    }
    return p;
  });

  // G13：回中 / 复位用约 350ms 指数减速；G16：拖动结束不回弹
  const shiftAnim = useRef(0);
  const animateShift = (to) => {
    cancelAnimationFrame(shiftAnim.current);
    const from = shift, t0 = performance.now();
    const step = (t) => {
      const k = 1 - Math.exp(-(t - t0) / CENTER_TAU);
      const v = from + (to - from) * Math.min(1, k);
      setShift(t - t0 >= CENTER_MS ? to : v);
      if (t - t0 < CENTER_MS) shiftAnim.current = requestAnimationFrame(step);
    };
    shiftAnim.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(shiftAnim.current), []);

  // G16：拖动跟手（增益 1.175），松手停住；点击缩略图 = 切换并回中
  const dragState = useRef(null);
  const suppressClick = useRef(false);
  const onStripDown = (e) => {
    if (!e.isPrimary) return;
    e.preventDefault(); // 不触发原生拖放（会吞掉后续的 pointermove）
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) {}
    dragState.current = { x: e.clientX, base: shift, moved: false };
  };
  const onStripMove = (e) => {
    const d = dragState.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) return;
    if (!d.moved) { d.moved = true; setDragging(true); }
    cancelAnimationFrame(shiftAnim.current);
    setShift(d.base + dx * DRAG_GAIN);
  };
  const onStripUp = () => { suppressClick.current = !!dragState.current?.moved; dragState.current = null; setDragging(false); };
  const pick = (i) => {
    if (suppressClick.current) { suppressClick.current = false; return; } // 拖动松手不算点击
    animateShift(0);
    go(i);
  };

  // 进度条（G7）：点击 / 拖动跳转，不改变播放状态
  const seekEvent = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    if (dur > 0) seekTo(ratio * dur);
  };
  const onProgressDown = (e) => {
    if (!isVideo) return;
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) {}
    setScrubbing(true);
    seekEvent(e);
  };

  // 切换后（含首次打开）新视频自动开播、音量 1、不静音（G4）；浏览器可能拦截有声自动播放，拦截时保持暂停与 Play 徽标
  useEffect(() => {
    const v = videoRef.current;
    if (isVideo && v) { v.muted = false; v.volume = 1; v.play().catch(() => {}); }
  }, [cur, isVideo]);

  const barOn = hover && paused; // G7：实测确认「指针在外隐藏 / 暂停且指针在上显示」；播放中悬停未实测（U-e），按隐藏处理
  const progress = dur > 0 ? (time / dur) * 100 : 0;
  const frameStyle = { "--gallery-ar": `${ar}`, "--gallery-ar-inv": `${1 / ar}` };

  return html`<div class=${cx("gallery-lightbox", closing && "leaving")} role="dialog" aria-modal="true" aria-label=${item.caption || ""}>
    <button type="button" class="gallery-backdrop" aria-label="Close" onClick=${requestClose}></button>
    <div class=${cx("gallery-main", fading && "fading")}>
      <div class="gallery-media">
      <div class="gallery-stage">
        <canvas class="gallery-glow" ref=${glowRef} width=${GLOW_W} height=${GLOW_H} aria-hidden="true"></canvas>
        <div class=${cx("gallery-frame", isVideo ? "video" : "image", isVideo && !paused && "playing")} ref=${frameRef} tabindex="0"
          style=${frameStyle} onPointerEnter=${() => setHover(true)} onPointerLeave=${() => setHover(false)}>
          ${isVideo
            ? html`<video key=${cur} ref=${videoRef} src=${item.src} poster=${item.poster} playsInline preload="auto"
                onPlay=${() => setPaused(false)} onPause=${() => setPaused(true)} onEnded=${() => setPaused(true)}
                onTimeUpdate=${(e) => setTime(e.currentTarget.currentTime)}
                onLoadedMetadata=${(e) => { setDur(e.currentTarget.duration); setTime(e.currentTarget.currentTime); }} />`
            : html`<img key=${cur} src=${item.src} alt=${item.caption || ""} />`}
          ${isVideo && html`<button type="button" class="gallery-toggle" aria-label=${paused ? "Play" : "Pause"} onClick=${toggle}></button>`}
          ${isVideo && html`<div class=${cx("gallery-play", paused && "on")}><${GIcon} name="play" /></div>`}
          ${isVideo && html`<div class=${cx("gallery-bar", barOn && "on")}>
            <div class=${cx("gallery-progress", scrubbing && "scrubbing")} role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax=${Math.round(dur)} aria-valuenow=${Math.round(time)} aria-valuetext=${fmt(time)}
              style=${{ "--gallery-progress": `${progress}%` }}
              onPointerDown=${onProgressDown} onPointerMove=${(e) => scrubbing && seekEvent(e)} onPointerUp=${() => setScrubbing(false)} onPointerCancel=${() => setScrubbing(false)}>
              <div class="gallery-progress-track"><div class="gallery-progress-fill"><span class="gallery-knob"></span></div></div>
            </div>
            <div class="gallery-row">
              <button type="button" class="gallery-ctl" aria-label=${paused ? "Play" : "Pause"} onClick=${toggle}><${GIcon} name=${paused ? "play" : "pause"} /></button>
              <span class="gallery-time">${fmt(time)} / ${fmt(dur)}</span>
              <span class="gallery-spacer"></span>
              <button type="button" class="gallery-speed" aria-label="Playback speed" onClick=${cycleRate}>${rate}x</button>
              <button type="button" class="gallery-ctl dim" aria-label=${muted ? "Unmute" : "Mute"} onClick=${toggleMute}><${GIcon} name=${muted ? "muted" : "volume"} /></button>
              <button type="button" class="gallery-ctl dim" aria-label="Fullscreen" onClick=${toggleFull}><${GIcon} name="expand" /></button>
            </div>
          </div>`}
        </div>
      </div>
      </div>
      ${item.caption && html`<p class="gallery-caption">${item.caption}</p>`}
    </div>
    <div class=${cx("gallery-strip", fading && "fading")}>
      <div class=${cx("gallery-strip-in", dragging && "dragging")} draggable="false"
        onPointerDown=${onStripDown} onPointerMove=${onStripMove} onPointerUp=${onStripUp} onPointerCancel=${onStripUp}>
        ${items.map((it, i) => html`<button type="button" key=${i} class=${cx("gallery-thumb", i === cur && "cur")}
          aria-label=${`${it.type === "image" ? "View" : "Play"}: ${it.caption || ""}`} aria-current=${i === cur || undefined}
          style=${{ width: `${widths[i]}px`, transform: `translateX(calc(-50% + ${centers[i] + shift}px))` }}
          onClick=${() => pick(i)}>
          <img src=${it.thumb || it.poster || it.src} alt="" draggable="false" />
        </button>`)}
      </div>
    </div>
    <button type="button" class="gallery-round gallery-close" aria-label="Close" onClick=${requestClose}><${GIcon} name="close" /></button>
    <button type="button" class="gallery-round gallery-prev" aria-label="Previous video" onClick=${prev}><${GIcon} name="chevLeft" /></button>
    <button type="button" class="gallery-round gallery-next" aria-label="Next video" onClick=${next}><${GIcon} name="chevRight" /></button>
  </div>`;
}

// Dotg organic SVG faces use the existing reaction, gaze and motion engine.
import { useEffect, useRef, useState } from "react";
import { html } from "./ui.js";
import { ms, reducedMotion } from "../design/motion.js";
import { t } from "../lib/i18n.js";
import { SOFT_SHAPES, SOFT_CHARS, SOFT_KEYS } from "./bot-shapes.js";
export { SOFT_KEYS };
export const BOT_CHARS = Object.fromEntries(Object.entries(SOFT_CHARS).map(([key, c]) => [key, { ...c }]));
export const BASE_KEYS = SOFT_KEYS.slice(0, 6);
export const CATALOG_CHARS = {
  "soft-petal": { ...BOT_CHARS["soft-petal"], owner: "ppt-master" },
  "soft-nova": { ...BOT_CHARS["soft-nova"], owner: "printfilm" },
  "soft-mallow": { ...BOT_CHARS["soft-mallow"], owner: "company-research" },
  "soft-bubble": { ...BOT_CHARS["soft-bubble"], owner: "us-stock-research" },
};
export const CATALOG_KEYS = Object.keys(CATALOG_CHARS);
export const EXPERT_KEYS = SOFT_KEYS.filter((k) => !BASE_KEYS.includes(k) && !CATALOG_KEYS.includes(k));
export const EXPERT_CHARS = Object.fromEntries(EXPERT_KEYS.map((k) => [k, BOT_CHARS[k]]));
export const CHAR_KEYS = [...BASE_KEYS, ...EXPERT_KEYS, ...CATALOG_KEYS];
export const MAIN_CHAR = BASE_KEYS[0];
const LEGACY = {"blue":"soft-mochi","yellow":"soft-pebble","green":"soft-pudding","red":"soft-bean","purple":"soft-puff","orange":"soft-bloom","law":"soft-jelly","health":"soft-bun","finance":"soft-dew","code":"soft-cloud","design":"soft-bloop","writing":"soft-cushion","education":"soft-flora","science":"soft-orbit","data":"soft-squish","marketing":"soft-dream","cooking":"soft-dumpling","translate":"soft-wobble","slides":"soft-petal","film":"soft-nova","dossier":"soft-mallow","ticker":"soft-bubble"};
export const ownCharOf = (bot) => {
  const id = bot && bot.app && bot.app.catalogId;
  return (id && CATALOG_KEYS.find((k) => CATALOG_CHARS[k].owner === id)) || "";
};
export const charText = (key) => {
  const s = SOFT_SHAPES[key];
  return s ? { name: s.name, about: s.about, field: "" } : { name: "", about: "", field: "" };
};
for (const k of CHAR_KEYS) for (const field of ["name", "about"])
  Object.defineProperty(BOT_CHARS[k], field, { get: () => SOFT_SHAPES[k][field], enumerable: true });

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
/** 机器人用哪个角色：设置里选过的 > 默认机器人用默认头像 > 由 id 稳定地在基础角色里挑一个（不能用全部角色：加了角色，老机器人的头像就变了） */
export function charOf(bot) {
  const a = bot && bot.settings && bot.settings.avatar;
  if (a && BOT_CHARS[LEGACY[a] || a]) return LEGACY[a] || a;
  if (!bot || bot.id === "default") return MAIN_CHAR;
  return BASE_KEYS[hash(String(bot.id || bot.name || "?")) % BASE_KEYS.length];
}

// —— 指针：一个全局监听，写每张脸的 --look-x / --look-y（只有指针靠近的脸会看过去） ——
let watchers = 0;
let px = -1e5;
let py = -1e5;
let raf = 0;
function applyLook() {
  raf = 0;
  for (const el of document.querySelectorAll(".bot-face")) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const dx = px - (r.left + r.width / 2);
    const dy = py - (r.top + r.height / 2);
    const fall = Math.max(0, 1 - Math.hypot(dx, dy) / Math.max(140, r.width * 4));
    el.style.setProperty("--look-x", Math.max(-1, Math.min(1, (dx / (r.width * 0.7)) * fall)).toFixed(3));
    el.style.setProperty("--look-y", Math.max(-1, Math.min(1, (dy / (r.height * 0.7)) * fall)).toFixed(3));
  }
}
const onMove = (e) => {
  px = e.clientX;
  py = e.clientY;
  if (!raf) raf = requestAnimationFrame(applyLook);
};
const onOut = (e) => {
  if (e.relatedTarget) return;
  px = py = -1e5;
  if (!raf) raf = requestAnimationFrame(applyLook);
};
function watchPointer() {
  if (reducedMotion()) return () => {};
  if (watchers++ === 0) {
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerout", onOut);
  }
  return () => {
    if (--watchers) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerout", onOut);
  };
}

// —— 表情：每种都画在以眼睛中心为原点的坐标里（单位同 viewBox 0–100），右眼镜像 ——
function eyeShapes(R) {
  const f = (n) => +(n * R).toFixed(2);
  const spiral = [];
  for (let i = 0; i <= 28; i++) {
    const t = (i / 28) * Math.PI * 4.2;
    const rr = (0.12 + (0.9 * i) / 28) * R;
    spiral.push(`${i ? "L" : "M"}${(Math.cos(t) * rr).toFixed(2)} ${(Math.sin(t) * rr).toFixed(2)}`);
  }
  return html`<circle className="e e-open" r=${R} />
    <path className="e e-happy line" d=${`M${f(-1.05)} ${f(0.45)}Q0 ${f(-1.3)} ${f(1.05)} ${f(0.45)}`} />
    <path className="e e-closed line" d=${`M${f(-1.05)} ${f(-0.15)}Q0 ${f(0.8)} ${f(1.05)} ${f(-0.15)}`} />
    <path className="e e-sad" d=${`M${f(-1.05)} 0L${f(1.05)} 0A${f(1.05)} ${f(1.05)} 0 0 1 ${f(-1.05)} 0Z`} />
    <path className="e e-x line" d=${`M${f(-0.8)} ${f(-0.8)}L${f(0.8)} ${f(0.8)}M${f(0.8)} ${f(-0.8)}L${f(-0.8)} ${f(0.8)}`} />
    <path className="e e-spiral line thin" d=${spiral.join("")} />
    <path className="e e-heart" d=${`M0 ${f(1.05)}C${f(-1.7)} ${f(-0.05)} ${f(-1)} ${f(-1.4)} 0 ${f(-0.5)}C${f(1)} ${f(-1.4)} ${f(1.7)} ${f(-0.05)} 0 ${f(1.05)}Z`} />`;
}

const BUSY = new Set(["thinking", "replying", "working"]);
/** 一次性反应对应的表情（error 先是 ×× 再变成难过，在 CSS 里接力） */
const SHOT_EYES = { hello: "happy", done: "happy", poke: "happy", love: "heart", dizzy: "spiral", error: "error" };
const STATE_EYES = { sleep: "closed" };

/** 粒子：只在大于 FX_MIN 的头像上画 */
const FX_MIN = 36;
const BURST = [0, 45, 90, 135, 180, 225, 270, 315];
const Twinkles = () => html`<span className="fx fx-twinkle"><i></i><i></i><i></i></span>`;
function Fx({ char, state, shot }) {
  const busy = BUSY.has(state);
  return html`
    ${busy && (char === "soft-pebble" || char === "soft-puff") && html`<${Twinkles} />`}
    ${state === "thinking" && !shot && html`<span className="fx fx-think"><i></i><i></i><i></i></span>`}
    ${state === "waiting" && !shot && html`<span className="fx fx-bang">!</span>`}
    ${state === "sleep" && !shot && html`<span className="fx fx-zzz"><i>z</i><i>z</i><i>z</i></span>`}
    ${(shot === "done" || shot === "hello" || shot === "love") && html`<span className="fx fx-burst">${BURST.map((a, i) => html`<i style=${{ "--a": a + "deg", "--i": i }}></i>`)}</span>`}
    ${shot === "done" && char === "soft-pudding" && html`<span className="fx fx-leaf"></span>`}
    ${shot === "love" && html`<span className="fx fx-hearts"><i></i><i></i><i></i></span>`}
    ${shot === "dizzy" && html`<span className="fx fx-orbit"><i></i><i></i><i></i></span>`}`;
}

/**
 * 机器人头像。
 *   bot / char        角色：给 bot 时按 charOf(bot)，char 直接指定（选择器、样例页）
 *   state             持续状态：idle | listening（用户在输入）| thinking | replying | working | waiting（等你批准）| sleep
 *   cue               一次性反应 { kind: "error" | "done" | "hello", at }，at 变了就再播一次；忙 → 不忙时自动播 done
 *   greet             挂载时打个招呼（hello）
 *   lively            大头像：空闲时也呼吸、眨眼、四处看，脚下有影子
 *   pokeable          可以戳：戳一下开心，连戳三下冒爱心，戳太多会晕
 *   neutral           还没有身份的灰色版（新建页占位）
 */
export function BotAvatar({ bot, id, name, char, size = 34, state = "idle", working = false, cue, greet = false, lively = false, pokeable = false, neutral = false }) {
  const selected = LEGACY[char] || char;
  const key = BOT_CHARS[selected] ? selected : neutral ? MAIN_CHAR : charOf(bot || (id || name ? { id, name } : null));
  const c = BOT_CHARS[key];
  const shape = SOFT_SHAPES[key];
  const st = working && state === "idle" ? "working" : state;
  const [shot, setShot] = useState(greet ? "hello" : "");
  const [n, setN] = useState(0);
  const timer = useRef(0);
  const playing = useRef(greet ? "hello" : "");
  const prev = useRef(st);
  const lastCue = useRef(cue && cue.at);
  const pokes = useRef([]);

  const play = (kind) => {
    clearTimeout(timer.current);
    playing.current = kind;
    setShot(kind);
    setN((v) => v + 1);
    timer.current = setTimeout(() => ((playing.current = ""), setShot("")), ms(`--bot-${kind}`, 1200));
  };
  useEffect(() => {
    if (greet) timer.current = setTimeout(() => ((playing.current = ""), setShot("")), ms("--bot-hello", 1600));
    const stop = watchPointer();
    return () => (clearTimeout(timer.current), stop());
  }, []);
  useEffect(() => {
    const was = prev.current;
    prev.current = st;
    if (cue && cue.at && cue.at !== lastCue.current) {
      lastCue.current = cue.at;
      play(cue.kind);
    } else if (BUSY.has(was) && !BUSY.has(st) && st !== "waiting" && playing.current !== "error") play("done");
  }, [st, cue && cue.at]);

  const poke = () => {
    const now = performance.now();
    pokes.current = pokes.current.filter((t) => now - t < 1800).concat(now);
    const k = pokes.current.length;
    if (k >= 6) pokes.current = [];
    play(k >= 6 ? "dizzy" : k >= 3 ? "love" : "poke");
  };

  const eyes = (shot && SHOT_EYES[shot]) || STATE_EYES[st] || "open";
  const style = {
    "--s": size + "px", "--bf-eye": shape.eyeColor || "#231a2e", "--bf-glow": shape.color,
    "--tip-x": "50%", "--tip-y": "16%",
    "--bf-seed": ((hash(String((bot && bot.id) || id || key)) % 1000) / 1000).toFixed(3),
  };
  const cls = `bot-face svg-character${lively ? " lively" : ""}${pokeable ? " pokeable" : ""}${neutral ? " neutral" : ""}${size < FX_MIN ? " sm" : ""}`;
  return html`<div className=${cls} style=${style} data-char=${key} data-state=${st} data-shot=${shot || undefined} data-eyes=${eyes}
      aria-hidden="true" onClick=${pokeable ? poke : undefined}>
    ${lively && html`<i className="bf-shadow"></i>`}
    <i className="bf-aura"></i>
    <div className="bf-body">
      <div className="bf-shot" key=${n}>
        <div className="bf-look">
          <svg className="bf-figure" viewBox=${shape.viewBox || "0 0 100 100"} xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d=${shape.path} fill=${shape.color} /></svg>
          ${c.lens && c.lens.slice(0, 2).map((l) => html`<i className="bf-lens" style=${{ left: l[0] + "%", top: l[1] + "%", "--lens": c.lens[2] * 2 + "%" }}></i>`)}
          ${c.eyes.map((e) => html`<i className="bf-blush" style=${{ left: (e[0] + (e[0] < 50 ? -5.6 : 5.6)).toFixed(2) + "%", top: (e[1] + 6.2).toFixed(2) + "%" }}></i>`)}
          <svg className="bf-eyes" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
            <g className="bf-gaze"><g className="bf-glance">
              ${c.eyes.map((e, i) => html`<g transform=${`translate(${e[0]} ${e[1]})${i ? " scale(-1 1)" : ""}`}><g className="bf-lid" transform=${`scale(1 ${shape.eyeStretch || 1.55})`}>${eyeShapes(c.r)}</g></g>`)}
            </g></g>
          </svg>
          ${size >= FX_MIN && key === MAIN_CHAR && BUSY.has(st) && html`<span className="fx fx-rings"><i></i><i></i><i></i></span>`}
        </div>
        ${size >= FX_MIN && html`<${Fx} char=${key} state=${st} shot=${shot} />`}
      </div>
    </div>
  </div>`;
}

/**
 * 选角色（单选）：基础角色一组，领域专家一组，每行 6 个。value 为空时高亮 fallback（当前由 id 决定的那个）。
 * own：目录 Bot 的专属形象（ownCharOf），只有它自己的设置里传，排在最前面单独一组；别处不列专属形象。
 */
export function AvatarPicker({ value, fallback, own = "", onChange, size = 44, label = t("avatar.label") }) {
  const cur = value || fallback;
  const opt = (k) => {
    const c = charText(k);
    return html`<button type="button" key=${k} className=${`avatar-opt${k === cur ? " on" : ""}`} role="radio" aria-checked=${k === cur}
        title=${`${c.name} · ${c.about}`} onClick=${() => k !== cur && onChange(k)}>
      <${BotAvatar} char=${k} size=${size} state=${k === cur ? "listening" : "idle"} />
      <span className="avatar-name">${c.name}</span>
      ${c.field && html`<span className="avatar-field">${c.field}</span>`}
    </button>`;
  };
  return html`<div className="avatar-picker" role="radiogroup" aria-label=${label}>
    ${CATALOG_CHARS[own] && html`<div className="t-label">${t("avatar.groups.own")}</div>
    <div className="avatar-group">${opt(own)}</div>
    <div className="t-label">${t("avatar.groups.base")}</div>`}
    <div className="avatar-group">${BASE_KEYS.map(opt)}</div>
    <div className="t-label">More shapes</div>
    <div className="avatar-group">${EXPERT_KEYS.map(opt)}</div>

  </div>`;
}

/** AnyModelBot 自己的标志：一个 m 字形的折线 */
export function AppMark({ size = 32 }) {
  return html`<div className="app-mark" style=${{ width: size + "px", height: size + "px" }} aria-hidden="true">
    <svg viewBox="0 0 18 18" fill="none"><path d="M4 12.5V5.5L9 10l5-4.5v7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </div>`;
}

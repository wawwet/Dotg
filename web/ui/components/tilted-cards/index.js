// TiltedCards: a cluster of tilted video cards. General, importable from any screen:
//   <${TiltedCards} cards=${list} config=${cfg} onPress=${(card) => ...} />
// All numbers (sizes, positions, tilt, opacity, timing) come from the `cards` / `config` data (see content/tilted-cards-content.js).
// onPress is optional; with no handler a press does nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import { html } from "../ui.js";

const motionOff = () => ["reduce", "off"].includes(document.documentElement.getAttribute("data-motion") || "");
function useReducedMotion() {
  const [off, setOff] = useState(motionOff);
  useEffect(() => {
    const mo = new MutationObserver(() => setOff(motionOff()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => mo.disconnect();
  }, []);
  return off;
}

/** Vertical extent (in the card data's own unit) of the rotated cards around the stage: how far they reach above and below it. */
function extent(cards, mode) {
  let up = 0, down = 0;
  for (const c of cards) {
    const g = c[mode];
    if (!g) continue;
    const a = Math.abs((c.tilt * Math.PI) / 180);
    const half = (g.width * Math.sin(a) + g.height * Math.cos(a)) / 2;
    up = Math.max(up, half - g.top);
    down = Math.max(down, g.top + half);
  }
  return { up, down };
}

function PlayIcon() {
  return html`<svg className="tilted-card-play" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M1.5 0.5 7 4 1.5 7.5Z" fill="currentColor" /></svg>`;
}

function Card({ card, config, playing, still, onPress }) {
  const video = useRef(null);
  const press = useRef({ timer: 0, long: false });
  const [labelOpen, setLabelOpen] = useState(false);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing && !still) v.play()?.catch?.(() => {});
    else v.pause();
  }, [playing, still]);
  const style = {
    "--tc-tilt": `${card.tilt}deg`,
    "--tc-opacity-m": card.opacity.mobile, "--tc-opacity-d": card.opacity.desktop,
    ...(card.mobile && { "--tc-m-w": card.mobile.width, "--tc-m-h": card.mobile.height, "--tc-m-left": card.mobile.left, "--tc-m-top": card.mobile.top }),
    "--tc-d-w": card.desktop.width, "--tc-d-h": card.desktop.height, "--tc-d-left": card.desktop.left, "--tc-d-top": card.desktop.top,
  };
  const cls = `tilted-card${card.desktopOnly ? " desktop-only" : ""}${card.decorative ? " decorative" : ""}`;
  const media = still
    ? html`<img className="tilted-card-media" src=${card.media.poster} alt="" />`
    : html`<video className="tilted-card-media" ref=${video} muted loop playsInline autoPlay preload="auto" poster=${card.media.poster} aria-hidden="true">
        <source src=${card.media.webm} type="video/webm" /><source src=${card.media.mp4} type="video/mp4" />
      </video>`;
  if (card.decorative) return html`<div className=${cls} style=${style} data-card=${card.id} aria-hidden="true"><div className="tilted-card-tilt">${media}</div></div>`;
  const down = () => { press.current.long = false; press.current.timer = setTimeout(() => { press.current.long = true; setLabelOpen(true); }, config.longPressMs); };
  const up = () => { clearTimeout(press.current.timer); setLabelOpen(false); };
  return html`<div className=${cls} style=${style} data-card=${card.id}>
    <button type="button" className="tilted-card-tilt" aria-label=${`${config.ariaLabelPrefix}${card.label}`} data-label-open=${labelOpen ? "" : undefined}
      onPointerDown=${down} onPointerUp=${up} onPointerCancel=${up} onPointerLeave=${up}
      onClick=${() => { if (!press.current.long) onPress?.(card); press.current.long = false; }}>
      ${media}
      <span className="tilted-card-label"><${PlayIcon} />${card.label}</span>
    </button>
  </div>`;
}

export function TiltedCards({ cards, config, onPress }) {
  const still = useReducedMotion();
  const live = useMemo(() => cards.filter((c) => !c.decorative), [cards]);
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (still || live.length <= config.concurrent) return undefined;
    const id = setInterval(() => setPhase((p) => p + 1), config.rotateMs);
    return () => clearInterval(id);
  }, [still, live.length, config.concurrent, config.rotateMs]);
  const active = new Set(Array.from({ length: Math.min(config.concurrent, live.length) }, (_, i) => live[(phase + i) % live.length].id));
  const m = extent(cards, "mobile"), d = extent(cards, "desktop");
  const stage = { "--tc-m-up": m.up, "--tc-m-down": m.down, "--tc-d-up": d.up, "--tc-d-down": d.down };
  return html`<div className="tilted-cards" data-component="tilted-cards">
    <div className="tilted-cards-stage" style=${stage}>
      ${cards.map((c) => html`<${Card} key=${c.id} card=${c} config=${config} still=${still} playing=${c.decorative || active.has(c.id)} onPress=${onPress} />`)}
    </div>
  </div>`;
}

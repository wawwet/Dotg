// Independent tab selector based on the supplied Krea DOM.
// Own markup, own CSS, no dependency on shared .tabs, Seg, theme or ui.js.
import { h } from "preact";
import htm from "htm";

const html = htm.bind(h);

/**
 * Controlled tablist. Only its data and selection handler are supplied by
 * the caller; no app/domain state, visual tokens or style classes are imported.
 * blend: maintain legible white-on-dark / inverse-on-light over an unknown
 * backdrop, without querying or subscribing to a theme.
 */
export function StandaloneTabs({ items, value, onChange, label, panelId, blend = false }) {
  const choose = (item) => {
    if (!item.disabled && item.value !== value) onChange(item.value);
  };
  const onKeyDown = (event) => {
    const enabled = items.filter((item) => !item.disabled);
    if (!enabled.length) return;
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const current = enabled.findIndex((item) => item.value === value);
    const next = event.key === "Home" ? enabled[0]
      : event.key === "End" ? enabled[enabled.length - 1]
      : enabled[(current + step + enabled.length) % enabled.length];
    if (!next) return;
    const index = items.indexOf(next);
    event.currentTarget.querySelectorAll('[role="tab"]')[index]?.focus();
    choose(next);
  };
  return html`<div class=${blend ? "standalone-tabs standalone-tabs--blend" : "standalone-tabs"}
    role="tablist" aria-label=${label} onKeyDown=${onKeyDown}>
    ${items.map((item) => html`<button type="button" key=${item.value}
      id=${panelId ? `${panelId}-${item.value}` : undefined}
      role="tab" aria-selected=${item.value === value}
      aria-controls=${panelId}
      tabindex=${item.value === value ? 0 : -1}
      disabled=${!!item.disabled}
      onClick=${() => choose(item)}>${item.label}</button>`)}
  </div>`;
}

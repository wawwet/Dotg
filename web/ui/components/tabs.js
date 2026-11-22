// Shared controlled content tabs. Seg values and route links are separate controls.
import { h } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import htm from "htm";
const html = htm.bind(h);

/** One keyboard/selection owner for default, bare, chips and document variants.
 * default: rail with a track; bare: trackless strip; both get a measured sliding
 * indicator. chips: separate wrapping pills with a static selected fill (Skills
 * categories). document: closable file tabs. Parents own panel mounting.
 * items: { value, label, disabled?, id?, panelId? }.
 * renderItem(item, tabProps) supports document close/context actions without
 * nesting buttons. listRef exposes the DOM strip for parent layout measurement.
 */
export function Tabs({ items, value, onChange, label, panelId, idPrefix,
  variant = "default", class: cls = "", listRef, renderItem, ...rest }) {
  const ref = useRef(null);
  const [active, setActive] = useState(null);
  const sliding = variant === "default" || variant === "bare";
  const enabled = items.filter((item) => !item.disabled);
  const selected = enabled.find((item) => item.value === value) || enabled[0];
  const signature = items.map((item) => `${item.value}:${item.label}:${!!item.disabled}`).join("|");
  useLayoutEffect(() => {
    if (!sliding) return;
    const list = ref.current;
    if (!list) return;
    let stopped = false;
    const measure = () => {
      if (stopped) return;
      const selected = list.querySelector('[role="tab"][aria-selected="true"]');
      if (!selected) { setActive(null); return; }
      const next = { x: selected.offsetLeft, y: selected.offsetTop,
        width: selected.offsetWidth, height: selected.offsetHeight };
      setActive((prev) => prev && Object.keys(next).every((key) => prev[key] === next[key]) ? prev : next);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(list);
    list.querySelectorAll('[role="tab"]').forEach((tab) => observer?.observe(tab));
    window.addEventListener("resize", measure);
    document.fonts?.ready?.then(measure);
    return () => { stopped = true; observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [sliding, value, signature]);
  const select = (item) => {
    if (!item.disabled && item.value !== value) onChange(item.value);
  };
  const onKeyDown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !enabled.length) return;
    const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]')];
    const focused = tabs.indexOf(event.target.closest('[role="tab"]'));
    if (focused < 0) return;
    const current = enabled.indexOf(items[focused]);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = event.key === "ArrowRight" ? (rtl ? -1 : 1)
      : event.key === "ArrowLeft" ? (rtl ? 1 : -1)
      : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1)
      : enabled[(current + step + enabled.length) % enabled.length];
    tabs[items.indexOf(next)]?.focus();
    select(next);
  };
  const classes = [variant === "document" ? "tabs-document" : "tabs", variant === "bare" && "bare",
    variant === "chips" && "tabs-chips", cls].filter(Boolean).join(" ");
  return html`<div ...${rest} class=${classes} ref=${(node) => {
    ref.current = node;
    if (typeof listRef === "function") listRef(node); else if (listRef) listRef.current = node;
  }} role="tablist" aria-label=${label} onKeyDown=${onKeyDown}
    data-active-ready=${active && sliding ? "true" : "false"}>
    ${sliding && active && html`<span class="tabs__active" aria-hidden="true"
      style=${{ transform: `translate3d(${active.x}px, ${active.y}px, 0)`, width: `${active.width}px`, height: `${active.height}px` }}></span>`}
    ${items.map((item) => {
      const props = { type: "button", role: "tab", id: item.id || (idPrefix || panelId ? `${idPrefix || panelId}-${item.value}` : undefined),
        "aria-selected": item === selected, "aria-controls": item.panelId || panelId,
        tabIndex: item === selected ? 0 : -1, disabled: !!item.disabled, onClick: () => select(item) };
      return renderItem ? renderItem(item, props)
        : html`<button key=${item.value} ...${props}>${item.label}</button>`;
    })}
  </div>`;
}

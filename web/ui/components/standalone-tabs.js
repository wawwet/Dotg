// Standalone glass tablist: its own markup, interactions, and active indicator.
// No shared Tabs / Seg / ui.js design dependencies.
import { h } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import htm from "htm";

const html = htm.bind(h);

/**
 * Controlled tabs: the parent owns the selected value and panel.
 * The active glass pill follows the real selected button dimensions, even
 * when long labels wrap onto a second row or when the viewport resizes.
 */
export function StandaloneTabs({ items, value, onChange, label, panelId }) {
  const listRef = useRef(null);
  const [active, setActive] = useState(null);
  const signature = items.map((item) => `${item.value}:${item.label}:${!!item.disabled}`).join("|");

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let stopped = false;

    const measure = () => {
      if (stopped) return;
      const selected = Array.from(list.querySelectorAll('[role="tab"]'))
        .find((node) => node.getAttribute("aria-selected") === "true");
      if (!selected) {
        setActive(null);
        return;
      }
      const next = {
        x: selected.offsetLeft,
        y: selected.offsetTop,
        width: selected.offsetWidth,
        height: selected.offsetHeight,
      };
      setActive((previous) => previous
        && previous.x === next.x && previous.y === next.y
        && previous.width === next.width && previous.height === next.height
          ? previous : next);
    };

    measure();
    const observer = typeof ResizeObserver === "undefined"
      ? null : new ResizeObserver(measure);
    if (observer) {
      observer.observe(list);
      list.querySelectorAll('[role="tab"]').forEach((tab) => observer.observe(tab));
    }
    window.addEventListener("resize", measure);
    document.fonts?.ready?.then(measure);
    return () => {
      stopped = true;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [value, signature]);

  const select = (item) => {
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
    select(next);
  };

  return html`<div class="standalone-tabs" ref=${listRef}
    role="tablist" aria-label=${label} onKeyDown=${onKeyDown}
    data-active-ready=${active ? "true" : "false"}>
    ${active && html`<span class="standalone-tabs__active" aria-hidden="true"
      style=${{
        transform: `translate3d(${active.x}px, ${active.y}px, 0)`,
        width: `${active.width}px`,
        height: `${active.height}px`,
      }}></span>`}
    ${items.map((item) => html`<button type="button" key=${item.value}
      id=${panelId ? `${panelId}-${item.value}` : undefined}
      role="tab" aria-selected=${item.value === value}
      aria-controls=${panelId}
      tabindex=${item.value === value ? 0 : -1}
      disabled=${!!item.disabled}
      onClick=${() => select(item)}>${item.label}</button>`)}
  </div>`;
}

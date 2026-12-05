import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Choice = {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type MenuItem = Choice | { group: string } | { separator: true };

export type MenuProps = {
  id?: string;
  label: string;
  anchor: HTMLElement | null;
  items: MenuItem[];
  onClose: () => void;
  width?: number | "anchor";
  maxHeight?: number;
};

const options = (node: HTMLElement) =>
  Array.from(node.querySelectorAll<HTMLButtonElement>(".ui-menu-option:not(:disabled)"));

function focusOption(node: HTMLElement, button: HTMLElement) {
  button.focus({ preventScroll: true });
  const frame = node.getBoundingClientRect();
  const row = button.getBoundingClientRect();
  if (row.top < frame.top) node.scrollTop -= frame.top - row.top;
  else if (row.bottom > frame.bottom) node.scrollTop += row.bottom - frame.bottom;
}

/** Mounted by an open trigger; the popup is positioned in the visible viewport. */
export function Menu({ id, anchor, label, items, onClose, width = 240, maxHeight = 420 }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = menu.current;
    if (!anchor || !node) return;
    const view = window.visualViewport;
    const gap = 6;
    const edge = 8;
    const place = () => {
      const box = anchor.getBoundingClientRect();
      const x = view?.offsetLeft ?? 0;
      const y = view?.offsetTop ?? 0;
      const w = view?.width ?? document.documentElement.clientWidth;
      const h = view?.height ?? document.documentElement.clientHeight;
      const panelWidth = Math.max(0, Math.min(width === "anchor" ? box.width : width, w - edge * 2));
      node.style.width = `${panelWidth}px`;
      const idealLeft = getComputedStyle(anchor).direction === "rtl" ? box.right - panelWidth : box.left;
      const left = Math.max(x + edge, Math.min(idealLeft, x + w - edge - panelWidth));
      const bottomEdge = y + h - edge;
      const topEdge = y + edge;
      const down = Math.max(0, bottomEdge - Math.max(box.bottom + gap, topEdge));
      const up = Math.max(0, Math.min(box.top - gap, bottomEdge) - topEdge);
      const desired = Math.min(maxHeight, node.scrollHeight + node.clientTop * 2);
      const above = down < desired && up > down;
      const height = Math.min(desired, above ? up : down);
      const idealTop = above ? box.top - gap - height : box.bottom + gap;
      const top = Math.max(topEdge, Math.min(idealTop, bottomEdge - height));
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
      node.style.maxHeight = `${height}px`;
      node.dataset.ready = "";
    };
    place();
    const choices = options(node);
    const initial = choices.find((item) => item.getAttribute("aria-checked") === "true") ?? choices[0];
    if (initial) focusOption(node, initial);
    else node.focus({ preventScroll: true });

    const onScroll = (event: Event) => { if (!(event.target instanceof Node && node.contains(event.target))) place(); };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    resize?.observe(anchor);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    return () => {
      resize?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
    };
  }, [anchor, width, maxHeight]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !anchor?.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [anchor, onClose]);

  const closeFromMenu = () => {
    anchor?.focus({ preventScroll: true });
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeFromMenu();
    } else if (event.key === "Tab") {
      closeFromMenu();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const node = event.currentTarget;
      const choices = options(node);
      if (!choices.length) return;
      const current = choices.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1
        : current < 0 ? (event.key === "ArrowDown" ? 0 : choices.length - 1)
        : (current + choices.length + (event.key === "ArrowDown" ? 1 : -1)) % choices.length;
      focusOption(node, choices[next]);
    }
  };

  if (!anchor || typeof document === "undefined") return null;
  return createPortal(
    <div id={id} ref={menu} className="ui-menu" role="menu" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}>
      {items.map((item, index) => "group" in item
        ? <div key={index} className="ui-menu-group" role="presentation" aria-hidden="true">{item.group}</div>
        : "separator" in item ? <div key={index} className="ui-menu-separator" role="separator" />
        : <button key={item.id} type="button" className="ui-menu-option"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={item.checked}
            tabIndex={-1} disabled={item.disabled}
            onClick={() => { closeFromMenu(); item.onSelect(); }}>
          {item.icon && <span className="ui-menu-icon" aria-hidden="true">{item.icon}</span>}
          <span className="ui-menu-label">{item.label}</span>
          {item.checked && <svg className="ui-menu-check" viewBox="0 0 16 16" width="14" height="14"
            aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>}
        </button>)}
    </div>, document.body,
  );
}

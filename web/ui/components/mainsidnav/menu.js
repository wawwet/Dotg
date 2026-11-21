import { useEffect, useRef } from "preact/hooks";
import { html } from "../ui.js";
import { mainsidnav } from "./index.js";

// Mobile Menu is an unboxed, content-height navigation surface, NOT a sheet.
// Layout, icons, order and Show more/less stay exclusively in mainsidnav;
// Midjourney contributes background colors and graduated blur only.
export function MainSidNavMenu({ open = false, selected = "", actions = {}, onClose }) {
  const navRoot = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose?.();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const scroll = navRoot.current?.querySelector(".mainsidnav");
    // The menu starts at Files; scroll never masks the items themselves.
    if (scroll) scroll.scrollTop = 0;
    const first = scroll?.querySelector(".mainsidnav-item:not(:disabled)");
    first?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Selection remains in the Dotg router, never in the visual menu.
  const menuActions = Object.fromEntries(Object.entries(actions).map(([id, action]) => [
    id,
    typeof action === "function" ? () => { onClose?.(); action(); } : undefined,
  ]));

  return html`<div id="dotg-mainsidnav-menu" class="mainsidnav-screen" data-open=${open ? "true" : "false"}
    aria-hidden=${!open} inert=${!open || undefined}>
    <div class="mainsidnav-screen-tint" aria-hidden="true"></div>
    <div class="mainsidnav-screen-blur" aria-hidden="true"></div>
    <section class="mainsidnav-screen-content" role="dialog"
      aria-modal=${open ? "true" : undefined} aria-label="Main menu" ref=${navRoot}>
      <${mainsidnav} selected=${selected} actions=${menuActions} />
    </section>
  </div>`;
}

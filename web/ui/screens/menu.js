import { Fragment } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { html } from "../components/ui.js";
import { mainsidnav } from "../components/mainsidnav/index.js";

// Screen-level mobile menu. The shared mainsidnav keeps the desktop and mobile
// navigation identical; the existing full-screen app background and overlay
// remain styled by mainsidnav.css. This is not a separate sheet or router.
export function MenuScreen({ open = false, selected = "", actions = {}, bots = [], selectedSession = "", onSession, onClose }) {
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

  const pickSession = (session) => { onClose?.(); onSession?.(session); };

  return html`<${Fragment}>
    <button type="button" data-slot="drawer-overlay"
      class="mainsidnav-overlay" data-state=${open ? "open" : "closed"}
      aria-label="Close main menu" tabindex=${open ? 0 : -1}
      inert=${!open || undefined} onClick=${() => onClose?.()}></button>
    <div id="dotg-mainsidnav-menu" class="mainsidnav-screen" data-open=${open ? "true" : "false"}
      aria-hidden=${!open} inert=${!open || undefined}>
      <section class="mainsidnav-screen-content" role="dialog"
        aria-modal=${open ? "true" : undefined} aria-label="Main menu" ref=${navRoot}
        onClick=${(event) => {
          // The transparent scroll viewport now reaches the screen top.
          // Close only on empty space; let the Sessions list and its search handle clicks.
          if (!event.target.closest?.(".mainsidnav-item, .mainsidnav-expand, .mainsidnav-sessions")) onClose?.();
        }}>
        <${mainsidnav} selected=${selected} actions=${menuActions} bots=${bots}
          selectedSession=${selectedSession} onSession=${pickSession} />
      </section>
    </div>
  </${Fragment}>`;
}

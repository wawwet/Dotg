import { Fragment } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { html } from "../ui.js";
import { mainsidnav } from "./index.js";

// Mobile Menu uses a transparent full-height scroll viewport, NOT a sheet.
// It renders the same Krea mainsidnav component used in the desktop Sidebar:
// the auto-centred group shifts upward when Show more expands its contents.
// The only dim/blur surface is the full-screen drawer overlay; no menu panel background.
export function MainSidNavMenu({ open = false, selected = "", actions = {}, sessions = [], bots = [], selectedSession = "", onSession, onClose }) {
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

  const selectSession = (session) => { onClose?.(); onSession?.(session); };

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
          // Dismiss only on empty space; keep Sessions, search and navigation interactive.
          if (!event.target.closest?.(".mainsidnav-item, .mainsidnav-expand, .mainsidnav-sessions")) onClose?.();
        }}>
        <${mainsidnav} selected=${selected} actions=${menuActions}
          sessions=${sessions} bots=${bots} selectedSession=${selectedSession} onSession=${selectSession} />
      </section>
    </div>
  </${Fragment}>`;
}

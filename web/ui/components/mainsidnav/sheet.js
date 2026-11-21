import { useEffect, useRef } from "preact/hooks";
import { html } from "../ui.js";
import { mainsidnav } from "./index.js";

// One bottom-sheet host for the existing mainsidnav (not a second navigation).
// The same item/component tree is used on desktop in Sidebar and on mobile here.
export function MainSidNavSheet({ open = false, selected = "", actions = {}, onClose }) {
  const closeRef = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) closeRef.current?.blur();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose?.();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Route actions live in App. Dismiss the sheet before navigating away.
  const sheetActions = Object.fromEntries(Object.entries(actions).map(([id, action]) => [
    id,
    typeof action === "function" ? () => { onClose?.(); action(); } : undefined,
  ]));

  return html`<div class="mainsidnav-sheet-layer" data-open=${open ? "true" : "false"}
    aria-hidden=${!open} inert=${!open || undefined}>
    <button type="button" class="mainsidnav-sheet-backdrop"
      aria-label="Close main menu" tabindex=${open ? 0 : -1}
      onClick=${() => onClose?.()}></button>
    <section id="dotg-mainsidnav-sheet" class="mainsidnav-sheet"
      role="dialog" aria-modal=${open ? "true" : undefined}
      aria-label="Main menu">
      <div class="mainsidnav-sheet-head">
        <span class="mainsidnav-sheet-handle" aria-hidden="true"></span>
        <button type="button" class="mainsidnav-sheet-close" ref=${closeRef}
          aria-label="Close main menu" onClick=${() => onClose?.()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <${mainsidnav} selected=${selected} actions=${sheetActions} />
    </section>
  </div>`;
}

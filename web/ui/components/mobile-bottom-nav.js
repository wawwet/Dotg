import { html } from "./ui.js";

/** Four icon-only items (no text labels; each keeps its aria-label). SVG paths come from the supplied Midjourney mobile bar.
 *  Chat is a shape-only placeholder linking to the existing #/chat route.
 *  Menu opens mainsidnav as a full-screen menu; route actions remain in Dotg. */
export function MobileBottomNav({ view, menuOpen, onMenu, onExplore, onAccount }) {
  const explore = view === "studio";
  const account = view === "settings";
  return html`<nav class="mobile-bottom-nav" aria-label="Mobile navigation">
    <div class="mobile-bottom-nav-spacer" aria-hidden="true"></div>
    <div class="mobile-bottom-nav-items">
      <button type="button" draggable="false" class="mobile-bottom-nav-item"
        aria-label="Menu" aria-controls="dotg-mainsidnav-menu" aria-haspopup="dialog" aria-expanded=${menuOpen} onClick=${onMenu}>
        ${menuOpen
          ? html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" height="24">
            <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"></path>
          </svg>`
          : html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" height="24">
            <path d="M21.5 15.13C21.98 15.13 22.38 15.52 22.38 16C22.38 16.48 21.98 16.88 21.5 16.88H2.5C2.02 16.88 1.63 16.48 1.63 16C1.63 15.52 2.02 15.13 2.5 15.13H21.5Z"></path>
            <path d="M21.5 7.13C21.98 7.13 22.38 7.52 22.38 8C22.38 8.48 21.98 8.88 21.5 8.88H2.5C2.02 8.88 1.63 8.48 1.63 8C1.63 7.52 2.02 7.13 2.5 7.13H21.5Z"></path>
          </svg>`}
      </button>
      <a draggable="false" class="mobile-bottom-nav-item" aria-label="Chat" href="#/chat">
        <svg xmlns="http://www.w3.org/2000/svg" height="24" width="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"></path>
        </svg>
      </a>
      <a draggable="false" class=${`mobile-bottom-nav-item${explore ? " active" : ""}`}
        aria-label="Explore" href="#/studio" aria-current=${explore ? "page" : undefined}
        onClick=${(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); onExplore(); }}>
        <svg xmlns="http://www.w3.org/2000/svg" height="24" width="24" viewBox="0 0 24 24" fill="currentColor" stroke="none" stroke-width="1" aria-hidden="true">
          <g id="Compass"><path d="M16.1011 7.89894C16.3154 8.11321 16.3903 8.43045 16.2944 8.71791L14.5267 14.0212C14.447 14.2598 14.2598 14.447 14.0212 14.5267L8.7179 16.2945C8.43043 16.3903 8.11319 16.3154 7.89893 16.1011C7.68466 15.8868 7.60975 15.5696 7.70558 15.2821L9.47334 9.97883C9.553 9.74028 9.74027 9.55302 9.97882 9.47336L15.2821 7.70559C15.5696 7.60977 15.8868 7.68468 16.1011 7.89894ZM10.8648 10.8648L9.72953 14.2705L13.1352 13.1353L14.2705 9.72955L10.8648 10.8648Z" fill="currentColor"></path><path d="M19.834 12C19.834 7.6734 16.3266 4.16602 12 4.16602C7.6734 4.16602 4.16602 7.6734 4.16602 12C4.16602 16.3266 7.6734 19.834 12 19.834V21.5C6.75329 21.5 2.5 17.2467 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12C21.5 17.2467 17.2467 21.5 12 21.5V19.834C16.3266 19.834 19.834 16.3266 19.834 12Z" fill="currentColor"></path></g>
        </svg>
      </a>
      <a draggable="false" class=${`mobile-bottom-nav-item${account ? " active" : ""}`}
        aria-label="Account" href="#/settings/general" aria-current=${account ? "page" : undefined}
        onClick=${(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); onAccount(); }}>
        <svg xmlns="http://www.w3.org/2000/svg" height="24" width="24" viewBox="0 0 24 24" fill="currentColor" stroke="none" stroke-width="1" aria-hidden="true">
          <g id="UserCircleIcon"><path stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z" fill="none" stroke="currentColor"></path></g>
        </svg>
      </a>
    </div>
  </nav>`;
}

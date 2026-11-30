import { html } from "./ui.js";

/** Single source of truth for app navigation. One render function draws every item;
 *  CSS decides the shape: bottom bar (max-width 700px) or vertical 72px rail (wider).
 *  Groups: "primary" is centered in the rail, "bottom" is pinned to its end.
 *  Items are placeholders for the structure: Explore and Account are expected to be removed later.
 *  The legacy MobileBottomNav / mainsidnav / SideRail stay in the code, switched off by UNIFIED_NAV in main.js. */
const stroke = { fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" };

const ICONS = {
  menu: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M21.5 15.13C21.98 15.13 22.38 15.52 22.38 16C22.38 16.48 21.98 16.88 21.5 16.88H2.5C2.02 16.88 1.63 16.48 1.63 16C1.63 15.52 2.02 15.13 2.5 15.13H21.5Z"></path>
    <path d="M21.5 7.13C21.98 7.13 22.38 7.52 22.38 8C22.38 8.48 21.98 8.88 21.5 8.88H2.5C2.02 8.88 1.63 8.48 1.63 8C1.63 7.52 2.02 7.13 2.5 7.13H21.5Z"></path>
  </svg>`,
  close: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"></path>
  </svg>`,
  chat: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" ...${stroke} stroke-width="1.75">
    <path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"></path>
  </svg>`,
  explore: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.1011 7.89894C16.3154 8.11321 16.3903 8.43045 16.2944 8.71791L14.5267 14.0212C14.447 14.2598 14.2598 14.447 14.0212 14.5267L8.7179 16.2945C8.43043 16.3903 8.11319 16.3154 7.89893 16.1011C7.68466 15.8868 7.60975 15.5696 7.70558 15.2821L9.47334 9.97883C9.553 9.74028 9.74027 9.55302 9.97882 9.47336L15.2821 7.70559C15.5696 7.60977 15.8868 7.68468 16.1011 7.89894ZM10.8648 10.8648L9.72953 14.2705L13.1352 13.1353L14.2705 9.72955L10.8648 10.8648Z"></path>
    <path d="M19.834 12C19.834 7.6734 16.3266 4.16602 12 4.16602C7.6734 4.16602 4.16602 7.6734 4.16602 12C4.16602 16.3266 7.6734 19.834 12 19.834V21.5C6.75329 21.5 2.5 17.2467 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12C21.5 17.2467 17.2467 21.5 12 21.5V19.834C16.3266 19.834 19.834 16.3266 19.834 12Z"></path>
  </svg>`,
  account: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" ...${stroke} stroke-width="2">
    <path d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
  </svg>`,
};

/** id: matches the key in the `actions` prop and the active-view test; label: aria-label and tooltip;
 *  href: real link (omit for a button); view: the app view that marks the item active. */
export const NAV_ITEMS = [
  { id: "menu", label: "Menu", group: "primary", icon: "menu" },
  { id: "chat", label: "Chat", group: "primary", icon: "chat", href: "#/chat" },
  { id: "explore", label: "Explore", group: "primary", icon: "explore", href: "#/studio", view: "studio" },
  { id: "account", label: "Account", group: "bottom", icon: "account", href: "#/settings/general", view: "settings" },
];

const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function NavItem({ item, view, menuOpen, actions }) {
  const active = !!item.view && item.view === view;
  const cls = `app-nav-item${active ? " active" : ""}`;
  const icon = item.id === "menu" && menuOpen ? ICONS.close() : ICONS[item.icon]();
  const circle = html`<span class="app-nav-icon" aria-hidden="true">${icon}</span>`;
  if (!item.href) {
    return html`<button type="button" draggable="false" class=${cls} aria-label=${item.label} title=${item.label}
      aria-controls=${item.id === "menu" ? "dotg-mainsidnav-menu" : undefined} aria-haspopup=${item.id === "menu" ? "dialog" : undefined}
      aria-expanded=${item.id === "menu" ? menuOpen : undefined} onClick=${actions[item.id]}>${circle}</button>`;
  }
  const act = actions[item.id];
  return html`<a draggable="false" class=${cls} aria-label=${item.label} title=${item.label} href=${item.href} aria-current=${active ? "page" : undefined}
    onClick=${act ? (e) => { if (!plainClick(e)) return; e.preventDefault(); act(); } : undefined}>${circle}</a>`;
}

export function AppNav({ view, menuOpen, actions }) {
  const group = (name) => NAV_ITEMS.filter((i) => i.group === name).map((item) => html`<${NavItem} key=${item.id} item=${item} view=${view} menuOpen=${menuOpen} actions=${actions} />`);
  return html`<nav class="app-nav" aria-label="Main navigation">
    <div class="app-nav-spacer" aria-hidden="true"></div>
    <div class="app-nav-items">
      <div class="app-nav-group app-nav-primary">${group("primary")}</div>
      <div class="app-nav-group app-nav-bottom">${group("bottom")}</div>
    </div>
  </nav>`;
}

import { html, Icon } from "./ui.js";
import { useStore } from "../lib/store.js";
import { scheduled } from "../lib/scheduled.js";
import { MainSidNavIcon } from "./mainsidnav/icons.js";

/** Single source of truth for app navigation. One render function draws every item;
 *  CSS decides the shape: bottom bar (max-width 700px) or vertical 72px rail (wider).
 *  Groups: primary / tools / inbox are stacked in one centered column with dividers; "bottom" is pinned to the end.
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
  explore: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.1011 7.89894C16.3154 8.11321 16.3903 8.43045 16.2944 8.71791L14.5267 14.0212C14.447 14.2598 14.2598 14.447 14.0212 14.5267L8.7179 16.2945C8.43043 16.3903 8.11319 16.3154 7.89893 16.1011C7.68466 15.8868 7.60975 15.5696 7.70558 15.2821L9.47334 9.97883C9.553 9.74028 9.74027 9.55302 9.97882 9.47336L15.2821 7.70559C15.5696 7.60977 15.8868 7.68468 16.1011 7.89894ZM10.8648 10.8648L9.72953 14.2705L13.1352 13.1353L14.2705 9.72955L10.8648 10.8648Z"></path>
    <path d="M19.834 12C19.834 7.6734 16.3266 4.16602 12 4.16602C7.6734 4.16602 4.16602 7.6734 4.16602 12C4.16602 16.3266 7.6734 19.834 12 19.834V21.5C6.75329 21.5 2.5 17.2467 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12C21.5 17.2467 17.2467 21.5 12 21.5V19.834C16.3266 19.834 19.834 16.3266 19.834 12Z"></path>
  </svg>`,
  account: () => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" ...${stroke} stroke-width="2">
    <path d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
  </svg>`,
};

/** id: key in the `actions` prop; label: aria-label and tooltip; href: real link (omit for a button);
 *  view: app view that marks the item active; icon: "own:<key>" from ICONS above, "ms:<name>" from mainsidnav/icons.js,
 *  "ui:<name>" from the shared Icon set; desktop: true keeps the item out of the mobile bar (the bar stays 4 items);
 *  disabled: placeholder with no action. */
export const NAV_ITEMS = [
  { id: "menu", label: "Menu", group: "primary", icon: "own:menu" },
  { id: "chat", label: "Chat", group: "primary", icon: "ms:chat", href: "#/chat" },
  { id: "explore", label: "Explore", group: "primary", icon: "own:explore", href: "#/studio", view: "studio" },
  { id: "files", label: "Files", group: "tools", icon: "ms:files", view: "library", desktop: true },
  { id: "generations", label: "Generations", group: "tools", icon: "ms:generations", desktop: true },
  { id: "skills", label: "Skills", group: "tools", icon: "ms:skills", view: "apps", desktop: true },
  { id: "workflow", label: "Workflow", group: "tools", icon: "ms:workflow", desktop: true },
  { id: "new-side-chat", label: "New side chat", group: "tools", icon: "ms:new-side-chat", desktop: true, disabled: true },
  { id: "scheduled", label: "Scheduled", group: "inbox", icon: "ui:clock", view: "scheduled", desktop: true },
  { id: "needs", label: "Needs you", group: "inbox", icon: "ui:inbox", view: "needs", desktop: true },
  { id: "account", label: "Account", group: "bottom", icon: "own:account", href: "#/settings/general", view: "settings" },
];

function renderIcon(spec, menuOpen) {
  const [kind, name] = spec.split(":");
  if (kind === "own") return (name === "menu" && menuOpen ? ICONS.close : ICONS[name])();
  if (kind === "ms") return html`<${MainSidNavIcon} name=${name} />`;
  return html`<${Icon} name=${name} size="md" />`;
}

const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function NavItem({ item, view, menuOpen, actions, dot }) {
  const active = !!item.view && item.view === view;
  const cls = `app-nav-item${active ? " active" : ""}`;
  const circle = html`<span class="app-nav-icon" aria-hidden="true">${renderIcon(item.icon, item.id === "menu" && menuOpen)}${dot && html`<span class="app-nav-dot"></span>`}</span>`;
  const common = { draggable: "false", class: cls, "aria-label": item.label, title: item.label, "data-desktop-only": item.desktop ? "" : undefined };
  if (!item.href) {
    const isMenu = item.id === "menu";
    return html`<button type="button" ...${common} disabled=${item.disabled || undefined} aria-current=${active ? "page" : undefined}
      aria-controls=${isMenu ? "dotg-mainsidnav-menu" : undefined} aria-haspopup=${isMenu ? "dialog" : undefined}
      aria-expanded=${isMenu ? menuOpen : undefined} onClick=${item.disabled ? undefined : actions[item.id]}>${circle}</button>`;
  }
  const act = actions[item.id];
  return html`<a ...${common} href=${item.href} aria-current=${active ? "page" : undefined}
    onClick=${act ? (e) => { if (!plainClick(e)) return; e.preventDefault(); act(); } : undefined}>${circle}</a>`;
}

export function AppNav({ view, menuOpen, actions, needs = 0 }) {
  const { rules } = useStore(scheduled);
  const dots = { needs: needs > 0, scheduled: rules.some((r) => r.needsAttention) };
  const draw = (item) => html`<${NavItem} key=${item.id} item=${item} view=${view} menuOpen=${menuOpen} actions=${actions} dot=${dots[item.id]} />`;
  const main = [];
  let last = "";
  for (const item of NAV_ITEMS.filter((i) => i.group !== "bottom")) {
    if (last && item.group !== last) main.push(html`<div key=${`d-${item.group}`} class="app-nav-divider" aria-hidden="true"></div>`);
    main.push(draw(item));
    last = item.group;
  }
  return html`<nav class="app-nav" aria-label="Main navigation">
    <div class="app-nav-spacer" aria-hidden="true"></div>
    <div class="app-nav-items">
      <div class="app-nav-group app-nav-primary">${main}</div>
      <div class="app-nav-group app-nav-bottom">${NAV_ITEMS.filter((i) => i.group === "bottom").map(draw)}</div>
    </div>
  </nav>`;
}

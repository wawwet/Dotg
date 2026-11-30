import { html } from "./ui.js";
import { useStore } from "../lib/store.js";
import { scheduled } from "../lib/scheduled.js";
import { NavIcon } from "./nav-icons.js";

/** Single source of truth for app navigation. One render function draws every item;
 *  CSS decides the shape: bottom bar (max-width 700px) or vertical 72px rail (wider).
 *  Groups: primary / tools / inbox are stacked in one centered column with dividers; "bottom" is pinned to the end.
 *  Items are placeholders for the structure: Explore and Account are expected to be removed later.
 *
 *  id: key in the `actions` prop; label: aria-label and tooltip; href: real link (omit for a button);
 *  view: app view that marks the item active; icon: key in nav-icons.js (the only icon source, never read from other files); desktop: true keeps the item out of the mobile bar (the bar stays 4 items);
 *  disabled: placeholder with no action. */
export const NAV_ITEMS = [
  { id: "menu", label: "Menu", group: "primary", icon: "menu" },
  { id: "chat", label: "Chat", group: "primary", icon: "chat", href: "#/chat" },
  { id: "explore", label: "Explore", group: "primary", icon: "explore", href: "#/studio", view: "studio" },
  { id: "files", label: "Files", group: "tools", icon: "files", view: "library", desktop: true },
  { id: "generations", label: "Generations", group: "tools", icon: "generations", desktop: true },
  { id: "skills", label: "Skills", group: "tools", icon: "skills", view: "apps", desktop: true },
  { id: "workflow", label: "Workflow", group: "tools", icon: "workflow", desktop: true },
  { id: "new-side-chat", label: "New side chat", group: "tools", icon: "new-side-chat", desktop: true, disabled: true },
  { id: "scheduled", label: "Scheduled", group: "inbox", icon: "clock", view: "scheduled", desktop: true },
  { id: "needs", label: "Needs you", group: "inbox", icon: "inbox", view: "needs", desktop: true },
  { id: "account", label: "Account", group: "bottom", icon: "account", href: "#/settings/general", view: "settings" },
];

const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function NavItem({ item, view, menuOpen, actions, dot }) {
  const active = !!item.view && item.view === view;
  const cls = `app-nav-item${active ? " active" : ""}`;
  const circle = html`<span class="app-nav-icon" aria-hidden="true"><${NavIcon} name=${item.id === "menu" && menuOpen ? "close" : item.icon} />${dot && html`<span class="app-nav-dot"></span>`}</span>`;
  const common = { draggable: "false", class: cls, "aria-label": item.label, title: item.label, "data-desktop-only": item.desktop ? "" : undefined };
  if (!item.href) {
    const isMenu = item.id === "menu";
    return html`<button type="button" ...${common} disabled=${item.disabled || undefined} aria-current=${active ? "page" : undefined}
      aria-controls=${isMenu ? "dotg-nav-panel" : undefined} aria-haspopup=${isMenu ? "dialog" : undefined}
      aria-expanded=${isMenu ? menuOpen : undefined} onClick=${item.disabled ? undefined : actions[item.id]}>${circle}</button>`;
  }
  const act = actions[item.id];
  return html`<a ...${common} href=${item.href} aria-current=${active ? "page" : undefined}
    onClick=${act ? (e) => { if (!plainClick(e)) return; e.preventDefault(); act(); } : undefined}>${circle}</a>`;
}

/** Mobile Menu panel: the items the bar has no room for (desktop: true), drawn with the same NavItem and icons. */
export function NavPanelItems({ view, actions, needs = 0 }) {
  const { rules } = useStore(scheduled);
  const dots = { needs: needs > 0, scheduled: rules.some((r) => r.needsAttention) };
  return html`<div class="app-nav-panel-items">${NAV_ITEMS.filter((i) => i.desktop).map((item) =>
    html`<${NavItem} key=${item.id} item=${item} view=${view} menuOpen=${false} actions=${actions} dot=${dots[item.id]} />`)}</div>`;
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

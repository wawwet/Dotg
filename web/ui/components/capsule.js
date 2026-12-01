import { html } from "./ui.js";
import { Icon } from "./ui.js";

/** Capsule: the bottom navigation pill (mobile only, CSS decides). Four entrances, icons only, one icon source
 *  (components/ui.js Icon, heroicons set). `views` lists the app views that mark an entrance as current; the indicator
 *  slides to the current one through --tab-i (see .capsule in css/shell.css). A view in no list shows no indicator. */
export const CAPSULE_ITEMS = [
  { id: "home", label: "Home", icon: "home", href: "#/home", views: ["home", "needs"] },
  { id: "chat", label: "Chat", icon: "chat", href: "#/chat", views: ["chat", "group", "app", "saved-session", "conversation"] },
  // Customize opens Extensions; Apps and the other Customize-area views keep it as the current entrance.
  { id: "customize", label: "Customize", icon: "sliders", href: "#/extensions", views: ["extensions", "apps", "templates", "template-preview", "preview", "new", "scheduled", "settings", "bot-settings"] },
  { id: "library", label: "Library", icon: "library", href: "#/library", views: ["library"] },
];

const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function Capsule({ view, actions }) {
  const current = CAPSULE_ITEMS.findIndex((item) => item.views.includes(view));
  return html`<nav class=${`capsule${current < 0 ? " capsule-idle" : ""}`} aria-label="Main navigation" style=${`--tab-i: ${Math.max(current, 0)}`}>
    <span class="capsule-indicator" aria-hidden="true"></span>
    ${CAPSULE_ITEMS.map((item, i) => html`<a key=${item.id} class="capsule-item" href=${item.href} draggable="false" aria-label=${item.label} title=${item.label}
      aria-current=${i === current ? "page" : undefined}
      onClick=${(e) => { if (!plainClick(e)) return; e.preventDefault(); actions[item.id](); }}><${Icon} name=${item.icon} size="xl" /></a>`)}
  </nav>`;
}

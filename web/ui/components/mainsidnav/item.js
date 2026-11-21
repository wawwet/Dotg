import { html } from "../ui.js";
import { MainSidNavIcon } from "./icons.js";

// A single Krea-reference row. The container query in mainsidnav.css
// changes presentation at 150px without swapping component instances.
export function MainSidNavItem({ item, onSelect, selected = false }) {
  const disabled = item.disabled || typeof onSelect !== "function";
  return html`<button type="button" class="mainsidnav-item" key=${item.id}
    data-mainsidnav-item=${item.id} title=${item.label}
    aria-label=${item.label} aria-current=${selected ? "page" : undefined}
    disabled=${disabled} onClick=${disabled ? undefined : () => onSelect(item.id)}>
    <${MainSidNavIcon} name=${item.id} />
    <span class="mainsidnav-sr-only">${item.label}</span>
    <span aria-hidden="true" class="mainsidnav-label">${item.label}</span>
    <span aria-hidden="true" class="mainsidnav-hint">${item.hint || "Open"}</span>
  </button>`;
}

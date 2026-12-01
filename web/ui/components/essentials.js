// Essentials section for Extensions: a row of icon entrances (Library, Skills, Templates) above Connectors.
// Display only for now - press behavior (popup) comes later by Ibrahim's call (2026-12-01), so no handlers here.
import { html, Icon } from "./ui.js";

const ESSENTIALS = [
  { id: "library", icon: "library", name: "Library", caption: "Files and folders" },
  { id: "skills", icon: "bulb", name: "Skills", caption: "Official skills" },
  { id: "templates", icon: "doc", name: "Templates", caption: "Pick a role, add it and start chatting." },
];

export function EssentialsSection() {
  return html`<section class="essentials-section">
    <h2 class="essentials-title">Essentials</h2>
    <div class="essentials-row" role="group" aria-label="Essentials">
      ${ESSENTIALS.map((item) => html`<button type="button" key=${item.id} class="essential" data-essential=${item.id}>
        <span class="essential-icon"><${Icon} name=${item.icon} size="lg" /></span>
        <span class="essential-name">${item.name}</span>
        <span class="essential-cap">${item.caption}</span>
      </button>`)}
    </div>
  </section>`;
}

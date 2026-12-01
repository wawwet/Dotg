// Essentials section for Extensions: Library, Skills and Templates as ConnectorRow rows above Connectors.
// Display only for now - press behavior (popup) comes later by Ibrahim's call (2026-12-01), so no actions here.
import { html, Icon } from "./ui.js";
import { ConnectorRow, ConnectorList } from "./connector.js";

const ESSENTIALS = [
  { id: "library", icon: "folder", name: "Library", caption: "Files and folders" },
  { id: "skills", icon: "library", name: "Skills", caption: "Official skills" },
  { id: "templates", icon: "doc", name: "Templates", caption: "Pick a role, add it and start chatting." },
];

export function EssentialsSection() {
  return html`<section class="essentials-section">
    <h2 class="essentials-title">Essentials</h2>
    <${ConnectorList} label="Essentials">
      ${ESSENTIALS.map((item) => html`<${ConnectorRow} key=${item.id}
        mark=${html`<${Icon} name=${item.icon} size="lg" />`}
        name=${item.name}
        description=${item.caption} />`)}
    <//>
  </section>`;
}

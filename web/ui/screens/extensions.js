// Extensions: its own screen (#/extensions). Tools row on top, Connectors below; skills, apps, pages and channels join later.
import { html } from "../components/ui.js";
import { ToolsSection } from "../components/tools.js";
import { ConnectorsSection } from "../components/connectors-section.js";

export function ExtensionsScreen() {
  return html`<section className="discover extensions" data-screen="extensions">
    <header className="discover-head"><h1>Extensions</h1></header>
    <${ToolsSection} />
    <${ConnectorsSection} />
  </section>`;
}

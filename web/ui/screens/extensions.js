// Extensions: its own screen (#/extensions). Essentials row on top, Connectors below; skills, apps, pages and channels join later.
import { html } from "../components/ui.js";
import { EssentialsSection } from "../components/essentials.js";
import { ConnectorsSection } from "../components/connectors-section.js";

export function ExtensionsScreen() {
  return html`<section class="discover extensions" data-screen="extensions">
    <header class="discover-head"><h1>Extensions</h1></header>
    <${EssentialsSection} />
    <${ConnectorsSection} />
  </section>`;
}

// Extensions: its own screen (#/extensions). Skills, apps, pages and channels will join later as one vertical list; for now only the screen and its name exist.
import { html } from "../components/ui.js";
import { ConnectorsSection } from "../components/connectors-section.js";

export function ExtensionsScreen() {
  return html`<section class="discover extensions" data-screen="extensions">
    <header class="discover-head"><h1>Extensions</h1></header>
    <${ConnectorsSection} />
  </section>`;
}

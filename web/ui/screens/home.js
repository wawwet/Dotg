// Home: an intentionally empty page. The previous content (discover hero + composer, examples carousel, catalog grids,
// template entry) was removed; new components get added here later. The route, the export and the screen hook stay.
import { html } from "../components/ui.js";

export function DiscoverScreen() {
  return html`<section class="discover" data-screen="discover"></section>`;
}

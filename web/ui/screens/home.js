// Home: shows the tilted-card cluster. Content comes from content/tilted-cards-content.js (placeholder), design lives in
// components/tilted-cards. No design values here. onPress is intentionally not passed: pressing a card does nothing.
import { html } from "../components/ui.js";
import { TiltedCards } from "../components/tilted-cards/index.js";
import { tiltedCards, tiltedCardsConfig } from "../content/tilted-cards-content.js";

export function DiscoverScreen() {
  return html`<section class="discover" data-screen="discover"><${TiltedCards} cards=${tiltedCards} config=${tiltedCardsConfig} /></section>`;
}

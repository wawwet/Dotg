// Home: the tilted-card cluster plus the real (open) Composer. Content comes from content/tilted-cards-content.js (placeholder),
// card design lives in components/tilted-cards, placement lives in css/home.css. No design values here.
// Sending uses the app's existing generateFromDiscover (opens Chat with the text); Home adds no send logic of its own.
import { useState } from "preact/hooks";
import { html } from "../components/ui.js";
import { TiltedCards } from "../components/tilted-cards/index.js";
import { Composer } from "../components/composer.js";
import { tiltedCards, tiltedCardsConfig } from "../content/tilted-cards-content.js";

export function DiscoverScreen({ bot, models, modelsError, reloadModels, defaultModel, onGenerate }) {
  const [text, setText] = useState("");
  return html`<section class="discover" data-screen="discover">
    <${TiltedCards} cards=${tiltedCards} config=${tiltedCardsConfig} />
    <!-- Future title slot: between the cards and Composer, using the Home title-gap token. -->
    <div class="home-composer">
      <${Composer} alwaysExpanded bot=${bot} models=${models} modelsError=${modelsError} reloadModels=${reloadModels} defaultModel=${defaultModel}
        text=${text} setText=${setText} label="Prompt" showPerm=${false} onSend=${() => onGenerate?.(text.trim())} />
    </div>
  </section>`;
}

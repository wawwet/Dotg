// Home: the tilted-card cluster, the display title, plus the real (open) Composer. Content comes from content/tilted-cards-content.js (placeholder),
// card design lives in components/tilted-cards, placement lives in css/home.css. No design values here.
// Sending uses the app's existing generateFromDiscover (opens Chat with the text); Home adds no send logic of its own.
import { useState } from "preact/hooks";
import { html } from "../components/ui.js";
import { TiltedCards } from "../components/tilted-cards/index.js";
import { Gallery } from "../components/gallery.js";
import { Composer } from "../components/composer.js";
import { HomeHeader } from "../components/home-header.js";
import { MakeItInLine } from "../components/make-it-in.js";
import { RecentSessions } from "../components/recent-sessions.js";
import { tiltedCards, tiltedCardsConfig } from "../content/tilted-cards-content.js";
import { homeGalleryPress } from "./home-gallery.js";

export function DiscoverScreen({ bot, models, modelsError, reloadModels, defaultModel, onGenerate, bots, onSession }) {
  const [text, setText] = useState("");
  // Pressing a card opens it in the shared Gallery lightbox; the wiring lives in home-gallery.js.
  const [view, setView] = useState(null);
  return html`<section class="discover" data-screen="discover">
    <${HomeHeader} />
    <${TiltedCards} cards=${tiltedCards} config=${tiltedCardsConfig} ...${homeGalleryPress(setView)} />
    <div class="home-composer">
      <h1 class="home-title">Make anything you can describe</h1>
      <${Composer} alwaysExpanded bot=${bot} models=${models} modelsError=${modelsError} reloadModels=${reloadModels} defaultModel=${defaultModel}
        text=${text} setText=${setText} label="Prompt" showPerm=${false} onSend=${() => onGenerate?.(text.trim())} />
      <${MakeItInLine} />
      <${RecentSessions} bots=${bots} onSession=${onSession} />
    </div>
    ${view && html`<${Gallery} items=${view.items} index=${view.index} onClose=${() => setView(null)} />`}
  </section>`;
}

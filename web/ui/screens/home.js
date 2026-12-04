import { useState } from "react";
import { html } from "../components/ui.js";
import { TiltedCards } from "../components/tilted-cards/index.js";
import { Gallery } from "../components/gallery.js";
import { Composer } from "../components/composer.js";
import { MakeItInLine } from "../components/make-it-in.js";
import { tiltedCards, tiltedCardsConfig } from "../content/tilted-cards-content.js";
import { homeGalleryPress } from "./home-gallery.js";

export function DiscoverScreen({ bot, models, modelsError, reloadModels, defaultModel, onGenerate, Hero }) {
  const [text, setText] = useState("");
  // Pressing a card opens it in the shared Gallery lightbox; the wiring lives in home-gallery.js.
  const [view, setView] = useState(null);
  return html`<section className="discover" data-screen="discover">
    <${Hero} title="Make something" accent="new" text="Chat with your bots, work with files, and turn an idea into a project.">
      <${Composer} alwaysExpanded bot=${bot} models=${models} modelsError=${modelsError} reloadModels=${reloadModels} defaultModel=${defaultModel}
        text=${text} setText=${setText} label="Prompt" showPerm=${false} onSend=${() => onGenerate?.(text.trim())} />
      <${MakeItInLine} />
    <//>
    <details className="hl-home-examples">
      <summary>See examples</summary>
      <${TiltedCards} cards=${tiltedCards} config=${tiltedCardsConfig} ...${homeGalleryPress(setView)} />
    </details>
    ${view && html`<${Gallery} items=${view.items} index=${view.index} onClose=${() => setView(null)} />`}
  </section>`;
}

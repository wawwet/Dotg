import { useState } from "preact/hooks";
import { html } from "../components/ui.js";
import { TiltedCards, tiltedCards, tiltedCardsConfig } from "/amb/vendor/hairline-live.mjs";
import { Gallery } from "../components/gallery.js";
import { Composer } from "../components/composer.js";
import { MakeItInLine } from "../components/make-it-in.js";
import { homeGalleryPress } from "./home-gallery.js";

export function DiscoverScreen({ bot, models, modelsError, reloadModels, defaultModel, onGenerate, Hero }) {
  const [text, setText] = useState("");
  // Pressing a card opens it in the shared Gallery lightbox; the wiring lives in home-gallery.js.
  const [view, setView] = useState(null);
  const examples = html`<${TiltedCards} cards=${tiltedCards} config=${tiltedCardsConfig} ...${homeGalleryPress(setView)} />`;
  return html`<section class="discover" data-screen="discover">
    <${Hero} title="Make something" accent="new" text="Chat with your bots, work with files, and turn an idea into a project." examples=${examples}>
      <${Composer} alwaysExpanded bot=${bot} models=${models} modelsError=${modelsError} reloadModels=${reloadModels} defaultModel=${defaultModel}
        text=${text} setText=${setText} label="Prompt" showPerm=${false} onSend=${() => onGenerate?.(text.trim())} />
      <${MakeItInLine} />
    <//>
    ${view && html`<${Gallery} items=${view.items} index=${view.index} onClose=${() => setView(null)} />`}
  </section>`;
}

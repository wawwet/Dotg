import { useState, type ComponentType } from "react";
import { TiltedCards } from "../components/tilted-cards";
import { tiltedCards, tiltedCardsConfig } from "../components/tilted-cards/content";
import { HomeHero } from "../live/layout";

const playable = tiltedCards.filter((card) => !card.decorative);
const galleryItems = playable.map(({ media, label, ratio: [width, height] }) => ({
  type: "video" as const,
  src: media.mp4,
  poster: media.poster,
  thumb: media.poster,
  caption: label,
  width,
  height,
}));

type ComposerProps = {
  alwaysExpanded: boolean;
  bot?: unknown;
  models?: unknown;
  modelsError?: unknown;
  reloadModels?: () => void;
  defaultModel: string;
  text: string;
  setText: (text: string) => void;
  label: string;
  showPerm: boolean;
  onSend: () => void;
};

type HomePageProps = Pick<ComposerProps, "bot" | "models" | "modelsError" | "reloadModels" | "defaultModel"> & {
  onGenerate?: (text: string) => void;
  Composer: ComponentType<ComposerProps>;
  Gallery: ComponentType<{ items: typeof galleryItems; index: number; onClose: () => void }>;
};

// Home-only links. No prompt is passed to either service.
const ChatGPTIcon = () => (<svg viewBox="180 180 356 356" fill="none" aria-hidden="true" className="home-orline-icon" focusable="false"><path fill="currentColor" d="M508.749 317.399c8.028-30.085.242-63.515-23.36-87.117-23.601-23.601-57.029-31.387-87.116-23.359-22.042-21.995-54.883-31.967-87.125-23.327-32.242 8.638-55.698 33.696-63.788 63.765-30.069 8.09-55.127 31.549-63.765 63.788-8.638 32.242 1.332 65.083 23.329 87.125-8.028 30.085-.241 63.515 23.36 87.117 23.601 23.601 57.029 31.388 87.117 23.359 22.041 21.995 54.885 31.967 87.124 23.329 32.242-8.638 55.698-33.695 63.788-63.764 30.07-8.091 55.127-31.549 63.765-63.789s-1.331-65.083-23.329-87.124zm-37.85-72.623c15.993 15.994 22.589 37.825 19.788 58.636l-75.11-43.366a10.23 10.23 0 0 0-10.232 0l-87.944 50.774v-33.294a6.59 6.59 0 0 1 3.275-5.689l66.968-38.663c26.534-14.821 60.702-10.951 83.257 11.602zm-113.062 66.368 40.438 23.347v46.694l-40.438 23.347-40.439-23.347v-46.694zm-93.061-41.451c.431-30.388 20.868-58.044 51.677-66.3 21.847-5.853 44.052-.649 60.674 12.18l-75.113 43.364a10.23 10.23 0 0 0-5.116 8.861v101.548l-28.833-16.647a6.59 6.59 0 0 1-3.289-5.682v-77.326zm-61.385 46.761c5.853-21.846 21.463-38.476 40.885-46.455v86.731c0 3.654 1.95 7.033 5.116 8.861l87.945 50.774-28.834 16.648a6.59 6.59 0 0 1-6.564.007l-66.968-38.663c-26.103-15.568-39.833-47.096-31.58-77.903M244.775 470.9c-15.994-15.994-22.589-37.825-19.789-58.636l75.11 43.366a10.24 10.24 0 0 0 10.232 0l87.945-50.774v33.293a6.59 6.59 0 0 1-3.276 5.69l-66.968 38.663c-26.534 14.82-60.702 10.95-83.257-11.602zm206.122-24.918c-.431 30.389-20.868 58.045-51.677 66.301-21.847 5.853-44.052.649-60.673-12.181l75.112-43.364a10.23 10.23 0 0 0 5.116-8.861V346.329l28.834 16.648a6.59 6.59 0 0 1 3.288 5.682v77.326zm61.385-46.761c-5.853 21.847-21.463 38.476-40.885 46.455v-86.73a10.23 10.23 0 0 0-5.116-8.861l-87.945-50.774 28.834-16.648a6.59 6.59 0 0 1 6.564-.008l66.968 38.663c26.103 15.569 39.834 47.097 31.58 77.903"></path></svg>);
const ClaudeIcon = () => (<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="home-orline-icon" focusable="false"><path fill="#d97757" d="m4.714 15.956 4.718-2.648.079-.23-.08-.128h-.23l-.79-.048-2.695-.073-2.337-.097-2.265-.122-.57-.121-.535-.704.055-.353.48-.321.685.06 1.518.104 2.277.157 1.651.098 2.447.255h.389l.054-.158-.133-.097-.103-.098-2.356-1.596-2.55-1.688-1.336-.972-.722-.491L2 6.223l-.158-1.008.656-.722.88.06.224.061.893.686 1.906 1.476 2.49 1.833.364.304.146-.104.018-.072-.164-.274-1.354-2.446-1.445-2.49-.644-1.032-.17-.619a3 3 0 0 1-.103-.729L6.287.133 6.7 0l.995.134.42.364.619 1.415L9.735 4.14l1.555 3.03.455.898.243.832.09.255h.159V9.01l.127-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.583.28.48.685-.067.444-.286 1.851-.558 2.903-.365 1.942h.213l.243-.242.983-1.306 1.652-2.064.728-.82.85-.904.547-.431h1.032l.759 1.129-.34 1.166-1.063 1.347-.88 1.142-1.263 1.7-.79 1.36.074.11.188-.02 2.853-.606 1.542-.28 1.84-.315.832.388.09.395-.327.807-1.967.486-2.307.462-3.436.813-.043.03.049.061 1.548.146.662.036h1.62l3.018.225.79.522.473.638-.08.485-1.213.62-1.64-.389-3.825-.91-1.31-.329h-.183v.11l1.093 1.068 2.003 1.81 2.508 2.33.127.578-.321.455-.34-.049-2.204-1.657-.85-.747-1.925-1.62h-.127v.17l.443.649 2.343 3.521.122 1.08-.17.353-.607.213-.668-.122-1.372-1.924-1.415-2.168-1.141-1.943-.14.08-.674 7.254-.316.37-.728.28-.607-.461-.322-.747.322-1.476.388-1.924.316-1.53.285-1.9.17-.632-.012-.042-.14.018-1.432 1.967-2.18 2.945-1.724 1.845-.413.164-.716-.37.066-.662.401-.589 2.386-3.036 1.439-1.882.929-1.086-.006-.158h-.055L4.138 18.56l-1.13.146-.485-.456.06-.746.231-.243 1.907-1.312Z"></path></svg>);

function MakeItInLine() {
  return (<div className="home-orline">
    <p className="home-orline-text" dir="ltr">
      <span>or make it in</span>
      <a className="home-orline-link" href="https://chatgpt.com/" target="_blank" rel="noopener"><ChatGPTIcon />ChatGPT</a>
      <span aria-hidden="true">·</span>
      <a className="home-orline-link" href="https://claude.ai/" target="_blank" rel="noopener"><ClaudeIcon />Claude</a>
    </p>
  </div>);
}

export function HomePage({
  bot, models, modelsError, reloadModels, defaultModel, onGenerate,
  Composer, Gallery,
}: HomePageProps) {
  const [text, setText] = useState("");
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const examples = <TiltedCards cards={tiltedCards} config={tiltedCardsConfig}
    onPress={(card) => setGalleryIndex(playable.findIndex((item) => item.id === card.id))} />;

  return (
    <section className="discover" data-screen="discover">
      <HomeHero title="Make something" accent="new"
        text="Chat with your bots, work with files, and turn an idea into a project." examples={examples}>
        <Composer alwaysExpanded bot={bot} models={models} modelsError={modelsError}
          reloadModels={reloadModels} defaultModel={defaultModel} text={text} setText={setText}
          label="Prompt" showPerm={false} onSend={() => onGenerate?.(text.trim())} />
        <MakeItInLine />
      </HomeHero>
      {galleryIndex !== null && <Gallery items={galleryItems} index={galleryIndex} onClose={() => setGalleryIndex(null)} />}
    </section>
  );
}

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
  MakeItInLine: ComponentType;
  Gallery: ComponentType<{ items: typeof galleryItems; index: number; onClose: () => void }>;
};

export function HomePage({
  bot, models, modelsError, reloadModels, defaultModel, onGenerate,
  Composer, MakeItInLine, Gallery,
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

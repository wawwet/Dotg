// PLACEHOLDER (temporary): the five cards below are the reference content from cardboard.ai (prompt-hero), copied verbatim as a
// stand-in. Their videos belong to Cardboard. Replace this file's cards and the files in ui/assets/tilted-cards/ with
// Dotg's own content before any release.
//
// This file is the single source of the tilted-card data: videos, ratios, tilt angles, positions, labels, opacity and timing.
// components/tilted-cards/ reads everything from here and holds no content numbers. Adding or removing a card = editing this file only.
//
// Units: mobile.{width,height,left,top} are plain numbers, each multiplied by the scale s = min(1px, 0.2488cqw). `left` is an offset from
// the stage's horizontal centre; `top` is the card CENTRE measured from the stage top (cards are centred on their point, so a negative
// top reaches above the stage). desktop.{width,height,top} are px; desktop.left is a CSS length measured from the left edge of the
// stage (max 1440px wide, centred). The reference used 720px + N vw on a full-width page; here that is 50cqw + N cqw so the
// cluster follows the stage width instead of the window (the app has a sidebar). At a 1440px stage the values are identical. tilt is in degrees (physical, it does not flip in RTL).
import type { TiltedCard, TiltedCardsConfig } from "./index";

const asset = (file: string) => `/amb/static/assets/placeholder-tilted-cards/${file}`;
const media = (name: string, poster = `${name}-poster.jpg`) => ({ webm: asset(`${name}.webm`), mp4: asset(`${name}.mp4`), poster: asset(poster) });

export const tiltedCardsConfig: TiltedCardsConfig = {
  concurrent: 2,          // how many of the interactive cards play at once; the others hold a frame
  rotateMs: 4000,         // the playing pair moves one card along every rotateMs
  longPressMs: 450,       // touch: hold this long to show the label
  ariaLabelPrefix: "Play with sound: ",
};

export const tiltedCards: readonly TiltedCard[] = [
  {
    id: "product-ad", label: "Product Ad", ratio: [16, 9], tilt: -7.164,
    opacity: { mobile: 0.9, desktop: 0.8 },
    mobile: { width: 120.889, height: 68, left: -112.659, top: -66 },
    desktop: { width: 200, height: 112.5, left: "max(148.332px, calc(50cqw + -39.6992cqw))", top: 125.163 },
    media: media("hero-shoe"), placeholder: true, source: "cardboard.ai",
  },
  {
    id: "keyframed-portal", label: "Keyframed Portal", ratio: [4, 3], tilt: 7.75,
    opacity: { mobile: 0.9, desktop: 0.8 },
    mobile: { width: 90.667, height: 68, left: 127.769, top: -68 },
    desktop: { width: 208, height: 156, left: "min(1270.847px, calc(50cqw + 38.2533cqw))", top: 281.999 },
    media: media("key-framed-portal"), placeholder: true, source: "cardboard.ai",
  },
  {
    id: "paper-collage", label: "Paper Collage", ratio: [9, 16], tilt: -7.447,
    opacity: { mobile: 0.9, desktop: 0.8 },
    mobile: { width: 38.25, height: 68, left: 49.311, top: -64 },
    desktop: { width: 104, height: 184.889, left: "min(1253.883px, calc(50cqw + 37.0752cqw))", top: 5 },
    media: media("hero-collage"), placeholder: true, source: "cardboard.ai",
  },
  {
    id: "talking-head", label: "Talking Head", ratio: [4, 5], tilt: 7.429,
    opacity: { mobile: 0.9, desktop: 0.8 },
    mobile: { width: 54.4, height: 68, left: -11.014, top: -70 },
    desktop: { width: 124, height: 155, left: "max(258.435px, calc(50cqw + -32.0531cqw))", top: 344.333 },
    media: media("hero-talking"), placeholder: true, source: "cardboard.ai",
  },
  {
    // Decorative: desktop only, not a button, always playing.
    id: "invisible-glass", label: "Invisible Glass", ratio: [96, 170], tilt: -19.364,
    desktopOnly: true, decorative: true,
    opacity: { mobile: 0, desktop: 0.6 },
    mobile: null,
    desktop: { width: 96, height: 170, left: "max(328.903px, calc(50cqw + -27.1595cqw))", top: -24 },
    media: media("invisible-glass-v2"), placeholder: true, source: "cardboard.ai",
  },
];

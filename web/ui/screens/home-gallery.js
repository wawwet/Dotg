// Gallery wiring for Home: converts the non-decorative placeholder cards to Gallery items and binds the card
// press handler, so screens/home.js passes content only and holds no numbers and no handler names.
// Item shape follows the shared Gallery component (components/gallery.js).
import { tiltedCards } from "../content/tilted-cards-content.js";

const live = tiltedCards.filter((c) => !c.decorative);

export const homeGalleryItems = live.map((c) => ({
  type: "video",
  src: c.media.mp4,
  poster: c.media.poster,
  thumb: c.media.poster,
  caption: c.label,
  width: c.ratio[0],
  height: c.ratio[1],
}));

// Spread the result into TiltedCards props. TiltedCards calls the handler with the pressed card;
// open receives the items and the pressed card's index among the non-decorative cards.
export const homeGalleryPress = (open) => ({
  onPress: (card) => open({ items: homeGalleryItems, index: live.findIndex((c) => c.id === card.id) }),
});

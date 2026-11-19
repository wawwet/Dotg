/** Site mirror of all 25 SVG bot shapes in web/ui/components/bot-shapes.js.
 * Keep this pure-TS copy synchronized; no legacy WebP or AVIF sprites. Optional viewBox preserves custom character proportions.
 */
export const CHAR_KEYS = ["soft-mochi", "soft-pebble", "soft-pudding", "soft-bean", "soft-puff", "soft-bloom"] as const;
export type CharKey = (typeof CHAR_KEYS)[number];
export const BOT_CHARS = {
  "soft-mochi": { name: "Mochi", about: "A gentle, softly rounded friend.", color: "#E8A2BF", path: "M13 54 C11 34 27 19 47 17 C68 15 87 29 89 49 C92 70 78 86 55 87 C32 89 15 78 13 54 Z", eyeY: 51 },
  "soft-pebble": { name: "Pebble", about: "Smooth as a polished little stone.", color: "#B1A0E9", path: "M12 52 C9 34 27 18 49 16 C72 13 88 28 90 48 C93 68 78 85 56 87 C33 91 15 76 12 52 Z", eyeY: 51 },
  "soft-pudding": { name: "Pudding", about: "A fluffy, wobbly little pudding.", color: "#F4C284", path: "M19 37 C19 22 32 17 50 17 C69 17 81 22 81 37 C81 50 87 65 81 75 C75 86 27 87 19 75 C13 65 19 51 19 37 Z", eyeY: 51 },
  "soft-bean": { name: "Bean", about: "Small, curious and wonderfully lopsided.", color: "#96CDB5", path: "M39 12 C59 7 83 22 87 41 C90 55 80 63 72 67 C65 72 73 85 54 89 C34 94 13 77 12 56 C11 38 22 17 39 12 Z", eyeY: 49 },
  "soft-puff": { name: "Puff", about: "A cloudlike puff with gentle curves.", color: "#93BCEB", path: "M16 50 C4 38 17 22 33 27 C36 9 62 7 69 24 C86 16 98 37 87 51 C99 67 83 82 69 78 C61 94 38 92 32 79 C15 83 7 65 16 50 Z", eyeY: 51 },
  "soft-bloom": { name: "Bloom", about: "A softly blooming eight-petal companion.", color: "#B5A1EF", path: "M50 22 C37 3 20 13 26 32 C6 25 5 47 22 54 C7 67 23 89 39 77 C45 97 67 91 69 76 C86 86 99 66 82 54 C99 39 84 21 67 30 C67 13 57 11 50 22 Z", eyeY: 51 },
  "soft-jelly": { name: "Jelly", about: "A floaty jelly with a wavy hem.", color: "#8ACFD0", path: "M13 53 C13 31 29 16 50 16 C73 16 87 32 87 53 C87 73 85 83 75 83 C66 83 67 75 59 80 C48 88 43 76 34 82 C20 90 13 77 13 53 Z", eyeY: 49 },
  "soft-bun": { name: "Bun", about: "A warm and squishy rounded bun.", color: "#E8AED2", path: "M14 61 C14 38 25 24 42 22 C63 19 81 30 87 51 C92 70 78 85 56 87 C33 89 14 81 14 61 Z", eyeY: 54 },
  "soft-dew": { name: "Dew", about: "A pearly, teardrop-shaped friend.", color: "#8AC4EF", path: "M50 10 C59 30 85 45 85 65 C85 84 69 91 50 91 C31 91 15 84 15 65 C15 45 41 30 50 10 Z", eyeY: 65 },
  "soft-cloud": { name: "Cloud", about: "A dreamy cloud with softly pillowed edges.", color: "#C2ADEB", path: "M14 59 C7 45 18 32 32 34 C35 15 56 9 68 25 C87 19 96 40 86 52 C98 68 85 82 70 79 C51 85 33 80 26 81 C16 80 10 70 14 59 Z", eyeY: 52 },
  "soft-bloop": { name: "Bloop", about: "A playful, flowing little blob.", color: "#F0AF9A", path: "M18 31 C26 11 45 18 56 12 C75 6 89 27 84 43 C95 57 84 80 68 82 C54 94 30 87 24 73 C9 68 7 45 18 31 Z", eyeY: 50 },
  "soft-cushion": { name: "Cushion", about: "A soft square that loves to stretch.", color: "#A6C9A1", path: "M28 19 C42 21 57 21 72 19 C85 17 84 33 82 49 C80 64 89 83 71 81 C57 79 42 79 29 83 C13 87 19 65 17 50 C15 34 13 17 28 19 Z", eyeY: 50 },
  "soft-flora": { name: "Flora", about: "A cheerful flower of rounded petals.", color: "#F0AFC2", path: "M50 20 C42 10 29 13 29 28 C16 21 8 33 19 44 C4 49 9 65 24 65 C18 80 31 89 43 78 C50 94 66 88 67 75 C81 84 94 70 82 58 C97 45 85 31 71 36 C74 20 60 12 50 20 Z", eyeY: 51 },
  "soft-orbit": { name: "Orbit", about: "A tiny planet made of smooth curves.", color: "#B2ADF2", path: "M50 17 C72 17 89 33 89 52 C89 72 71 87 50 87 C29 87 11 72 11 52 C11 33 28 17 50 17 Z", eyeY: 51 },
  "soft-squish": { name: "Squish", about: "A wide and delightfully squishy pal.", color: "#EFC48E", path: "M12 56 C11 42 30 34 50 34 C72 34 90 42 90 56 C90 74 74 83 51 83 C27 83 11 74 12 56 Z", eyeY: 56 },
  "soft-dream": { name: "Dream", about: "An airy daydream in a puffy silhouette.", color: "#9BB8E6", path: "M19 39 C14 23 32 18 41 24 C48 11 66 16 69 28 C85 22 96 39 84 51 C96 65 80 81 67 75 C52 90 31 84 27 73 C13 76 8 59 19 49 C15 46 17 43 19 39 Z", eyeY: 51 },
  "soft-dumpling": { name: "Dumpling", about: "A plump, cozy little dumpling.", color: "#F0B8A6", path: "M10 63 C15 43 29 22 50 22 C72 22 86 43 91 63 C94 79 77 86 50 86 C23 86 7 79 10 63 Z", eyeY: 59 },
  "soft-wobble": { name: "Wobble", about: "A gently wobbling organic shape.", color: "#A3D2CA", path: "M19 25 C31 11 43 20 54 16 C76 9 87 29 82 44 C95 61 80 73 75 81 C59 94 47 80 35 84 C14 88 10 68 16 56 C7 44 11 34 19 25 Z", eyeY: 51 },
  "soft-petal": { name: "Petal", about: "A soft, symmetrical flower petal.", color: "#E4A6DA", path: "M50 11 C60 11 70 25 72 39 C87 41 94 53 87 67 C79 84 63 89 50 90 C37 89 21 84 13 67 C6 53 13 41 28 39 C30 25 40 11 50 11 Z", eyeY: 56 },
  "soft-nova": { name: "Nova", about: "A friendly star with rounded points.", color: "#EDB778", path: "M50 13 C59 13 62 31 68 34 C75 38 89 34 89 49 C89 63 74 62 68 68 C62 74 63 89 50 89 C37 89 38 74 32 68 C26 62 11 63 11 49 C11 34 25 38 32 34 C38 31 41 13 50 13 Z", eyeY: 51 },
  "soft-mallow": { name: "Mallow", about: "A marshmallow with a soft uneven outline.", color: "#ACB8F1", path: "M19 23 C26 14 37 20 50 20 C64 20 77 14 82 25 C88 37 83 48 84 59 C86 77 77 85 63 83 C51 81 38 86 27 83 C13 80 16 66 17 55 C18 43 12 34 19 23 Z", eyeY: 51 },
  "soft-bubble": { name: "Bubble", about: "A little floating chat bubble.", color: "#9FD9BF", path: "M50 11 C73 11 89 26 89 47 C89 67 75 80 60 82 C47 85 42 93 31 94 C34 87 33 81 24 75 C14 68 10 57 11 47 C11 26 27 11 50 11 Z", eyeY: 48 },
  "soft-noodle": { name: "Noodle", about: "A twisty, smooth and playful shape.", color: "#E9A8BB", path: "M13 49 C9 37 24 21 37 27 C49 34 54 15 70 23 C88 32 81 46 88 57 C98 74 77 87 63 78 C48 69 40 89 25 80 C10 73 19 59 13 49 Z", eyeY: 53 },
  "soft-pearl": { name: "Pearl", about: "A perfectly smooth and gentle pearl.", color: "#C4B5F0", path: "M50 12 C72 12 88 29 88 50 C88 72 72 88 50 88 C28 88 12 72 12 50 C12 28 29 12 50 12 Z", eyeY: 50 },
  "soft-ibrim": {"name":"ibrim","about":"White ghost with an asymmetric silhouette and expressive eyes.","color":"#FFFFFF","path":"M93.50,27.20 C91.27,26.40 88.93,25.75 86.50,25.40 C84.07,25.05 81.30,25.00 78.90,25.10 C76.50,25.20 74.12,25.57 72.10,26.00 C70.08,26.43 68.80,26.80 66.80,27.70 C64.80,28.60 61.98,30.13 60.10,31.40 C58.22,32.67 57.12,33.58 55.50,35.30 C53.88,37.02 51.77,39.58 50.40,41.70 C49.03,43.82 48.32,45.15 47.30,48.00 C46.28,50.85 45.33,52.98 44.30,58.80 C43.27,64.62 42.68,76.52 41.10,82.90 C39.52,89.28 35.92,94.00 34.80,97.10 C33.68,100.20 34.30,100.23 34.40,101.50 C34.50,102.77 34.63,103.75 35.40,104.70 C36.17,105.65 37.53,106.77 39.00,107.20 C40.47,107.63 42.30,107.52 44.20,107.30 C46.10,107.08 50.16,105.60 50.40,105.90 C50.64,106.20 48.72,110.18 48.40,112.60 C48.08,115.02 48.03,118.33 48.50,120.40 C48.97,122.47 50.05,123.80 51.20,125.00 C52.35,126.20 54.05,127.03 55.40,127.60 C56.75,128.17 57.25,128.40 59.30,128.40 C61.35,128.40 65.30,128.15 67.70,127.60 C70.10,127.05 71.82,126.12 73.70,125.10 C75.58,124.08 77.93,122.07 79.00,121.50 C80.07,120.93 79.57,120.98 80.10,121.70 C80.63,122.42 81.27,124.72 82.20,125.80 C83.13,126.88 84.55,127.73 85.70,128.20 C86.85,128.67 87.75,128.70 89.10,128.60 C90.45,128.50 91.97,128.37 93.80,127.60 C95.63,126.83 98.08,125.50 100.10,124.00 C102.12,122.50 104.17,120.63 105.90,118.60 C107.63,116.57 109.13,114.25 110.50,111.80 C111.87,109.35 112.90,107.23 114.10,103.90 C115.30,100.57 116.82,96.05 117.70,91.80 C118.58,87.55 119.20,83.12 119.40,78.40 C119.60,73.68 119.28,67.62 118.90,63.50 C118.52,59.38 118.00,56.85 117.10,53.70 C116.20,50.55 115.00,47.40 113.50,44.60 C112.00,41.80 110.37,39.30 108.10,36.90 C105.83,34.50 102.33,31.82 99.90,30.20 C97.47,28.58 95.73,28.00 93.50,27.20 Z","eyeY":37.89916,"eyes":[[54.11765,37.89916],[68.9916,37.89916]],"eyeRadius":4.12,"eyeStretch":1.63,"eyeColor":"#050505","viewBox":"24 17 106 119"},
} as const;
/** Demonstration roles are examples, not character permissions or identities. */
export const CHAR_PERSONA = {
  "soft-mochi": "pair",
  "soft-pebble": "editor",
  "soft-pudding": "secretary",
  "soft-bean": "german",
  "soft-puff": "home",
  "soft-bloom": "expenses",
} as const satisfies Record<CharKey,string>;
export type PersonaKey = (typeof CHAR_PERSONA)[CharKey];

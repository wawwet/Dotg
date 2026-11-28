// Standalone fixture fallback. The Framer host supplies its own admitted URLs.
window.CODRAW_ASSETS ??= {
  "r:1111111111111111111111111111111111111111": "../city.png",
  "r:2222222222222222222222222222222222222222": "../signal.webm"
};

window.CODRAW_PARAMETERS ??= {
  tint: "#43c9d7",
  light: 2.5,
  orbit: 1,
  showSignal: true,
  caption: "ORBITAL CITY / 07"
};

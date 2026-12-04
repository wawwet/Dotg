// Wiring test (not production): renders the real DiscoverScreen so a press on a Home tilted card
// can be verified to open the shared Gallery lightbox. Props are stubs; only the cards matter here.
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import htm from "htm";
import { DiscoverScreen } from "../../screens/home.js";
import { HomeHero } from "dotg/ui";

const html = htm.bind(h);
window.addEventListener("error", (e) => { (window.__errs = window.__errs || []).push(String(e.message)); });
createRoot(document.getElementById("app")).render(html`<${DiscoverScreen} Hero=${HomeHero} bot=${null} models=${[]} bots=${[]} defaultModel=${null} onGenerate=${() => {}} onSession=${() => {}} reloadModels=${() => {}} />`);

// Wiring test (not production): renders the real DiscoverScreen so a press on a Home tilted card
// can be verified to open the shared Gallery lightbox. Props are stubs; only the cards matter here.
import { h, render } from "../../lib/react.js";
import htm from "htm";
import { DiscoverScreen } from "../../screens/home.js";

const html = htm.bind(h);
window.addEventListener("error", (e) => { (window.__errs = window.__errs || []).push(String(e.message)); });
render(
  html`<${DiscoverScreen} bot=${null} models=${[]} bots=${[]} defaultModel=${null} onGenerate=${() => {}} onSession=${() => {}} reloadModels=${() => {}} />`,
  document.getElementById("app"),
);

// Home header: the Dotg logo (Ibrim's drawing, shipped as-is) and the name, one link back to Home.
// First item of .discover, in normal page flow. Design values live in design/tokens/home.css.
import { html } from "./ui.js";

const logo = new URL("../assets/dotg-logo.png", import.meta.url).href;

export function HomeHeader() {
  return html`<a class="home-header" href="#/home">
    <img class="home-header-logo" src=${logo} alt="" width="985" height="870" dir="ltr" draggable="false" />
    <span class="home-header-name">Dotg</span>
  </a>`;
}

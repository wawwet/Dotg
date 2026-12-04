// Gallery 手工测试页（不进生产）：一排卡片，点开共享灯箱。资源是本目录 assets/ 下生成的本地文件。
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import htm from "htm";
import { Gallery } from "../../components/gallery.js";

const html = htm.bind(h);
const A = "./assets";
const ITEMS = [
  { type: "video", src: `${A}/v16x9.mp4`, poster: `${A}/p16x9.jpg`, thumb: `${A}/p16x9.jpg`, caption: "Mountain pass drive at dusk", width: 1280, height: 720 },
  { type: "image", src: `${A}/img4x3.jpg`, thumb: `${A}/img4x3.jpg`, caption: "Studio still life, soft key light", width: 960, height: 720 },
  { type: "image", src: `${A}/img9x16.jpg`, thumb: `${A}/img9x16.jpg`, caption: "Tower facade against a clear sky", width: 540, height: 960 },
  { type: "video", src: `${A}/v4x3.mp4`, poster: `${A}/p4x3.jpg`, thumb: `${A}/p4x3.jpg`, caption: "Workbench timelapse", width: 960, height: 720 },
];

function App() {
  const [view, setView] = useState(null);
  return html`<div className="grid">
    ${ITEMS.map((it, i) => html`<button key=${i} className="card" onClick=${() => setView({ items: ITEMS, index: i })} aria-label=${it.caption}>
      <img src=${it.thumb} alt=${it.caption} />
    </button>`)}
    ${view && html`<${Gallery} items=${view.items} index=${view.index} onClose=${() => setView(null)} />`}
  </div>`;
}
createRoot(document.getElementById("app")).render(html`<${App} />`);

// Studio's static HEX advertisement. DOM follows the supplied Krea 3 .hex,
// .head, .controls, .prompt, .swatches, .track and .card structure directly.
// Images and ratios come only from the supplied HTML, never generated.
import { useState } from "preact/hooks";
import { html } from "./ui.js";
import { studioHexColors, studioHexPhotos } from "../lib/studio-hex-data.js";

export function StudioHexShowcase() {
  const [selected, setSelected] = useState("sand");
  // Only Sunflower and Sand photo pairs were supplied; retain the last
  // available photo set for the other four swatches, without claiming results.
  const [preview, setPreview] = useState("sand");
  const color = studioHexColors.find((item) => item.id === selected) || studioHexColors[3];
  const choose = (id) => {
    setSelected(id);
    if (id === "sunflower" || id === "sand") setPreview(id);
  };
  const keyColor = (event, index) => {
    const count = studioHexColors.length;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % count
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + count - 1) % count
      : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    choose(studioHexColors[next].id);
    event.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[next]?.focus();
  };

  return html`<section id="studio-hex-showcase" class="hex studio-hex" aria-labelledby="k3-hex-heading"
    data-slot="studio-hex-ad" style=${{ "--hex": color.hex || "var(--studio-hex-ink)" }}>
    <div class="head k3-grid k3-head">
      <h2 id="k3-hex-heading" class="k3-title">
        Prompt in <span class="dim tabular-nums">${color.hex || "Original"}</span><br />
        Get that <span class="exact">exact color</span>
      </h2>
      <p class="k3-sub">Name a hex code and Krea 3 matches it on the product,
        and only on the product. Pick a swatch.</p>
    </div>
    <div class="controls">
      <div class="prompt" aria-live="polite">
        <span class="prompt-dot" aria-hidden="true"></span>
        <span class="prompt-text">
          <span class="ghost" aria-hidden="true">Original photo</span>
          <span class="ghost" aria-hidden="true">Make it
            <span class="code tabular-nums">
              ${studioHexColors.filter((item) => item.hex).map((item) => html`<span key=${item.id}>${item.hex}</span>`)}
            </span>
          </span>
          <span key=${color.id} class="active-prompt">
            ${color.hex ? html`Make it <span class="code tabular-nums"><span class="typed">${color.hex}<span class="caret"></span></span></span>`
              : "Original photo"}
          </span>
        </span>
      </div>
      <div class="swatches" role="radiogroup" aria-label="Color">
        ${studioHexColors.map((item, i) => html`<button key=${item.id} type="button" role="radio"
          aria-checked=${item.id === selected}
          aria-label=${item.hex ? item.label + " " + item.hex : "Original"}
          class=${"swatch" + (!item.hex ? " multi" : "") + (item.id === selected ? " on" : "")}
          style=${{ "--c": item.hex || "transparent" }}
          tabIndex=${item.id === selected ? 0 : -1}
          onClick=${() => choose(item.id)} onKeyDown=${(event) => keyColor(event, i)}>
          <span class="chip" aria-hidden="true"></span>
          <span class="label">${item.label}</span>
        </button>`)}
      </div>
    </div>
    <div class="track" style=${{ "--first-ratio": studioHexPhotos[0].width / studioHexPhotos[0].height }}>
      ${studioHexPhotos.map((item) => html`<figure key=${item.id} class="card" style=${{ "--ratio": item.width / item.height }}>
        <div class="frame" style=${{ aspectRatio: item.ratio }}>
          <img src=${item.photos.sunflower} alt=${preview === "sunflower" ? item.name + " in Sunflower, #FFC12E" : ""}
            draggable="false" loading="lazy" decoding="async" />
          <img src=${item.photos.sand} alt=${preview === "sand" ? item.name + " in Sand, #D9C3A3" : ""}
            class=${preview === "sand" ? "on" : ""}
            draggable="false" loading="lazy" decoding="async" />
          <span class="edge" aria-hidden="true" key=${preview}
            style=${{ "--delay": item.delay + "ms" }}></span>
        </div>
        <figcaption><span class="name">${item.name}</span></figcaption>
      </figure>`)}
    </div>
    <span class="studio-hex-sr" role="status">
      ${selected !== preview ? "No corresponding photo set was supplied for " + color.label + "; the gallery shows the last available sample." : ""}
    </span>
  </section>`;
}

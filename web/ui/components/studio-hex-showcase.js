// A standalone, static Krea 3-inspired advertisement in Studio.
// No upload, Composer, agent, or image-generation logic belongs here.
import { useState } from "preact/hooks";
import { html } from "./ui.js";
import { studioHexColors, studioHexPhotos } from "../lib/studio-hex-data.js";

export function StudioHexShowcase() {
  const [selected, setSelected] = useState("sand");
  const [availablePreview, setAvailablePreview] = useState("sand");
  const swatch = studioHexColors.find((x) => x.id === selected) || studioHexColors[3];
  const hasPhotos = selected === "sunflower" || selected === "sand";

  const choose = (id) => {
    setSelected(id);
    if (id === "sunflower" || id === "sand") setAvailablePreview(id);
  };
  const onSwatchKeyDown = (event, index) => {
    const count = studioHexColors.length;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % count
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + count - 1) % count
      : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
    if (next === -1) return;
    event.preventDefault();
    choose(studioHexColors[next].id);
    event.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[next]?.focus();
  };

  return html`<section id="studio-hex-showcase" class="studio-hex" aria-labelledby="studio-hex-heading"
      data-slot="studio-hex-ad" style=${{ "--hex": swatch.hex || "var(--studio-hex-ink)" }}>
    <div class="studio-hex-head">
      <h2 id="studio-hex-heading" class="studio-hex-title">
        Prompt in <span class="studio-hex-title-code">${swatch.hex || "original"}</span><br />
        Get that <span class="studio-hex-exact">exact color</span>
      </h2>
      <p class="studio-hex-sub">Name a hex code and Krea 3 matches it on the product,
        and only on the product. Pick a swatch.</p>
    </div>
    <div class="studio-hex-controls">
      <div class="studio-hex-prompt" aria-live="polite" aria-atomic="true">
        <span class="studio-hex-prompt-dot" aria-hidden="true"></span>
        <span class="studio-hex-prompt-text" key=${swatch.id}>
          ${swatch.hex ? html`Make it <span class="studio-hex-code">${swatch.hex}<span class="studio-hex-caret" aria-hidden="true"></span></span>`
            : "Original photo"}
        </span>
      </div>
      <div class="studio-hex-swatches" role="radiogroup" aria-label="Color">
        ${studioHexColors.map((color, i) => html`<button key=${color.id} type="button" role="radio"
          aria-checked=${selected === color.id} aria-label=${color.hex ? color.label + " " + color.hex : color.label}
          class=${"studio-hex-swatch" + (selected === color.id ? " on" : "") + (!color.hex ? " original" : "")}
          style=${{ "--c": color.hex || "transparent" }}
          tabIndex=${selected === color.id ? 0 : -1}
          onClick=${() => choose(color.id)} onKeyDown=${(e) => onSwatchKeyDown(e, i)}>
          <span class="studio-hex-chip" aria-hidden="true"></span>
          <span class="studio-hex-swatch-label">${color.label}</span>
        </button>`)}
      </div>
      ${!hasPhotos && html`<p class="studio-hex-preview-note" role="status">
        Image samples for ${swatch.label} were not included in the reference.
        Showing the ${availablePreview === "sand" ? "Sand" : "Sunflower"} sample until a matching preview is available.
      </p>`}
    </div>
    <div class="studio-hex-track" aria-label="Product recoloring examples" tabindex="0">
      ${studioHexPhotos.map((item, i) => html`<figure class="studio-hex-card" key=${item.id}
        style=${{ "--ratio": item.width / item.height, "--delay": item.delay + "ms" }}>
        <div class="studio-hex-frame" style=${{ aspectRatio: item.ratio }}>
          <img class="studio-hex-base" src=${item.photos.sunflower}
            alt=${availablePreview === "sunflower" ? item.name + " in Sunflower, #FFC12E" : ""} draggable="false"
            loading="lazy" decoding="async" />
          <img class=${"studio-hex-result" + (availablePreview === "sand" ? " shown" : "")}
            src=${item.photos.sand} alt=${availablePreview === "sand" ? item.name + " in Sand, #D9C3A3" : ""}
            draggable="false" loading="lazy" decoding="async" />
          <span class="studio-hex-edge" aria-hidden="true" key=${availablePreview}
            style=${{ "--delay": item.delay + "ms" }}></span>
        </div>
        <figcaption><span class="studio-hex-name">${item.name}</span></figcaption>
      </figure>`)}
    </div>
  </section>`;
}

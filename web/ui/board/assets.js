/**
 * Native browser presentation for Board assets. Not a new canvas/runtime:
 * Board owns transforms, selection, resize, pan and connections.
 * Real media streams come from user-selected files or the existing Library.
 * No duplicate storage or rendered mock assets.
 */
const SVG_NS = "http://www.w3.org/2000/svg";
const safeSource = source =>
  typeof source === "string" &&
  (source.startsWith("blob:") || source.startsWith("/amb/api/library/"))
    ? source : "";

export const ASSET_DIMENSIONS = Object.freeze({
  text: [280, 170],
  image: [320, 220],
  audio: [320, 130],
  video: [360, 230],
  "3d-object": [300, 180],
  style: [240, 180],
  moodboard: [360, 270],
  number: [210, 115],
});

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = String(content);
  return node;
}

const HEADER_ICONS = Object.freeze({
  text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5a2 2 0 0 0-3 0L6 20"/>',
  video: '<polygon points="6 3 20 12 6 21 6 3"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  "3d-object": '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8"/>',
  style: '<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>',
  moodboard: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
  number: '<path d="M10 3 6 21M18 3l-4 18M4 9h16M3 15h16"/>',
});

function assetHeader(kind, label) {
  const header = element("div", "board-native-header");
  const icon = document.createElementNS(SVG_NS, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", "1.5");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = Object.hasOwn(HEADER_ICONS, kind) ? HEADER_ICONS[kind] : HEADER_ICONS.text;
  header.append(icon, element("span", "board-native-header-label", label));
  return header;
}

function assetImage(src, label) {
  const image = element("img", "board-native-img");
  image.src = safeSource(src);
  image.alt = label;
  image.loading = "lazy";
  image.draggable = false;
  return image;
}

/** The host persists content changes via its existing resource owner. */
export function nativeAssetPresentation(onEdit = () => {}) {
  return {
    measure(node) {
      const pair = ASSET_DIMENSIONS[node.kind] || ASSET_DIMENSIONS.text;
      return { width: pair[0], height: pair[1] };
    },
    textWidth() { return 0; },
    iconMarkup() { return ""; },
    render(node, placement) {
      const kind = node.kind || "text";
      const data = node.asset || {};
      const outer = document.createElementNS(SVG_NS, "g");
      const frame = document.createElementNS(SVG_NS, "foreignObject");
      frame.setAttribute("x", "0");
      frame.setAttribute("y", "-25");
      frame.setAttribute("width", String(placement.width));
      frame.setAttribute("height", String(placement.height + 25));
      const wrapper = element("div", "board-native-card");
      wrapper.append(assetHeader(kind, node.label));

      const shell = element("div", "board-native-asset board-native-" + kind);
      shell.dataset.boardAssetKind = kind;

      if (kind === "image") {
        const src = safeSource(data.src);
        if (src) shell.append(assetImage(src, node.label));
      } else if (kind === "video") {
        const src = safeSource(data.src);
        if (src) {
          const player = element("video", "board-native-player");
          player.controls = true;
          player.preload = "metadata";
          player.playsInline = true;
          player.src = src;
          player.setAttribute("data-board-control", "");
          shell.append(player);
        }
      } else if (kind === "audio") {
        const src = safeSource(data.src);
        if (src) {
          const player = element("audio", "board-native-audio");
          player.controls = true;
          player.preload = "metadata";
          player.src = src;
          player.setAttribute("data-board-control", "");
          shell.append(player);
        }
      } else if (kind === "text") {
        const editor = element("textarea", "board-native-editor");
        editor.value = data.text || "";
        editor.placeholder = "Text";
        editor.spellcheck = true;
        editor.setAttribute("aria-label", "Text");
        editor.setAttribute("data-board-control", "");
        editor.addEventListener("change", () => onEdit(node.id, { text: editor.value }));
        shell.append(editor);
      } else if (kind === "number") {
        const field = element("input", "board-native-number");
        field.type = "number";
        field.value = String(data.value ?? 0);
        field.setAttribute("aria-label", "Number");
        field.setAttribute("data-board-control", "");
        field.addEventListener("change", () => {
          if (field.value !== "" && Number.isFinite(field.valueAsNumber))
            onEdit(node.id, { value: field.valueAsNumber });
        });
        shell.append(field);
      } else if (kind === "style") {
        const color = element("input", "board-native-color");
        color.type = "color";
        color.value = /^#[\da-f]{6}$/i.test(data.color || "") ? data.color : "#ffffff";
        color.setAttribute("aria-label", "Style color");
        color.setAttribute("data-board-control", "");
        color.addEventListener("change", () => onEdit(node.id, { color: color.value }));
        shell.append(color);
      } else if (kind === "moodboard") {
        const grid = element("div", "board-native-moodboard-grid");
        for (const source of data.sources || []) {
          if (safeSource(source)) grid.append(assetImage(source, node.label));
        }
        shell.append(grid);
      } else if (kind === "3d-object") {
        // This is an actual imported 3D file; no false rendered 3D preview.
        const name = element("div", "board-native-model-name", data.fileName || node.label);
        const source = safeSource(data.src);
        shell.append(name);
        if (source) {
          const link = element("a", "board-native-model-link", "Open 3D file");
          link.href = source;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.setAttribute("data-board-control", "");
          shell.append(link);
        }
      }
      // A visible media name is useful for a file with no browser decoder.
      if ((kind === "image" || kind === "video" || kind === "moodboard") && !shell.children.length)
        shell.append(element("div", "board-native-label", node.label));
      wrapper.append(shell);
      frame.append(wrapper);
      outer.append(frame);
      return outer;
    },
  };
}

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
      frame.setAttribute("y", "0");
      frame.setAttribute("width", String(placement.width));
      frame.setAttribute("height", String(placement.height));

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
        const header = element("div", "board-native-label", node.label);
        const src = safeSource(data.src);
        shell.append(header);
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
      frame.append(shell);
      outer.append(frame);
      return outer;
    },
  };
}

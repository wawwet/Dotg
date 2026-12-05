import { Box, Image, Leafer, Text } from "leafer-ui";
import type { CompositionPreview, PreviewItem } from "../../../src/composition/preview.js";

export function mountComposition(view: HTMLElement, preview: CompositionPreview, compact: boolean) {
  const leafer = new Leafer({ view, touch: { preventDefault: false } });
  const root = new Box({ hitSelf: false });
  leafer.add(root);
  let zoom = 1;
  let alive = true;

  function render() {
    if (!alive) return;
    const theme = getComputedStyle(view);
    const ink = theme.color;
    const faint = theme.getPropertyValue("--color-muted").trim() || ink;
    const line = theme.getPropertyValue("--color-line").trim() || faint;
    const family = theme.fontFamily;
    const width = Math.max(40, view.clientWidth / zoom - 16);
    root.clear();
    root.set({ x: 8, y: 8, scaleX: zoom, scaleY: zoom });
    const title = (label: string, x: number, y: number, w: number, color = ink) =>
      new Text({ x, y, width: w, text: label, fontFamily: family, fontSize: 13, fill: color, textOverflow: "ellipsis", textWrap: "none", hittable: false });
    root.add(title(preview.title, 0, 0, width));
    let selected: Box | undefined;
    const items = (list: PreviewItem[], target: Box, w: number, start: number) => {
      let y = start;
      for (const item of list) {
        const row = new Box({ x: 0, y, width: w, height: item.kind === "image" ? 86 : 26, cornerRadius: 4 });
        target.add(row);
        if (item.kind === "frame") {
          const children = new Box({ x: 8, y: 22, hitSelf: false });
          row.add(children);
          row.add(title(item.label, 6, 4, w - 12, faint));
          row.height = w > 48 ? 24 + items(item.items, children, w - 16, 0) : 28;
          row.stroke = line;
        } else if (item.kind === "image") {
          row.add(new Image({ x: 4, y: 4, width: Math.min(128, w - 8), height: 78, around: "top-left",
            url: "/amb/api/library/" + encodeURIComponent(item.assetId) + "/file", hittable: false }));
        } else row.add(title(item.label, 6, 4, w - 12, item.kind === "file" ? faint : ink));
        if (!compact) row.on("tap", event => {
          event.stop();
          if (selected) selected.stroke = selected.data?.border;
          row.stroke = ink;
          selected = row;
        });
        row.data = { border: row.stroke };
        y += (row.height ?? 26) + 5;
      }
      return y;
    };
    items(preview.items, root, width, 22);
  }
  const observer = new ResizeObserver(render);
  observer.observe(view);
  const theme = new MutationObserver(render);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "data-appearance"] });
  render();
  return {
    zoom(delta: number) { zoom = delta === 0 ? 1 : Math.min(2.5, Math.max(.65, zoom + delta)); render(); },
    destroy() { alive = false; observer.disconnect(); theme.disconnect(); leafer.destroy(); },
  };
}

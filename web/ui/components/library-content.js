// Folder cards and thumbnail tiles, following the supplied Library DOM reference.
// No demo records: every folder and file comes from the canonical Library API.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Menu } from "./ui.js";
import { libraryFileUrl } from "../lib/library.js";

export function FolderGlyph({ hue = 0 }) {
  return h("svg", {
    class: "lib-folder-glyph", width: 28, height: 28, viewBox: "0 0 46 46",
    fill: "none", "aria-hidden": "true", style: { "--folder-hue": hue + "deg" },
  },
    h("path", { d: "M5.16699 9.41601C5.16699 8.31144 6.06242 7.41602 7.16699 7.41602H16.7125C17.4968 7.41602 18.2087 7.87442 18.5332 8.58841L19.3008 10.277C19.6253 10.9909 20.3372 11.4493 21.1215 11.4493H39.8337C40.9382 11.4493 41.8337 12.3448 41.8337 13.4493V25.5827C41.8337 26.6873 40.9382 27.5827 39.8337 27.5827H7.16699C6.06243 27.5827 5.16699 26.6873 5.16699 25.5827V9.41601Z", fill: "#2B93BF" }),
    h("rect", { x: 5.16699, y: 13.2598, width: 36.6667, height: 25.3229, rx: 2, fill: "#3AC4FF" }),
    h("path", { d: "M5.28147 36.2445C5.17675 35.6966 5.16776 34.9794 5.16699 33.907H41.8335C41.8327 34.9794 41.8238 35.6966 41.719 36.2445H5.28147Z", fill: "black", "fill-opacity": .05 }),
    h("path", { d: "M9.76801 38.5841H37.2321C38.8427 38.5841 39.648 38.5841 40.2631 38.2444C40.8043 37.9456 41.2442 37.4688 41.5199 36.8824C41.6093 36.6923 41.6731 36.4855 41.7188 36.2466H5.28125C5.32692 36.4855 5.3908 36.6923 5.48014 36.8824C5.75586 37.4688 6.1958 37.9456 6.73692 38.2444C7.35209 38.5841 8.1574 38.5841 9.76801 38.5841Z", fill: "black", "fill-opacity": .1 }),
  );
}

function Ellipsis() {
  return h("svg", { width: 18, height: 18, viewBox: "0 0 24 24",
    fill: "none", "aria-hidden": "true" },
    h("path", { d: "M6.00449 12.5V12M18.0045 12.5V12M12.0045 12.5V12M7.00449 12.5C7.00449 11.9477 6.55677 11.5 6.00449 11.5C5.4522 11.5 5.00449 11.9477 5.00449 12.5C5.00449 13.0523 5.4522 13.5 6.00449 13.5ZM19.0045 12.5C19.0045 11.9477 18.5568 11.5 18.0045 11.5C17.4522 11.5 17.0045 11.9477 17.0045 12.5C17.0045 13.0523 17.4522 13.5 18.0045 13.5ZM13.0045 12.5C13.0045 11.9477 12.5568 11.5 12.0045 11.5C11.4522 11.5 11.0045 11.9477 11.0045 12.5C11.0045 13.0523 11.4522 13.5 12.0045 13.5Z",
      stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-width": 1.5 }));
}

function Heart({ size = 20, active = false }) {
  return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: active ? "currentColor" : "none", "aria-hidden": "true" },
    h("path", { d: "M10.4107 19.9677C7.58942 17.858 2 13.0348 2 8.69444C2 5.82563 4.10526 3.5 7 3.5C8.5 3.5 10 4 12 6C14 4 15.5 3.5 17 3.5C19.8947 3.5 22 5.82563 22 8.69444C22 13.0348 16.4106 17.858 13.5893 19.9677C12.6399 20.6776 11.3601 20.6776 10.4107 19.9677Z",
      stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-width": 1.75 }));
}

function DocumentGlyph({ code = false }) {
  return h("svg", { width: 44, height: 44, viewBox: "0 0 24 24", fill: "none",
    "aria-hidden": "true", class: "lib-document-glyph" },
    code ? [
      h("path", { d: "M20 15.0057V10.6606C20 9.84276 20 9.43383 19.8478 9.06613C19.6955 8.69843 19.4065 8.40927 18.8284 7.83096L14.0919 3.09236C13.593 2.59325 13.3436 2.3437 13.0345 2.19583C12.9702 2.16508 12.9044 2.13778 12.8372 2.11406C12.5141 2 12.1614 2 11.4558 2C8.21082 2 6.58831 2 5.48933 2.88646C5.26731 3.06554 5.06508 3.26787 4.88607 3.48998C4 4.58943 4 6.21265 4 9.45908V14.0052C4 17.7781 4 19.6645 5.17157 20.8366C6.11466 21.7801 7.52043 21.9641 10 22M13 2.50022V3.00043C13 5.83009 13 7.24492 13.8787 8.12398C14.7574 9.00304 16.1716 9.00304 19 9.00304H19.5", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" }),
      h("path", { d: "M14.3267 22L13.1155 20.9142C12.3718 20.2475 12 19.9142 12 19.5C12 19.0858 12.3718 18.7525 13.1155 18.0858L14.3267 17M17.6733 22L18.8845 20.9142C19.6282 20.2475 20 19.9142 20 19.5C20 19.0858 19.6282 18.7525 18.8845 18.0858L17.6733 17",
        stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" }),
    ] : [
      h("path", { d: "M5.33333 3.00001C7.79379 2.99657 10.1685 3.88709 12 5.5V21C10.1685 19.3871 7.79379 18.4966 5.33333 18.5C3.77132 18.5 2.99032 18.5 2.64526 18.2792C2.4381 18.1466 2.35346 18.0619 2.22086 17.8547C2 17.5097 2 16.8941 2 15.6629V6.40322C2 4.97543 2 4.26154 2.54874 3.68286C3.09748 3.10418 3.65923 3.07432 4.78272 3.0146C4.965 3.00491 5.14858 3.00001 5.33333 3.00001Z",
        stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" }),
      h("path", { d: "M12 21V5.5C13.8315 3.88709 16.2062 2.99657 18.6667 3.00001C18.8514 3.00001 19.035 3.00491 19.2173 3.0146C20.3408 3.07432 20.9025 3.10418 21.4513 3.68286C22 4.26154 22 6.65344 22 11.5",
        stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" }),
      h("path", { d: "M21.6887 14.9339L21.0661 14.3113C20.651 13.8962 19.978 13.8962 19.5629 14.3113L16.2141 17.6601C15.769 18.1052 15.4656 18.6722 15.3421 19.2895L15 21L16.7105 20.6579C17.3278 20.5344 17.8948 20.231 18.3399 19.7859L21.6887 16.4371C22.1038 16.022 22.1038 15.349 21.6887 14.9339Z",
        stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" }),
    ]);
}

export function FolderGrid({ folders = [], selected = [], onSelect, onOpen, onRename, onDelete, onFavorite, onDropAsset }) {
  const [menu, setMenu] = useState(null);
  const [over, setOver] = useState(null);
  if (!folders.length) return null;
  return h("div", { class: "lib-folder-collection" },
    h("div", { class: "lib-folders", role: "group", "aria-label": "Library folders" },
      folders.map(folder => h("div", {
        key: folder.id,
        class: "lib-folder" + (selected.includes(folder.id) ? " selected" : "") +
          (over === folder.id ? " drop-target" : ""),
        "data-folder-id": folder.id, draggable: true,
        onDragStart: e => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("application/x-dotg-library-folder", folder.id);
        },
        onDragOver: e => {
          if (!Array.from(e.dataTransfer?.types || []).includes("application/x-dotg-library-asset")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(folder.id);
        },
        onDragLeave: e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOver(null);
        },
        onDrop: e => {
          e.preventDefault();
          setOver(null);
          const assetId = e.dataTransfer.getData("application/x-dotg-library-asset");
          if (/^(?:a|r):[0-9a-f]{40}$/.test(assetId)) onDropAsset(folder, assetId);
        },
      },
        h("button", { type: "button", class: "lib-folder-open",
          "aria-label": "Open " + folder.name, onClick: () => onOpen(folder) },
          h(FolderGlyph, { hue: folder.hue }),
          h("span", { class: "lib-folder-title" },
            h("span", { class: "lib-folder-name", title: folder.name }, folder.name),
            h("span", { class: "lib-folder-detail" }))),
        h("div", { class: "lib-folder-selection" },
          h("input", { type: "checkbox",
            "aria-label": "Select " + folder.name,
            checked: selected.includes(folder.id),
            onChange: () => onSelect(folder.id) })),
        h("button", { type: "button", class: "lib-folder-more",
          "aria-label": "Folder actions", "aria-haspopup": "menu",
          "aria-expanded": menu?.id === folder.id,
          onClick: e => setMenu(curr => curr?.id === folder.id ? null :
            { id: folder.id, anchor: e.currentTarget, folder }) },
          h(Ellipsis)),
      ))),
    menu && h(Menu, { key: menu.id, label: "Folder actions", anchor: menu.anchor,
      items: [
        { label: menu.folder.favorite ? "Remove favorite" : "Add to favorites",
          onSelect: () => onFavorite(menu.folder) },
        { label: "Rename", onSelect: () => onRename(menu.folder) },
        { label: "Delete folder", danger: true, onSelect: () => onDelete(menu.folder) },
      ], onClose: () => setMenu(null), width: 208 }),
  );
}

function TileCover({ item }) {
  // A virtual 2D/3D Frame is an asset, not a downloadable image or a fake preview.
  if (item.storage === "meta") {
    return h("div", { class: "lib-tile-media-icon", "aria-label": item.kind + " asset" },
      h("svg", { width: 44, height: 44, viewBox: "0 0 24 24",
        stroke: "currentColor", fill: "none", "stroke-width": 1.5, "aria-hidden": "true" },
        h("rect", { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
        h("path", { d: "M7 9h10M7 13h10M7 17h6" })),
      h("span", null, item.kind));
  }
  if (item.kind === "image") {
    return h("div", { class: "lib-tile-image-frame" },
      h("img", { class: "lib-tile-image", src: libraryFileUrl(item.id), alt: "",
        draggable: false, loading: "lazy", decoding: "async" }));
  }
  if (item.kind === "video" || item.kind === "audio") {
    return h("div", { class: "lib-tile-media-icon" },
      h("svg", { width: 44, height: 44, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        item.kind === "video"
          ? h("path", { d: "M8 5.5C8 4.7 8.9 4.2 9.6 4.7L19 10.2C20.3 10.9 20.3 13.1 19 13.8L9.6 19.3C8.9 19.8 8 19.3 8 18.5V5.5Z",
              stroke: "currentColor", "stroke-width": 1.5 })
          : h("path", { d: "M9 17V5L20 3V15M9 17C9 19 7 21 5 21S2 20 2 18 4 15 9 17ZM20 15C20 17 18 19 16 19S13 18 13 16 15 13 20 15Z",
              stroke: "currentColor", "stroke-width": 1.5 })));
  }
  return h("div", { class: "lib-document-preview" },
    h("div", { class: "lib-document-sheet" },
      h(DocumentGlyph, { code: /\.(?:css|js|ts|tsx|jsx|json|html)$/i.test(item.name) })),
    h("div", { class: "lib-document-fade" }));
}

const TILE_WIDTH = 178;
const TILE_STEP = 180;   // 2px 间隔的紧密拼贴（Midjourney 探索页式）
const FIRST_ROW_Y = 2;
const STAGGER = TILE_STEP / 2;   // 奇数列整体下移半格，形成错列马赛克

export function libraryTileLayout(containerWidth, itemCount) {
  const columns = Math.max(1, Math.floor((containerWidth + 4) / TILE_STEP));
  const rows = Math.ceil(itemCount / columns);
  const stagger = columns > 1 ? STAGGER : 0;
  return {
    columns,
    height: itemCount ? FIRST_ROW_Y + (rows - 1) * TILE_STEP + TILE_WIDTH + stagger : 0,
    position: index => {
      const col = index % columns;
      const row = Math.floor(index / columns);
      return {
        width: TILE_WIDTH + "px", height: TILE_WIDTH + "px",
        transform: "translate(" + (col * TILE_STEP) +
          "px, " + (FIRST_ROW_Y + row * TILE_STEP + (col % 2 ? stagger : 0)) + "px)",
      };
    },
  };
}

export function AssetGrid({ items = [], onOpen, onFavorite }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(prev => {
      const next = el.clientWidth;
      return prev === next ? prev : next;
    });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const layout = libraryTileLayout(width, items.length);
  return h("div", { ref, class: "lib-asset-layout",
    style: { height: layout.height + "px" }, role: "group", "aria-label": "Library assets" },
    items.map((item, i) => {
      const row = Math.floor(i / layout.columns), col = i % layout.columns;
      const corner = row === 0 && col === 0 ? " corner-tl" : row === 0 && col === layout.columns - 1 ? " corner-tr" : "";
      return h("div", {
        key: item.id, class: "lib-tile" + corner, "data-asset-id": item.id,
        draggable: true, style: layout.position(i),
        onDragStart: e => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("application/x-dotg-library-asset", item.id);
        },
      },
        h("div", { class: "lib-tile-inner" },
          h("button", { type: "button", class: "lib-card-open",
            "aria-label": item.name, onClick: () => onOpen(item) },
            h("div", { class: "lib-card-cover" },
              h(TileCover, { item }),
              h("div", { class: "lib-tile-hover-shade" }))),
          h("button", { type: "button", class: "lib-favorite" + (item.favorite ? " on" : ""),
            "aria-label": item.favorite ? "Remove from favorites" : "Add to favorites",
            "aria-pressed": !!item.favorite,
            onClick: () => onFavorite(item) }, h(Heart, { active: item.favorite }))),
      );
      })
  );
}


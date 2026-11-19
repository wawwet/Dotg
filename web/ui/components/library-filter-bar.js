// Library's reference-matched horizontal filter bar.
// Menu content is deliberately limited to already-supported filters;
// Source, Tags and Date created await their specific reference/semantics.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Menu } from "./ui.js";

const TYPES = [
  ["", "All"],
  ["image", "Images"],
  ["video", "Videos"],
  ["audio", "Audio"],
  ["document", "Documents"],
  ["other", "Other"],
];

function Glyph({ name }) {
  if (name === "heart") return h("svg", {
    class: "lib-filter-heart", width: 16, height: 16, viewBox: "0 0 16 16",
    fill: "none", "aria-hidden": "true",
  }, h("path", {
    d: "M7.56258 13.8892C7.83841 14.0369 8.16067 14.0369 8.43649 13.8892C9.89455 13.1085 14.5 10.2791 14.5 5.67867C14.5074 3.65774 12.9175 2.01239 10.9468 2C9.76082 2.01525 8.65845 2.62916 8 3.63962C7.34062 2.62916 6.23826 2.01525 5.05323 2C3.0816 2.01239 1.4926 3.65774 1.50003 5.67867C1.50003 10.2791 6.10452 13.1085 7.56258 13.8892Z",
    stroke: "currentColor", "stroke-width": 1.25, "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }));
  if (name === "tag") return h("svg", {
    class: "lib-filter-tag", width: 16, height: 16, viewBox: "0 0 16 16",
    fill: "none", "aria-hidden": "true",
  },
  h("path", {
    d: "M11.5715 3.59917L14.5814 6.9325C15.1395 7.55083 15.1395 8.44833 14.5814 9.06667L11.5715 12.4C11.2284 12.78 10.7199 13 10.1844 13H4.70918C3.21281 13 2 11.8808 2 10.5V5.5C2 4.11917 3.21281 3 4.70918 3H10.1844C10.7208 3 11.2284 3.21917 11.5715 3.59917Z",
    stroke: "currentColor", "stroke-width": 1.25, "stroke-linecap": "round", "stroke-linejoin": "round",
  }),
  h("path", {
    d: "M9.40039 7.625C9.6075 7.625 9.77539 7.79289 9.77539 8C9.77539 8.20711 9.6075 8.375 9.40039 8.375C9.19328 8.375 9.02539 8.20711 9.02539 8C9.02539 7.79289 9.19328 7.625 9.40039 7.625Z",
    fill: "currentColor", stroke: "currentColor", "stroke-width": 1.25,
  }));
  return h("svg", {
    class: "lib-filter-chevron", width: 8, height: 8, viewBox: "0 0 8 8",
    fill: "none", "aria-hidden": "true",
  }, h("path", {
    d: "M6.77772 2.61111L3.99995 5.38888L1.22217 2.61111",
    stroke: "currentColor", "stroke-width": 1.25, "stroke-linecap": "round", "stroke-linejoin": "round",
  }));
}

function FilterButton({ id, label, value, icon, active, expanded, onClick, pending = false }) {
  return h("button", {
    type: "button",
    class: "lib-filter-pill" + (id === "favorites" ? " lib-filter-favorites" : "") +
      (active ? " is-active" : "") + (expanded ? " is-open" : ""),
    "aria-pressed": id === "favorites" ? !!active : undefined,
    "aria-haspopup": !pending && id !== "favorites" ? "menu" : undefined,
    "aria-expanded": !pending && id !== "favorites" ? !!expanded : undefined,
    "aria-label": label + (value ? ": " + value : ""),
    "data-filter": id,
    "data-state": expanded ? "open" : "closed",
    disabled: pending,
    onClick,
  }, icon ? h("span", { class: "lib-filter-icon" }, h(Glyph, { name: icon })) : null,
  h("span", { class: "lib-filter-label" }, label),
  value !== undefined ? h("span", { class: "lib-filter-value" }, value) : null,
  id !== "favorites" ? h(Glyph, { name: "chevron" }) : null);
}

export function LibraryFilterBar({ favorites, onFavorites, bot, onBot, bots = [], kind, onKind }) {
  const [menu, setMenu] = useState(null);
  const strip = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const location = bots.find(b => b.id === bot)?.name || "All files";
  const type = TYPES.find(row => row[0] === kind)?.[1] || "All";

  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const update = () => {
      const next = { left: element.scrollLeft > 1,
        right: element.scrollLeft + element.clientWidth < element.scrollWidth - 1 };
      setEdges(prev => prev.left === next.left && prev.right === next.right ? prev : next);
    };
    update();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(element);
    window.addEventListener("resize", update);
    return () => { resize?.disconnect(); window.removeEventListener("resize", update); };
  }, [bots.length]);

  const toggle = (id, e) => setMenu(current =>
    current?.id === id ? null : { id, anchor: e.currentTarget });
  const pick = (callback, value) => { callback(value); setMenu(null); };
  const locationItems = [{ label: "All files", cur: !bot, onSelect: () => pick(onBot, "") },
    ...bots.map(b => ({ label: b.name, cur: bot === b.id, onSelect: () => pick(onBot, b.id) }))];
  const typeItems = TYPES.map(([value, label]) =>
    ({ label, cur: kind === value, onSelect: () => pick(onKind, value) }));

  return h("div", { class: "lib-filter-bar" },
    h("div", {
      class: "lib-filter-strip", ref: strip, role: "group", "aria-label": "Library filters",
      onScroll: e => {
        const element = e.currentTarget;
        setEdges({ left: element.scrollLeft > 1,
          right: element.scrollLeft + element.clientWidth < element.scrollWidth - 1 });
      },
      style: {
        "--lib-left-edge": edges.left ? "transparent" : "black",
        "--lib-right-edge": edges.right ? "transparent" : "black",
      },
    },
      h(FilterButton, { id: "favorites", label: "Favorites", icon: "heart",
        active: favorites, onClick: onFavorites }),
      h(FilterButton, { id: "location", label: "Location", value: location,
        expanded: menu?.id === "location", onClick: e => toggle("location", e) }),
      h(FilterButton, { id: "type", label: "Type", value: type,
        expanded: menu?.id === "type", onClick: e => toggle("type", e) }),
      h(FilterButton, { id: "source", label: "Source", value: "All", pending: true }),
      h(FilterButton, { id: "tags", label: "Tags", value: "All", icon: "tag", pending: true }),
      h(FilterButton, { id: "date", label: "Date created", pending: true })
    ),
    menu && h(Menu, {
      key: menu.id, anchor: menu.anchor, label: menu.id === "type" ? "Type" : "Location",
      items: menu.id === "type" ? typeItems : locationItems,
      width: 220, onClose: () => setMenu(null),
    })
  );
}

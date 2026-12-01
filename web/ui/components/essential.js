// Essential: the one global search popup (Krea's layout, measured 2026-12-01). All matching,
// filtering and ordering live server-side (GET /essential, src/meta/Essential.ts); this component
// only renders rows and keys, and reports the picked actionId through onAction.
import { useEffect, useRef, useState } from "preact/hooks";
import { html, Icon, Notice, Spinner } from "./ui.js";
import { api } from "../lib/api.js";
import { fmtAgo, fmtSize } from "../lib/format.js";
import { t, LANG_NAMES } from "../lib/i18n.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const COMMAND_ICONS = {
  scheduled: "calendar", "new-rule": "plus", "routines-library": "library", essential: "search",
  settings: "gear", templates: "doc", "new-bot": "plus", discover: "home", apps: "ext",
  modelflare: "chip", appearance: "palette",
};
const rowIcon = (item) => {
  if (item.kind === "file") return item.payload?.assetKind === "image" ? "photo" : item.payload?.assetKind === "pdf" ? "pdf" : "file";
  if (item.kind === "folder") return "folder";
  if (item.actionId.startsWith("theme:")) return "palette";
  if (item.actionId.startsWith("lang:")) return "language";
  return COMMAND_ICONS[item.id] || "ext";
};

const rowTitle = (item) => {
  if (item.id.startsWith("lang-")) return t("app.cmd.lang", { name: LANG_NAMES[item.id.slice(5)] || item.id.slice(5) });
  return item.labelKey ? t(item.labelKey) : item.label;
};
const rowDesc = (item) => {
  if (item.kind === "file") return [item.payload?.assetKind, fmtSize(item.payload?.size || 0), fmtAgo(item.payload?.modifiedAt)].filter(Boolean).join(" · ");
  if (item.kind === "folder") return t("essential.folderCount", { count: item.payload?.count ?? 0 });
  return "";
};

const PLACEHOLDERS = { all: "essential.placeholder", commands: "essential.placeholderCommands", files: "essential.placeholderFiles", folders: "essential.placeholderFolders" };
const CHIP_LABELS = { all: "essential.chipAll", commands: "essential.chipCommands", files: "essential.chipFiles", folders: "essential.chipFolders" };

export function Essential({ onClose, onAction }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [filters, setFilters] = useState(["all", "commands", "files", "folders"]);
  const [chipsOpen, setChipsOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(0);
  const [retry, setRetry] = useState(0);
  const input = useRef(null);
  const list = useRef(null);
  const active = useRef(null);
  useEffect(() => input.current?.focus(), []);

  // A changed query must never make old rows actionable: clear first, like message-search does.
  useEffect(() => {
    active.current?.abort();
    const ac = new AbortController(); active.current = ac;
    setItems([]); setSel(0); setError("");
    setBusy(true);
    const timer = setTimeout(() => api(`/essential?q=${encodeURIComponent(q)}&filter=${filter}`, { signal: ac.signal })
      .then((r) => { if (!ac.signal.aborted) { setItems(r.items || []); if (r.filters) setFilters(r.filters); } })
      .catch((e) => { if (!ac.signal.aborted) setError(e.message); })
      .finally(() => { if (!ac.signal.aborted) setBusy(false); }), 220);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [q, filter, retry]);

  const run = (item) => { if (item) onAction(item); };
  const onKey = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); run(items[sel]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    requestAnimationFrame(() => list.current?.querySelector(".essential-row.sel")?.scrollIntoView({ block: "nearest" }));
  };
  const pickFilter = (f) => { setFilter(f); input.current?.focus(); };

  return html`<div class="essential-scrim" onPointerDown=${(e) => e.target === e.currentTarget && onClose()}>
    <section class="essential" role="dialog" aria-modal="true" aria-label=${t("essential.title")} onKeyDown=${onKey}>
      <header class="essential-head">
        <span class="essential-head-icon"><${Icon} name="search" size="lg" /></span>
        <input ref=${input} class="essential-input" type="search" maxLength="200" value=${q}
          placeholder=${t(PLACEHOLDERS[filter] || PLACEHOLDERS.all)} aria-label=${t(PLACEHOLDERS[filter] || PLACEHOLDERS.all)}
          onInput=${(e) => setQ(e.target.value)} />
        <button type="button" class="essential-filter-btn" aria-label=${t("essential.filters")} aria-expanded=${chipsOpen}
          onClick=${() => setChipsOpen((v) => !v)}><${Icon} name="sliders" size="md" /></button>
      </header>
      ${chipsOpen && html`<div class="essential-chips" role="tablist" aria-label=${t("essential.filters")}>
        ${filters.map((f) => html`<button type="button" key=${f} role="tab" class="essential-chip" aria-selected=${f === filter} onClick=${() => pickFilter(f)}>${t(CHIP_LABELS[f] || CHIP_LABELS.all)}</button>`)}
      </div>`}
      <div class="essential-sep"></div>
      <div class="essential-list" ref=${list} role="listbox">
        ${error && html`<${Notice} tone="red" action=${html`<button type="button" class="btn sm" onClick=${() => setRetry((n) => n + 1)}>${t("common.retry")}</button>`}>${error}<//>`}
        ${!error && busy && !items.length && html`<div class="essential-state"><${Spinner} /> ${t("essential.searching")}</div>`}
        ${!error && !busy && !items.length && html`<div class="essential-state">${q ? t("essential.noResults", { query: q }) : t("essential.noItems")}</div>`}
        ${items.map((item, i) => html`<button type="button" key=${item.id} role="option" aria-selected=${i === sel}
          class=${`essential-row${i === sel ? " sel" : ""}`} onClick=${() => run(item)} onPointerMove=${() => setSel(i)}>
          <span class="essential-row-icon"><${Icon} name=${rowIcon(item)} size="lg" /></span>
          <span class="essential-row-main">
            <span class="essential-row-title">${rowTitle(item)}</span>
            ${rowDesc(item) && html`<span class="essential-row-desc">${rowDesc(item)}</span>`}
          </span>
          <span class="essential-row-side">
            ${item.kind === "file" && html`<span>${t("essential.tagFile")}</span>`}
            ${item.kind === "folder" && html`<span>${t("essential.tagFolder")}</span>`}
            ${item.kbd && html`<kbd class="essential-kbd">${isMac ? item.kbd.mac : item.kbd.other}</kbd>`}
            <kbd class="essential-kbd">↵</kbd>
          </span>
        </button>`)}
      </div>
    </section>
  </div>`;
}

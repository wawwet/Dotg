// Essential: the one global search popup (Krea's layout, measured 2026-12-01). All matching,
// filtering and ordering live server-side (GET /essential, src/meta/Essential.ts); this component
// only renders rows and keys, and reports the picked actionId through onAction.
import { h } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { html, Icon, Notice, Spinner } from "./ui.js";
import { HEROICONS_SOLID } from "../icons/heroicons-solid.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";
import { fold } from "../lib/text-fold.js";
import { OFFLINE_ESSENTIAL_COMMANDS } from "../data/essential-commands.js";
import { fmtAgo, fmtSize } from "../lib/format.js";
import { t, LANG_NAMES } from "../lib/i18n.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const COMMAND_ICONS = {
  scheduled: "calendar", "new-rule": "plus", "routines-library": "library", essential: "search",
  settings: "gear", templates: "doc", "new-bot": "plus", discover: "home", apps: "ext",
  modelflare: "chip", appearance: "palette",
};
// Command rows use Krea's solid 18px glyph; file and folder rows keep the outline icon.
const SolidIcon = ({ name }) => html`<svg class="essential-solid" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${(HEROICONS_SOLID[name] || HEROICONS_SOLID.ext).map((a, i) => h("path", { ...a, key: i }))}</svg>`;
const Kbd = ({ children, wide }) => html`<kbd class=${`essential-kbd${wide ? " wide" : ""}`}>${children}</kbd>`;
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

// Server missing or unreachable (frontend-only build, no network, 502/503/504): list the offline command catalog instead of an error.
const serverMissing = (e) => frontendOnly || !e.status || [502, 503, 504].includes(e.status);
const offlineItems = (q, filter) => {
  if (filter === "files" || filter === "folders") return [];
  const needle = fold(q.trim());
  return OFFLINE_ESSENTIAL_COMMANDS.filter((c) => (!needle ? !c.searchOnly : fold(`${c.label} ${c.keywords}`).includes(needle)));
};

const PLACEHOLDERS = { all: "essential.placeholder", commands: "essential.placeholderCommands", files: "essential.placeholderFiles", folders: "essential.placeholderFolders" };
const CHIP_LABELS = { all: "essential.chipAll", commands: "essential.chipCommands", files: "essential.chipFiles", folders: "essential.chipFolders" };

export function Essential({ onClose, onAction }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [filters, setFilters] = useState(["all", "commands", "files", "folders"]);
  const [chipsOpen, setChipsOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(0);
  const [retry, setRetry] = useState(0);
  const input = useRef(null);
  const nav = useRef(null);
  const [ind, setInd] = useState(null);
  const list = useRef(null);
  const active = useRef(null);
  useEffect(() => input.current?.focus(), []);

  // A changed query must never make old rows actionable: clear first, like message-search does.
  useEffect(() => {
    active.current?.abort();
    const ac = new AbortController(); active.current = ac;
    setItems([]); setSel(0); setError("");
    setBusy(true);
    setOffline(false);
    const timer = setTimeout(() => api(`/essential?q=${encodeURIComponent(q)}&filter=${filter}`, { signal: ac.signal })
      .then((r) => { if (!ac.signal.aborted) { setItems(r.items || []); if (r.filters) setFilters(r.filters); } })
      .catch((e) => {
        if (ac.signal.aborted) return;
        if (serverMissing(e)) { setOffline(true); setItems(offlineItems(q, filter)); } else setError(e.message);
      })
      .finally(() => { if (!ac.signal.aborted) setBusy(false); }), 220);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [q, filter, retry]);

  // Sliding chip indicator: follows the selected chip's offset and width (Krea: absolute span, translate + width).
  useLayoutEffect(() => {
    const btn = nav.current?.querySelector('[aria-selected="true"]');
    setInd(btn ? { x: btn.offsetLeft, w: btn.offsetWidth } : null);
  }, [chipsOpen, filter, filters]);

  const run = (item) => { if (item) onAction(item); };
  const onKey = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); run(items[sel]); }
    else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && chipsOpen && !e.currentTarget.querySelector(".essential-input").value) {
      const at = filters.indexOf(filter); const nx = filters[(at + (e.key === "ArrowRight" ? 1 : filters.length - 1)) % filters.length];
      e.preventDefault(); setFilter(nx);
    }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    requestAnimationFrame(() => list.current?.querySelector(".essential-row.sel")?.scrollIntoView({ block: "nearest" }));
  };
  const pickFilter = (f) => { setFilter(f); input.current?.focus(); };

  return html`<div class="essential-scrim" onPointerDown=${(e) => e.target === e.currentTarget && onClose()}>
    <button type="button" class="essential-close" aria-label=${t("essential.close")} onClick=${onClose}><${Icon} name="xL" size="md" /></button>
    <section class="essential" role="dialog" aria-modal="true" aria-label=${t("essential.title")} onKeyDown=${onKey}>
      <header class="essential-head">
        <span class="essential-head-icon"><${Icon} name="searchL" size="lg" /></span>
        <input ref=${input} class="essential-input" type="text" maxLength="200" value=${q}
          placeholder=${t(PLACEHOLDERS[filter] || PLACEHOLDERS.all)} aria-label=${t(PLACEHOLDERS[filter] || PLACEHOLDERS.all)}
          onInput=${(e) => setQ(e.target.value)} />
        <button type="button" class="essential-filter-btn" aria-label=${t("essential.filters")} aria-expanded=${chipsOpen}
          onClick=${() => setChipsOpen((v) => !v)}><${Icon} name="listFilter" size="md" /></button>
      </header>
      ${chipsOpen && html`<div class="essential-chips-wrap"><nav class="essential-chips" ref=${nav} role="tablist" aria-label=${t("essential.filters")}>
        ${ind && html`<span class="essential-chip-ind" style=${`--ind-x:${ind.x}px;--ind-w:${ind.w}px`}></span>`}
        ${filters.map((f) => html`<button type="button" key=${f} role="tab" class="essential-chip" aria-selected=${f === filter} onClick=${() => pickFilter(f)}>${t(CHIP_LABELS[f] || CHIP_LABELS.all)}</button>`)}
      </nav></div>`}
      <div class="essential-sep"></div>
      <div class="essential-list" ref=${list} role="listbox">
        ${error && html`<${Notice} tone="red" action=${html`<button type="button" class="btn sm" onClick=${() => setRetry((n) => n + 1)}>${t("common.retry")}</button>`}>${error}<//>`}
        ${!error && busy && !items.length && html`<div class="essential-state"><${Spinner} /> ${t("essential.searching")}</div>`}
        ${!error && !busy && !items.length && html`<div class="essential-state">${offline && (filter === "files" || filter === "folders") ? t("essential.needsServer") : q ? t("essential.noResults", { query: q }) : t("essential.noItems")}</div>`}
        ${items.map((item, i) => html`<button type="button" key=${item.id} role="option" aria-selected=${i === sel}
          class=${`essential-row${i === sel ? " sel" : ""}`} onClick=${() => run(item)} onPointerMove=${() => setSel(i)}>
          <span class=${`essential-row-icon${item.kind === "file" || item.kind === "folder" ? " thumb" : " cmd"}`}>${item.kind === "file" || item.kind === "folder" ? html`<${Icon} name=${rowIcon(item)} size="lg" />` : html`<${SolidIcon} name=${rowIcon(item)} />`}</span>
          <span class="essential-row-main">
            <span class="essential-row-title">${rowTitle(item)}</span>
            ${rowDesc(item) && html`<span class="essential-row-desc">${rowDesc(item)}</span>`}
          </span>
          <span class="essential-row-side">
            <span>${t(item.kind === "file" ? "essential.tagFile" : item.kind === "folder" ? "essential.tagFolder" : "essential.tagLink")}</span>
            ${item.kbd && html`<${Kbd}>${isMac ? item.kbd.mac : item.kbd.other}<//>`}
            <${Kbd}><${Icon} name="enterL" size="xs" /><//>
          </span>
        </button>`)}
      </div>
      <footer class="essential-foot" aria-hidden="true">
        <span class="essential-foot-group"><span class="essential-foot-keys"><${Kbd}>↑<//><${Kbd}>↓<//></span> ${t("essential.navigate")}</span>
        <span class="essential-foot-group"><span class="essential-foot-keys"><${Kbd}>←<//><${Kbd}>→<//></span> ${t("essential.switchFilter")}</span>
        <span class="essential-foot-group"><${Kbd}><${Icon} name="enterL" size="xs" /><//> ${t("essential.select")}</span>
        <span class="essential-foot-group"><${Kbd} wide>Esc<//> ${t("essential.close")}</span>
      </footer>
    </section>
  </div>`;
}

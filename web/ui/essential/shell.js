// Essential shell — the first surface, the one that calls the systems.
//
// One shell, form as a parameter: popup / fullscreen / tall / wide. Same
// shell, same rules in every form; only the container geometry changes.
// Form follows the job (quick pick -> popup, work needing room -> fullscreen,
// list -> tall, workspace -> wide). Sizes are provisional — Beko decides the
// final sizes and positions per form later.
//
// The shell is a complete environment, not just a popup and not just search:
// search is one part of it. It reads live data only through
// GET /essential/discover (owner = context scope, bot = bot actor); edits
// still go through Formation, and compositions are NOT built here — the
// surface comes first, alone, and each system is imported into it later.
//
// Rows follow the agreed rules: icon, name, type, status detail inside the
// row; connected first, then recency; selecting a row expands it INLINE,
// never navigation away. Long-press opens one generic context menu that
// works on any item; desktop selection is hover checkbox / Cmd-click /
// Shift-click. Mobile first view is ordinary commands + last searches
// (Beko's design, not Krea's — Krea's first view is a plain catalogue).
import { h } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { html, Icon, Notice, Spinner } from "../components/ui.js";
import { HEROICONS_SOLID } from "../icons/heroicons-solid.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";
import { fold } from "../lib/text-fold.js";
import { OFFLINE_ESSENTIAL_COMMANDS } from "../lib/essential-commands.js";
import { has, t, getLangPref, LANG_NAMES } from "../lib/i18n.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE = 12;
const RECENT_KEY = "amb:essential:recent-searches";
const RECENT_MAX = 8;

export const SHELL_FORMS = ["popup", "fullscreen", "tall", "wide"];
const TABS = ["all", "tools", "models", "chats", "files", "folders"];
const TAB_LABEL = {
  all: "essential.chipAll", tools: "essential.chipCommands", models: "essential.chipModels",
  chats: "essential.chipChats", files: "essential.chipFiles", folders: "essential.chipFolders",
};
const TAB_PLACEHOLDER = {
  all: "essential.placeholder", files: "essential.placeholderFiles", folders: "essential.placeholderFolders",
};

// Command rows use Krea's solid 18px glyph; resource rows keep the outline icon.
const COMMAND_ICONS = {
  scheduled: "calendar", "new-rule": "plus", "routines-library": "library", essential: "search",
  settings: "gear", templates: "doc", "new-bot": "plus", discover: "home", apps: "ext",
  modelflare: "chip", appearance: "palette",
};
const SolidIcon = ({ name }) => html`<svg class="esx-solid" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${(HEROICONS_SOLID[name] || HEROICONS_SOLID.ext).map((a, i) => h("path", { ...a, key: i }))}</svg>`;
const Kbd = ({ children, wide }) => html`<kbd class=${`esx-kbd${wide ? " wide" : ""}`}>${children}</kbd>`;

// --- recent searches (local, per user) -------------------------------------
const loadRecents = () => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((s) => typeof s === "string").slice(0, RECENT_MAX) : [];
  } catch { return []; }
};
const saveRecent = (query) => {
  const q = query.trim();
  if (!q) return;
  try {
    const list = [q, ...loadRecents().filter((s) => s !== q)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* private mode: recents just don't persist */ }
};
const dropRecent = (query) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(loadRecents().filter((s) => s !== query)));
  } catch { /* ignore */ }
};

// --- item shaping (the endpoint returns only unitId/label/display/resource) -
const displayName = (item) => (item.label || item.unitId || "").replace(/^@/, "");
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const typeTag = (item) => {
  const { owner, kind } = item.resource;
  if (kind === "folder") return t("essential.tagFolder");
  if (owner === "library") return t("essential.tagFile");
  return t("essential.tagTool");
};
const statusLabel = (item) => {
  const { owner } = item.resource;
  if (owner === "apps") {
    const key = `apps.state.${item.display}`;
    return has(key) ? t(key) : item.display || "";
  }
  if (owner === "skills") {
    if (item.display === "enabled") return t("common.enabled");
    if (item.display === "disabled") return t("common.disabled");
    return item.display || "";
  }
  return ""; // Library display is the asset name itself, not a status.
};
const rowDesc = (item) => [cap(item.resource.kind), statusLabel(item)].filter(Boolean).join(" · ");
const rowIcon = (item) => {
  const { owner, kind } = item.resource;
  if (owner === "apps") return "ext";
  if (owner === "skills") return "chip";
  if (kind === "folder") return "folder";
  if (kind === "image") return "photo";
  if (kind === "pdf") return "pdf";
  return "file";
};
const ownerLabel = (owner) => {
  if (owner === "library") return t("essential.chipLibrary");
  if (owner === "model") return t("essential.chipModels");
  if (owner === "apps") return t("apps.menu");
  return cap(owner);
};
const isLive = (item) => item.display === "connected" || item.display === "enabled";
// Connected first, then the endpoint order (recency within each owner).
const sortItems = (items) => [...items].sort((a, b) => (isLive(a) ? 0 : 1) - (isLive(b) ? 0 : 1));
// Tabs filter the global result client-side: the endpoint's owner param is
// the context scope, not a tab. Models and chats have no discover owner yet,
// so those tabs are honestly empty until their systems land.
const tabMatch = (item, tab) => {
  const { owner, kind } = item.resource;
  if (tab === "all") return true;
  if (tab === "tools") return owner === "apps";
  if (tab === "models") return owner === "model";
  if (tab === "chats") return false;
  if (tab === "files") return owner === "library" && kind !== "folder";
  if (tab === "folders") return owner === "library" && kind === "folder";
  return true;
};

// --- commands (the offline catalog is the ordinary-commands source) -------
const commandTitle = (c) => {
  if (c.id.startsWith("lang-")) return t("app.cmd.lang", { name: LANG_NAMES[c.id.slice(5)] || c.id.slice(5) });
  return c.labelKey ? t(c.labelKey) : c.label;
};
const allCommands = () => OFFLINE_ESSENTIAL_COMMANDS.filter(
  (c) => c.actionId !== "open-essential" && c.actionId !== `lang:${getLangPref()}`);
const matchingCommands = (q) => {
  const needle = fold(q.trim());
  if (!needle) return [];
  return allCommands().filter((c) => fold(`${commandTitle(c)} ${c.keywords || ""}`).includes(needle));
};

// Server missing or unreachable: list the offline command catalog instead of
// an error, like the old popup did.
const serverMissing = (e) => frontendOnly || !e.status || [502, 503, 504].includes(e.status);

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const el = document.createElement("textarea");
      el.value = text;
      el.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
      return true;
    } catch { return false; }
  }
};

export function EssentialShell({ context, form = "popup", onClose, onAction, initialQuery = "" }) {
  const owner0 = context?.owner;
  const botId = context?.botId;
  const [q, setQ] = useState(initialQuery);
  const [tab, setTab] = useState("all");
  const [scopeOwner, setScopeOwner] = useState(owner0);
  const [chipsOpen, setChipsOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(0);
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [menu, setMenu] = useState(null);
  const [recents, setRecents] = useState(loadRecents);
  const [copied, setCopied] = useState("");
  const input = useRef(null);
  const nav = useRef(null);
  const list = useRef(null);
  const [ind, setInd] = useState(null);
  const active = useRef(null);
  const pressTimer = useRef(null);
  // Set when a long-press opened the menu: the click that follows pointerup
  // must not also run/expand the row. Consumed by the next row activation,
  // cleared by a timeout otherwise so a later tap is never swallowed.
  const pressFired = useRef(false);
  const lastSelRef = useRef(-1);
  useEffect(() => input.current?.focus(), []);

  // Live results: fetched on query / scope / retry. Tabs filter client-side.
  useEffect(() => {
    active.current?.abort();
    const ac = new AbortController();
    active.current = ac;
    setSel(0);
    setError("");
    setBusy(true);
    setExpanded(null);
    const params = new URLSearchParams({ q, limit: "40" });
    if (scopeOwner) params.set("owner", scopeOwner);
    if (botId) params.set("bot", botId);
    const timer = setTimeout(() => api(`/essential/discover?${params}`, { signal: ac.signal })
      .then((r) => {
        if (ac.signal.aborted) return;
        setOffline(false);
        setItems(sortItems(Array.isArray(r) ? r : []));
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        if (serverMissing(e)) { setOffline(true); setItems([]); }
        else { setItems([]); setError(e.message); }
      })
      .finally(() => { if (!ac.signal.aborted) setBusy(false); }), 120);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [q, scopeOwner, botId, retry]);

  // Sliding chip indicator: follows the selected chip's offset and width.
  useLayoutEffect(() => {
    const btn = nav.current?.querySelector('[aria-selected="true"]');
    setInd(btn ? { x: btn.offsetLeft, w: btn.offsetWidth } : null);
  }, [chipsOpen, tab]);

  // Escape closes the menu first, then the shell — from anywhere.
  useEffect(() => {
    const esc = (e) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      if (menu) setMenu(null);
      else onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose, menu]);

  // Close the menu on any outside pointer press.
  useEffect(() => {
    if (!menu) return undefined;
    const out = (e) => { if (!e.target.closest(".esx-menu")) setMenu(null); };
    window.addEventListener("pointerdown", out, true);
    return () => window.removeEventListener("pointerdown", out, true);
  }, [menu]);

  const live = items.filter((i) => tabMatch(i, tab));
  const showFirstView = !q.trim() && tab === "all" && !scopeOwner;
  const commands = showFirstView ? allCommands() : matchingCommands(q);
  const sections = [];
  if (commands.length) sections.push({ id: "commands", title: t("essential.commandsTitle"), rows: commands.map((c) => ({ key: `cmd:${c.id}`, type: "command", item: c })) });
  if (showFirstView && recents.length) sections.push({ id: "recents", title: t("essential.recentTitle"), rows: recents.map((r) => ({ key: `recent:${r}`, type: "recent", query: r })) });
  const flat = [...sections.flatMap((s) => s.rows), ...live.map((item) => ({ key: `res:${item.unitId}`, type: "resource", item }))];
  const activeRow = flat[Math.min(sel, Math.max(0, flat.length - 1))];

  const runRow = (row) => {
    if (!row) return;
    if (row.type === "command") { onClose(); onAction?.(row.item); return; }
    if (row.type === "recent") { setQ(row.query); input.current?.focus(); return; }
    if (q.trim()) { saveRecent(q); setRecents(loadRecents()); }
    setExpanded((cur) => (cur === row.key ? null : row.key));
  };
  const run = (row) => { if (row && !busy) runRow(row); };

  const toggleSelect = (unitId, index) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
    lastSelRef.current = index;
  };
  const rangeSelect = (index) => {
    const from = lastSelRef.current < 0 ? index : lastSelRef.current;
    const [a, b] = [Math.min(from, index), Math.max(from, index)];
    setSelected((prev) => {
      const next = new Set(prev);
      for (let i = a; i <= b; i += 1) {
        const row = live[i];
        if (row) next.add(row.unitId);
      }
      return next;
    });
    lastSelRef.current = index;
  };

  const openMenu = (row, x, y) => {
    if (row.type === "resource") {
      setSelected((prev) => (prev.has(row.item.unitId) ? prev : new Set([row.item.unitId])));
    }
    setMenu({ x: Math.min(x, window.innerWidth - 220), y: Math.min(y, window.innerHeight - 140), row });
  };
  const onRowContextMenu = (e, row) => { e.preventDefault(); openMenu(row, e.clientX, e.clientY); };
  const onRowPointerDown = (e, row) => {
    if (e.button !== undefined && e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    pressFired.current = false;
    clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => { pressFired.current = true; openMenu(row, startX, startY); }, LONG_PRESS_MS);
    const cancel = (ev) => {
      if (ev.type === "pointermove" && Math.hypot(ev.clientX - startX, ev.clientY - startY) < LONG_PRESS_MOVE) return;
      clearTimeout(pressTimer.current);
      setTimeout(() => { pressFired.current = false; }, 400);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("pointermove", cancel);
    };
    window.addEventListener("pointerup", cancel);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("pointermove", cancel);
  };
  // Row activation (click / Enter): a click that follows a long-press menu
  // open is swallowed once, so the menu does not also run the row.
  const onRowActivate = (row) => {
    if (pressFired.current) { pressFired.current = false; return; }
    run(row);
  };
  const onRowClick = (e, row, index) => {
    clearTimeout(pressTimer.current);
    if (pressFired.current) { pressFired.current = false; return; }
    if (row.type !== "resource") { run(row); return; }
    if (e.metaKey || e.ctrlKey) { toggleSelect(row.item.unitId, index); return; }
    if (e.shiftKey) { rangeSelect(index); return; }
    run(row);
  };

  const onKey = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(flat.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (q.trim()) { saveRecent(q); setRecents(loadRecents()); }
      run(activeRow);
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && chipsOpen && !e.currentTarget.querySelector(".esx-input").value) {
      const at = TABS.indexOf(tab);
      const nx = TABS[(at + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
      e.preventDefault();
      setTab(nx);
    }
    requestAnimationFrame(() => list.current?.querySelector(".esx-row.sel")?.scrollIntoView({ block: "nearest" }));
  };
  const pickTab = (f) => { setTab(f); input.current?.focus(); };
  const copyFeedback = async (text, id) => {
    if (await copyText(text)) {
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? "" : c)), 1200);
    }
  };

  const rowIndex = (row) => flat.findIndex((r) => r.key === row.key);
  const renderRow = (row) => {
    const i = rowIndex(row);
    const isSel = i === sel;
    const id = `esx-row-${row.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
    if (row.type === "command") {
      const c = row.item;
      return html`<div class=${`esx-row${isSel ? " sel" : ""}`} key=${row.key} id=${id} role="option" aria-selected=${isSel}
          onClick=${() => onRowActivate(row)}
          onPointerDown=${(e) => onRowPointerDown(e, row)}
          onContextMenu=${(e) => onRowContextMenu(e, row)}
          onPointerMove=${() => setSel(i)}>
        <span class="esx-row-icon cmd"><${SolidIcon} name=${COMMAND_ICONS[c.id] || "ext"} /></span>
        <span class="esx-row-main"><span class="esx-row-title">${commandTitle(c)}</span></span>
        <span class="esx-row-side">
          <span>${t("essential.tagTool")}</span>
          ${c.kbd && html`<${Kbd}>${isMac ? c.kbd.mac : c.kbd.other}<//>`}
          <${Kbd}><${Icon} name="enterL" size="xs" /><//>
        </span>
      </div>`;
    }
    if (row.type === "recent") {
      return html`<div class=${`esx-row${isSel ? " sel" : ""}`} key=${row.key} id=${id} role="option" aria-selected=${isSel}
          onClick=${() => onRowActivate(row)}
          onPointerDown=${(e) => onRowPointerDown(e, row)}
          onContextMenu=${(e) => onRowContextMenu(e, row)}
          onPointerMove=${() => setSel(i)}>
        <span class="esx-row-icon cmd"><${Icon} name="clock" size="lg" /></span>
        <span class="esx-row-main"><span class="esx-row-title">${row.query}</span></span>
        <span class="esx-row-side">
          <button type="button" class="esx-row-x" aria-label=${t("essential.close")}
            onClick=${(e) => { e.stopPropagation(); dropRecent(row.query); setRecents(loadRecents()); }}><${Icon} name="xL" size="xs" /></button>
          <${Kbd}><${Icon} name="enterL" size="xs" /><//>
        </span>
      </div>`;
    }
    const item = row.item;
    const isChecked = selected.has(item.unitId);
    const isOpen = expanded === row.key;
    return html`<div class="esx-item" key=${row.key}>
      <div class=${`esx-row${isSel ? " sel" : ""}${isOpen ? " open" : ""}`} id=${id} role="option" aria-selected=${isSel}
          aria-expanded=${isOpen}
          onClick=${(e) => onRowClick(e, row, live.indexOf(item))}
          onPointerDown=${(e) => onRowPointerDown(e, row)}
          onContextMenu=${(e) => onRowContextMenu(e, row)}
          onPointerMove=${() => setSel(i)}>
        <button type="button" class="esx-row-check" aria-label=${t("essential.select")} aria-pressed=${isChecked}
          onClick=${(e) => { e.stopPropagation(); if (pressFired.current) { pressFired.current = false; return; } toggleSelect(item.unitId, live.indexOf(item)); }}>
          ${isChecked && html`<${Icon} name="check" size="xs" />`}
        </button>
        <span class="esx-row-icon thumb"><${Icon} name=${rowIcon(item)} size="lg" /></span>
        <span class="esx-row-main">
          <span class="esx-row-title">${displayName(item)}</span>
          ${rowDesc(item) && html`<span class="esx-row-desc">${rowDesc(item)}</span>`}
        </span>
        <span class="esx-row-side">
          <span>${typeTag(item)}</span>
          <${Kbd}><${Icon} name="enterL" size="xs" /><//>
        </span>
      </div>
      ${isOpen && html`<div class="esx-detail">
        <div class="esx-detail-meta">${rowDesc(item) || typeTag(item)} · ${ownerLabel(item.resource.owner)}</div>
        <div class="esx-detail-id esx-mono">${item.unitId}</div>
        <div class="esx-detail-actions">
          <button type="button" class="btn sm" onClick=${() => copyFeedback(displayName(item), `name:${item.unitId}`)}>
            ${copied === `name:${item.unitId}` ? html`<${Icon} name="check" size="xs" /> ${t("common.copied")}` : t("essential.copyName")}
          </button>
          <button type="button" class="btn sm" onClick=${() => copyFeedback(item.unitId, `id:${item.unitId}`)}>
            ${copied === `id:${item.unitId}` ? html`<${Icon} name="check" size="xs" /> ${t("common.copied")}` : t("essential.copyId")}
          </button>
        </div>
      </div>`}
    </div>`;
  };

  const placeholder = TAB_PLACEHOLDER[tab] || TAB_PLACEHOLDER.all;
  return html`<div class=${`esx-scrim esx-form-${SHELL_FORMS.includes(form) ? form : "popup"}`} onPointerDown=${(e) => e.target === e.currentTarget && onClose()}>
    <button type="button" class="esx-close" aria-label=${t("essential.close")} onClick=${onClose}><${Icon} name="xL" size="md" /></button>
    <section class="esx-panel" role="dialog" aria-modal="true" aria-label=${t("essential.title")} onKeyDown=${onKey}>
      <header class="esx-head">
        <span class="esx-head-icon"><${Icon} name="searchL" size="lg" /></span>
        ${scopeOwner && html`<span class="esx-scope-chip">${ownerLabel(scopeOwner)}
          <button type="button" aria-label=${t("essential.close")} onClick=${() => setScopeOwner(undefined)}><${Icon} name="xL" size="xs" /></button>
        </span>`}
        <input ref=${input} class="esx-input" type="text" maxLength="200" value=${q}
          placeholder=${scopeOwner === "library" ? t("essential.placeholderLibrary") : t(placeholder)}
          aria-label=${scopeOwner === "library" ? t("essential.placeholderLibrary") : t(placeholder)}
          onInput=${(e) => setQ(e.target.value)} />
        <button type="button" class="esx-filter-btn" aria-label=${t("essential.filters")} aria-expanded=${chipsOpen}
          onClick=${() => setChipsOpen((v) => !v)}><${Icon} name="listFilter" size="md" /></button>
      </header>
      ${chipsOpen && html`<div class="esx-chips-wrap"><nav class="esx-chips" ref=${nav} role="tablist" aria-label=${t("essential.filters")}>
        ${ind && html`<span class="esx-chip-ind" style=${`--ind-x:${ind.x}px;--ind-w:${ind.w}px`}></span>`}
        ${TABS.map((f) => html`<button type="button" key=${f} role="tab" class="esx-chip" aria-selected=${f === tab} onClick=${() => pickTab(f)}>${t(TAB_LABEL[f])}</button>`)}
      </nav></div>`}
      <div class="esx-sep"></div>
      ${selected.size > 0 && html`<div class="esx-selbar">
        <span>${t("essential.selectedCount", { count: selected.size })}</span>
        <button type="button" class="btn sm" onClick=${() => setSelected(new Set())}>${t("essential.clearSelection")}</button>
      </div>`}
      <div class=${`esx-list${selected.size > 0 ? " has-selection" : ""}`} ref=${list} role="listbox" aria-activedescendant=${activeRow ? `esx-row-${activeRow.key.replace(/[^A-Za-z0-9_-]/g, "-")}` : undefined}
          onScroll=${() => menu && setMenu(null)}>
        ${error && html`<${Notice} tone="red" action=${html`<button type="button" class="btn sm" onClick=${() => setRetry((n) => n + 1)}>${t("common.retry")}</button>`}>${error}<//>`}
        ${!error && busy && !flat.length && html`<div class="esx-state"><${Spinner} /> ${t("essential.searching")}</div>`}
        ${!error && !busy && !flat.length && html`<div class="esx-state">${offline && (tab === "files" || tab === "folders" || scopeOwner === "library") ? t("essential.needsServer") : q ? t("essential.noResults", { query: q }) : t("essential.noItems")}</div>`}
        ${sections.map((s) => html`<div class="esx-section" key=${s.id}><h2>${s.title}</h2>${s.rows.map(renderRow)}</div>`)}
        ${live.map((item) => renderRow({ key: `res:${item.unitId}`, type: "resource", item }))}
      </div>
      <footer class="esx-foot" aria-hidden="true">
        <span class="esx-foot-group"><span class="esx-foot-keys"><${Kbd}>↑<//><${Kbd}>↓<//></span> ${t("essential.navigate")}</span>
        <span class="esx-foot-group"><span class="esx-foot-keys"><${Kbd}>←<//><${Kbd}>→<//></span> ${t("essential.switchFilter")}</span>
        <span class="esx-foot-group"><${Kbd}><${Icon} name="enterL" size="xs" /><//> ${t("essential.select")}</span>
        <span class="esx-foot-group"><${Kbd} wide>Esc<//> ${t("essential.close")}</span>
      </footer>
    </section>
    ${menu && html`<div class="esx-menu" role="menu" style=${`left:${menu.x}px;top:${menu.y}px`}>
      ${menu.row.type === "resource" && html`<button type="button" role="menuitem" onClick=${() => { const row = menu.row; setMenu(null); setExpanded((cur) => (cur === row.key ? null : row.key)); }}>
        ${t("essential.menuDetails")}
      </button>`}
      <button type="button" role="menuitem" onClick=${async () => { const row = menu.row; setMenu(null); const text = row.type === "resource" ? displayName(row.item) : row.type === "command" ? commandTitle(row.item) : row.query; await copyFeedback(text, `menu:${row.key}`); }}>
        ${t("essential.copyName")}
      </button>
    </div>`}
  </div>`;
}

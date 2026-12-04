// Library composition — the first Essential composition, inside web/ui/essential/.
//
// Fresh UI written inside Essential, never reused from the old Library
// screen (it still stands and dies only when this composition lands, the
// work is finished, the exact deletion list is shown and Beko says "موافق").
//
// What it is: the whole Library, one composition. Its own search is the
// shell's search box (placeholder "Search library…"); its own special
// filter is the chips row below (All / Images / Video / Audio / Documents /
// Folders / ★ Favorites) — the user's choice in the moment, written here,
// not in Essential's logic and not in the context. Rows: 52px, real 32px
// image thumbnails, name + type · size · time, favorite star + folder as
// the in-row status, recency sort, inline expansion (never navigation).
// Bulk actions are N Formation intents, one per file, each with its own
// revision; the bulk-delete confirm lists the exact names in-bar.
// Capture mode (from the composer): the scope chip is fixed, a guidance
// line shows, and pressing a row picks it into the draft as a reference
// and closes the surface — single pick.
//
// Reads come from GET /essential/discover (owner=library; items carry
// size/modifiedAt/favorite/folderId, resource.kind carries the type —
// Recommendation A, no lazy per-item fetch). Edits go through
// POST /essential/act — one Formation intent per file; the server observes
// the fresh revision, so this surface never holds revisions. Folders have
// no Formation owner yet, so folder rename/delete/favorite use the
// existing /library/folders API directly (the old screen's path); that is
// a known gap, not a bypass of an owner that exists.
import { Fragment, createElement as h } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { html, Icon, Notice, Spinner } from "../../components/ui.js";
import { api } from "../../lib/api.js";
import { fold } from "../../lib/text-fold.js";
import { fmtAgo, fmtSize, fmtTime } from "../../lib/format.js";
import { fmtNum, t } from "../../lib/i18n.js";
import { libraryFileUrl } from "../../lib/library.js";
import { failed } from "../../lib/store.js";

// One Formation intent per file. The server observes the fresh revision.
export const actOnLibrary = (kind, targetUnitId, input) =>
  api("/essential/act", { method: "POST", body: { kind, targetUnitId, input } });

// Local copies of two one-line shell helpers — kept here instead of a
// circular import (the shell imports this composition).
const displayName = (item) => (item.label || item.unitId || "").replace(/^@/, "");
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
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

const Kbd = ({ children }) => html`<kbd className="esx-kbd"><${Icon} name="enterL" size="xs" /><//>`;

const FILTERS = [
  { id: "all", labelKey: "essential.chipAll" },
  { id: "image", labelKey: "essential.chipImages" },
  { id: "video", labelKey: "essential.chipVideo" },
  { id: "audio", labelKey: "essential.chipAudio" },
  { id: "document", labelKey: "essential.chipDocuments" },
  { id: "folder", labelKey: "essential.chipFolders" },
  { id: "favorites", labelKey: "essential.chipFavorites" },
];

const kindLabel = (kind) => {
  if (kind === "image") return t("essential.kindImage");
  if (kind === "video") return t("essential.kindVideo");
  if (kind === "audio") return t("essential.kindAudio");
  if (kind === "document") return t("essential.kindDocument");
  if (kind === "folder") return t("essential.tagFolder");
  if (kind === "other") return t("essential.kindOther");
  return cap(kind);
};
// The icon set has no film/music glyphs: video reads as preview, audio as
// a waveform pulse, a virtual frame as its canvas.
const iconFor = (kind) => {
  if (kind === "image") return "photo";
  if (kind === "video") return "eye";
  if (kind === "audio") return "pulse";
  if (kind === "document") return "doc";
  if (kind === "folder") return "folder";
  if (kind === "frame") return "expand";
  return "file";
};
const rowDomId = (key) => `esx-row-${key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

export function LibraryComposition(props) {
  const {
    items, q, busy, error, offline, capture,
    selected, onToggleSelect, onClearSelection,
    expanded, onToggleExpand, rowMode, onRowMode,
    sel, onHoverSel, listRef, activeRow,
    onRowClick, onRowPointerDown, onRowContextMenu,
    menu, onCloseMenu, onPick, onRetry, onVisible,
  } = props;

  const [filter, setFilter] = useState("all");
  const [openFolder, setOpenFolder] = useState(null);
  const [folders, setFolders] = useState([]);
  const [foldersTick, setFoldersTick] = useState(0);
  const [uploading, setUploading] = useState(null);
  const [bulkMode, setBulkMode] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [thumbFailed, setThumbFailed] = useState(() => new Set());
  const [previewFailed, setPreviewFailed] = useState(() => new Set());
  const uploadRef = useRef(null);
  const lastVisibleKey = useRef("");

  // Folders are not discover items (the provider returns assets only), so
  // they arrive on their own fetch — with item counts for the folder rows.
  useEffect(() => {
    let alive = true;
    api("/library/folders")
      .then((d) => { if (alive) setFolders(Array.isArray(d.folders) ? d.folders : []); })
      .catch(() => { if (alive) setFolders([]); });
    return () => { alive = false; };
  }, [foldersTick]);

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const openFolderName = openFolder ? folderById.get(openFolder)?.name : "";

  // Visible rows: discover assets (already recency-sorted by the provider)
  // plus folder rows, merged by time, then the special filter and drill-in.
  // The query already filtered assets server-side; folders match client-side.
  const rows = useMemo(() => {
    const needle = fold(q.trim());
    const assetRows = items
      .filter((item) => !openFolder || item.folderId === openFolder)
      .filter((item) => {
        if (filter === "all") return true;
        if (filter === "favorites") return !!item.favorite;
        if (filter === "folder") return false;
        return (item.resource?.kind || "other") === filter;
      })
      .map((item) => ({ key: `res:${item.unitId}`, type: "resource", item }));
    const folderRows = openFolder ? [] : folders
      .filter((f) => !needle || fold(f.name).includes(needle))
      .filter((f) => filter === "all" || filter === "folder" || (filter === "favorites" && f.favorite))
      .map((f) => ({ key: `folder:${f.id}`, type: "folder", folder: f }));
    const all = [...assetRows, ...folderRows];
    const timeOf = (r) => (r.type === "folder" ? r.folder.createdAt || 0 : r.item.modifiedAt || 0);
    all.sort((a, b) => timeOf(b) - timeOf(a));
    return all;
  }, [items, folders, filter, openFolder, q]);

  // Report the visible rows so the shell's keyboard navigation and Enter
  // act on what is actually shown. Guarded by key: the shell re-render
  // must not loop back into another report.
  const visibleKey = rows.map((r) => r.key).join("|");
  useEffect(() => {
    if (visibleKey !== lastVisibleKey.current) {
      lastVisibleKey.current = visibleKey;
      onVisible?.(rows);
    }
  }, [visibleKey]);

  const assetById = useMemo(() => new Map(items.map((i) => [i.unitId, i])), [items]);
  const selectedAssets = [...selected].map((id) => assetById.get(id)).filter(Boolean);
  const selectedNames = selectedAssets.map((i) => displayName(i));

  const refresh = () => onRetry();
  const runAct = async (kind, targetUnitId, input) => {
    await actOnLibrary(kind, targetUnitId, input);
    onRowMode(null);
    refresh();
  };
  const toggleFavorite = (item) =>
    runAct("asset.update", item.unitId, { patch: { favorite: !item.favorite } }).catch(failed);
  const moveAsset = (item, folderId) =>
    runAct("asset.update", item.unitId, { patch: { folderId } }).catch(failed);
  const deleteAsset = (item) =>
    runAct("asset.delete", item.unitId, {}).catch(failed);
  const saveRename = (item) => {
    const name = (renameText ?? "").trim();
    if (!name || name === displayName(item)) { onRowMode(null); return; }
    runAct("asset.update", item.unitId, { patch: { name } }).catch(failed);
  };
  const renameFolder = async (folder) => {
    const name = (renameText ?? "").trim();
    if (!name || name === folder.name) { onRowMode(null); return; }
    try {
      await api(`/library/folders/${encodeURIComponent(folder.id)}`, { method: "PATCH", body: { name } });
      onRowMode(null);
      setFoldersTick((n) => n + 1);
    } catch (e) { failed(e); }
  };
  const deleteFolder = async (folder) => {
    try {
      await api(`/library/folders/${encodeURIComponent(folder.id)}`, { method: "DELETE" });
      onRowMode(null);
      if (openFolder === folder.id) setOpenFolder(null);
      setFoldersTick((n) => n + 1);
    } catch (e) { failed(e); }
  };
  const toggleFolderFavorite = async (folder) => {
    try {
      await api(`/library/folders/${encodeURIComponent(folder.id)}/favorite`,
        { method: "PUT", body: { favorite: !folder.favorite } });
      setFoldersTick((n) => n + 1);
    } catch (e) { failed(e); }
  };

  // Bulk: N intents, one per file. A file that fails stays in the list
  // after the refresh; the toast reports how many failed.
  const runBulk = async (make) => {
    setBulkBusy(true);
    const failedNames = [];
    for (const item of selectedAssets) {
      try { await actOnLibrary(...make(item)); } catch { failedNames.push(displayName(item)); }
    }
    setBulkBusy(false);
    setBulkMode(null);
    onClearSelection();
    refresh();
    if (failedNames.length) failed(new Error(t("essential.libBulkFailed", { count: failedNames.length })));
  };

  const onUploadFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    for (const file of files) {
      setUploading({ name: file.name });
      try {
        const res = await fetch("/amb/api/library/upload?name=" + encodeURIComponent(file.name), {
          method: "POST", headers: { "content-type": "application/octet-stream" }, body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t("common.error"));
      } catch (err) { failed(err); } finally { setUploading(null); }
    }
    refresh();
  };

  const openFolderById = (id) => {
    onClearSelection();
    setOpenFolder(id);
  };
  const closeFolder = () => { onClearSelection(); setOpenFolder(null); };

  const rowDesc = (item, folder) => {
    const kind = item.resource?.kind || "other";
    const parts = [kindLabel(kind)];
    if ((item.size || 0) > 0) parts.push(fmtSize(item.size));
    if (item.modifiedAt) parts.push(fmtAgo(item.modifiedAt));
    if (folder) parts.push(folder.name);
    return parts.join(" · ");
  };

  const renderAssetDetail = (item, folder) => {
    const kind = item.resource?.kind || "other";
    const hasBytes = (item.size || 0) > 0;
    const mode = rowMode?.unitId === item.unitId ? rowMode.mode : null;
    return html`<div className="esx-detail">
      ${kind === "image" && hasBytes && item.fileId && !previewFailed.has(item.unitId) && html`<img className="esx-lib-preview" src=${libraryFileUrl(item.fileId)} alt="" loading="lazy" decoding="async"
          onError=${() => setPreviewFailed((prev) => new Set(prev).add(item.unitId))} />`}
      ${kind === "video" && hasBytes && item.fileId && !previewFailed.has(item.unitId) && html`<video className="esx-lib-preview" src=${libraryFileUrl(item.fileId)} preload="metadata" muted playsInline
          onError=${() => setPreviewFailed((prev) => new Set(prev).add(item.unitId))}></video>`}
      <div className="esx-lib-meta">
        ${hasBytes && html`<div><span>${t("essential.libSize")}</span><span className="num">${fmtSize(item.size)} (${fmtNum(item.size)} ${t("essential.bytes")})</span></div>`}
        ${folder && html`<div><span>${t("essential.libFolder")}</span><span>${folder.name}</span></div>`}
        ${item.modifiedAt && html`<div><span>${t("essential.libModified")}</span><span>${fmtTime(item.modifiedAt)}</span></div>`}
      </div>
      ${capture ? html`<div className="esx-detail-actions">
        <button type="button" className="btn sm" onClick=${() => onPick({ unitId: item.unitId, label: displayName(item) })}>${t("essential.addToDraft")}</button>
      </div>` : mode === "rename" ? html`<div className="esx-lib-edit">
        <input type="text" value=${renameText} maxLength="120" aria-label=${t("essential.menuRename")}
          onInput=${(e) => setRenameText(e.target.value)}
          onKeyDown=${(e) => { if (e.key === "Enter") saveRename(item); if (e.key === "Escape") onRowMode(null); }} />
        <button type="button" className="btn sm" onClick=${() => saveRename(item)}>${t("common.save")}</button>
        <button type="button" className="btn sm" onClick=${() => onRowMode(null)}>${t("common.cancel")}</button>
      </div>` : mode === "move" ? html`<div className="esx-lib-move">
        <div className="esx-lib-move-title">${t("essential.libMoveTitle")}</div>
        ${[{ id: null, name: t("essential.libMoveRoot") }, ...folders].map((f) => html`<button type="button" key=${f.id ?? "root"} className="esx-lib-move-item" onClick=${() => moveAsset(item, f.id)}>
          ${f.id === (item.folderId ?? null) ? html`<${Icon} name="check" size="xs" />` : ""}
          <span>${f.name}</span>
        </button>`)}
        <button type="button" className="btn sm" onClick=${() => onRowMode(null)}>${t("common.cancel")}</button>
      </div>` : mode === "delete" ? html`<div className="esx-lib-confirm">
        <span>${t("essential.libDeleteConfirm", { name: displayName(item) })}</span>
        <button type="button" className="btn sm danger" onClick=${() => deleteAsset(item)}>${t("common.delete")}</button>
        <button type="button" className="btn sm" onClick=${() => onRowMode(null)}>${t("common.cancel")}</button>
      </div>` : html`<div className="esx-detail-actions">
        ${hasBytes && item.fileId && html`<button type="button" className="btn sm" onClick=${() => window.open(libraryFileUrl(item.fileId), "_blank", "noopener")}>${t("essential.menuPreview")}</button>`}
        <button type="button" className="btn sm" onClick=${() => { setRenameText(displayName(item)); onRowMode({ unitId: item.unitId, mode: "rename" }); }}>${t("essential.menuRename")}</button>
        <button type="button" className="btn sm" onClick=${() => onRowMode({ unitId: item.unitId, mode: "move" })}>${t("essential.menuMove")}</button>
        <button type="button" className="btn sm" onClick=${() => toggleFavorite(item)}>${item.favorite ? t("essential.menuUnfavorite") : t("essential.menuFavorite")}</button>
        <button type="button" className="btn sm danger" onClick=${() => onRowMode({ unitId: item.unitId, mode: "delete" })}>${t("common.delete")}</button>
      </div>`}
    </div>`;
  };

  const renderAssetRow = (row, index) => {
    const item = row.item;
    const isSel = index === sel;
    const isOpen = expanded === row.key;
    const isChecked = selected.has(item.unitId);
    const folder = item.folderId ? folderById.get(item.folderId) : null;
    const kind = item.resource?.kind || "other";
    return html`<div className="esx-item" key=${row.key}>
      <div className=${`esx-row${isSel ? " sel" : ""}${isOpen ? " open" : ""}`} id=${rowDomId(row.key)} role="option" aria-selected=${isSel}
          aria-expanded=${isOpen}
          onClick=${(e) => onRowClick(e, row, index)}
          onPointerDown=${(e) => onRowPointerDown(e, row)}
          onContextMenu=${(e) => onRowContextMenu(e, row)}
          onPointerMove=${() => onHoverSel(index)}>
        ${!capture && html`<button type="button" className="esx-row-check" aria-label=${t("essential.select")} aria-pressed=${isChecked}
            onClick=${(e) => { e.stopPropagation(); onToggleSelect(item.unitId, index); }}>
            ${isChecked && html`<${Icon} name="check" size="xs" />`}
          </button>`}
        <span className="esx-row-icon thumb esx-lib-thumb">
          ${kind === "image" && (item.size || 0) > 0 && item.fileId && !thumbFailed.has(item.unitId)
            ? html`<img src=${libraryFileUrl(item.fileId)} alt="" loading="lazy" decoding="async"
                onError=${() => setThumbFailed((prev) => new Set(prev).add(item.unitId))} />`
            : html`<${Icon} name=${iconFor(kind)} size="lg" />`}
        </span>
        <span className="esx-row-main">
          <span className="esx-row-title">${displayName(item)}${item.favorite ? html` <span className="esx-lib-star"><${Icon} name="star" size="xs" /></span>` : ""}</span>
          <span className="esx-row-desc">${rowDesc(item, folder)}</span>
        </span>
        <span className="esx-row-side">
          <span>${kindLabel(kind)}</span>
          ${capture
            ? html`<span className="esx-lib-add">${t("essential.libAdd")}</span><${Kbd} />`
            : html`<${Kbd} />`}
        </span>
      </div>
      ${isOpen && renderAssetDetail(item, folder)}
    </div>`;
  };

  const renderFolderDetail = (folder) => {
    const mode = rowMode?.unitId === folder.id ? rowMode.mode : null;
    return html`<div className="esx-detail">
      <div className="esx-lib-meta">
        <div><span>${t("essential.libFolder")}</span><span>${t("essential.folderCount", { count: folder.count || 0 })}</span></div>
        ${folder.createdAt && html`<div><span>${t("essential.libCreated")}</span><span>${fmtTime(folder.createdAt)}</span></div>`}
      </div>
      ${mode === "rename" ? html`<div className="esx-lib-edit">
        <input type="text" value=${renameText} maxLength="80" aria-label=${t("essential.menuRename")}
          onInput=${(e) => setRenameText(e.target.value)}
          onKeyDown=${(e) => { if (e.key === "Enter") renameFolder(folder); if (e.key === "Escape") onRowMode(null); }} />
        <button type="button" className="btn sm" onClick=${() => renameFolder(folder)}>${t("common.save")}</button>
        <button type="button" className="btn sm" onClick=${() => onRowMode(null)}>${t("common.cancel")}</button>
      </div>` : mode === "delete" ? html`<div className="esx-lib-confirm">
        <span>${t("essential.libDeleteConfirm", { name: folder.name })}</span>
        <button type="button" className="btn sm danger" onClick=${() => deleteFolder(folder)}>${t("common.delete")}</button>
        <button type="button" className="btn sm" onClick=${() => onRowMode(null)}>${t("common.cancel")}</button>
      </div>` : html`<div className="esx-detail-actions">
        <button type="button" className="btn sm" onClick=${() => openFolderById(folder.id)}>${t("essential.menuOpen")}</button>
        <button type="button" className="btn sm" onClick=${() => { setRenameText(folder.name); onRowMode({ unitId: folder.id, mode: "rename" }); }}>${t("essential.menuRename")}</button>
        <button type="button" className="btn sm" onClick=${() => toggleFolderFavorite(folder)}>${folder.favorite ? t("essential.menuUnfavorite") : t("essential.menuFavorite")}</button>
        <button type="button" className="btn sm danger" onClick=${() => onRowMode({ unitId: folder.id, mode: "delete" })}>${t("common.delete")}</button>
      </div>`}
    </div>`;
  };

  const renderFolderRow = (row, index) => {
    const folder = row.folder;
    const isSel = index === sel;
    const isOpen = expanded === row.key;
    return html`<div className="esx-item" key=${row.key}>
      <div className=${`esx-row${isSel ? " sel" : ""}${isOpen ? " open" : ""}`} id=${rowDomId(row.key)} role="option" aria-selected=${isSel}
          aria-expanded=${isOpen}
          onClick=${(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; onRowClick(e, row, index); }}
          onPointerDown=${(e) => onRowPointerDown(e, row)}
          onContextMenu=${(e) => onRowContextMenu(e, row)}
          onPointerMove=${() => onHoverSel(index)}>
        <span className="esx-row-icon thumb"><${Icon} name="folder" size="lg" /></span>
        <span className="esx-row-main">
          <span className="esx-row-title">${folder.name}${folder.favorite ? html` <span className="esx-lib-star"><${Icon} name="star" size="xs" /></span>` : ""}</span>
          <span className="esx-row-desc">${t("essential.tagFolder")} · ${t("essential.folderCount", { count: folder.count || 0 })}</span>
        </span>
        <span className="esx-row-side">
          <span>${t("essential.tagFolder")}</span>
          ${capture
            ? html`<span className="esx-lib-add">${t("essential.libAdd")}</span><${Kbd} />`
            : html`<${Kbd} />`}
        </span>
      </div>
      ${isOpen && renderFolderDetail(folder)}
    </div>`;
  };

  // The one generic menu, with the options this item's owner allows.
  // Menu actions that need the editor open it (never toggle it shut).
  const ensureExpanded = (key) => { if (expanded !== key) onToggleExpand(key); };
  const menuItems = (row) => {
    if (row.type === "folder") {
      const f = row.folder;
      return [
        { key: "open", label: t("essential.menuOpen"), run: () => { onCloseMenu(); openFolderById(f.id); } },
        { key: "rename", label: t("essential.menuRename"), run: () => { setRenameText(f.name); onRowMode({ unitId: f.id, mode: "rename" }); ensureExpanded(row.key); onCloseMenu(); } },
        { key: "favorite", label: f.favorite ? t("essential.menuUnfavorite") : t("essential.menuFavorite"), run: () => { onCloseMenu(); toggleFolderFavorite(f); } },
        { key: "delete", label: t("common.delete"), run: () => { onRowMode({ unitId: f.id, mode: "delete" }); ensureExpanded(row.key); onCloseMenu(); } },
        { key: "copy", label: t("essential.copyName"), run: async () => { onCloseMenu(); await copyText(f.name); } },
      ];
    }
    const item = row.item;
    if (capture) {
      return [
        { key: "details", label: t("essential.menuDetails"), run: () => { onToggleExpand(row.key); onCloseMenu(); } },
        { key: "copy", label: t("essential.copyName"), run: async () => { onCloseMenu(); await copyText(displayName(item)); } },
      ];
    }
    return [
      { key: "details", label: t("essential.menuDetails"), run: () => { onToggleExpand(row.key); onCloseMenu(); } },
      { key: "rename", label: t("essential.menuRename"), run: () => { setRenameText(displayName(item)); onRowMode({ unitId: item.unitId, mode: "rename" }); ensureExpanded(row.key); onCloseMenu(); } },
      { key: "move", label: t("essential.menuMove"), run: () => { onRowMode({ unitId: item.unitId, mode: "move" }); ensureExpanded(row.key); onCloseMenu(); } },
      { key: "favorite", label: item.favorite ? t("essential.menuUnfavorite") : t("essential.menuFavorite"), run: () => { onCloseMenu(); toggleFavorite(item); } },
      { key: "copy", label: t("essential.copyName"), run: async () => { onCloseMenu(); await copyText(displayName(item)); } },
      { key: "delete", label: t("common.delete"), run: () => { onRowMode({ unitId: item.unitId, mode: "delete" }); ensureExpanded(row.key); onCloseMenu(); } },
    ];
  };

  const showEmpty = !error && !busy && !rows.length && !uploading;
  // NB: htm 3.1.1 has no <> fragment shorthand — it emits type "" and
  // Preact 11 renders that as a text node "[object Object]". Use the
  // explicit Fragment, as the rest of the UI does.
  return html`<${Fragment}>
    <div className="esx-lib-chips" role="tablist" aria-label=${t("essential.filters")}>
      ${FILTERS.map((f) => html`<button type="button" key=${f.id} role="tab" className="esx-lib-chip" aria-selected=${filter === f.id} onClick=${() => setFilter(f.id)}>${t(f.labelKey)}</button>`)}
    </div>
    ${openFolder && html`<div className="esx-lib-crumb">
      <button type="button" className="esx-scope-chip" onClick=${closeFolder}>${openFolderName || "…"}
        <span className="esx-lib-crumb-x"><${Icon} name="xL" size="xs" /></span>
      </button>
    </div>`}
    ${selected.size > 0 && !capture && html`<div className="esx-selbar">
      <span>${t("essential.selectedCount", { count: selected.size })}</span>
      <span className="esx-lib-bulk-actions">
        <button type="button" className="btn sm" disabled=${bulkBusy} onClick=${() => setBulkMode(bulkMode === "move" ? null : "move")}>${t("essential.menuMove")}</button>
        <button type="button" className="btn sm" disabled=${bulkBusy} onClick=${() => setBulkMode(bulkMode === "delete" ? null : "delete")}>${t("common.delete")}</button>
        <button type="button" className="btn sm" disabled=${bulkBusy} onClick=${() => runBulk((item) => ["asset.update", item.unitId, { patch: { favorite: true } }])}>${t("essential.menuFavorite")}</button>
        <button type="button" className="btn sm" onClick=${onClearSelection}>${t("essential.clearSelection")}</button>
      </span>
    </div>`}
    ${bulkMode === "delete" && selected.size > 0 && html`<div className="esx-lib-bar">
      <span>${t("essential.libDeleteBulk", { count: selectedAssets.length })}</span>
      <span className="esx-lib-names">${selectedNames.join(", ")}</span>
      <span className="esx-lib-bar-actions">
        <button type="button" className="btn sm danger" disabled=${bulkBusy} onClick=${() => runBulk((item) => ["asset.delete", item.unitId, {}])}>${t("common.delete")}</button>
        <button type="button" className="btn sm" onClick=${() => setBulkMode(null)}>${t("common.cancel")}</button>
      </span>
    </div>`}
    ${bulkMode === "move" && selected.size > 0 && html`<div className="esx-lib-bar">
      <span>${t("essential.libMoveTitle")}</span>
      <span className="esx-lib-bar-actions">
        ${[{ id: null, name: t("essential.libMoveRoot") }, ...folders].map((f) => html`<button type="button" key=${f.id ?? "root"} className="btn sm" disabled=${bulkBusy}
            onClick=${() => { setBulkMode(null); runBulk((item) => ["asset.update", item.unitId, { patch: { folderId: f.id } }]); }}>${f.name}</button>`)}
        <button type="button" className="btn sm" onClick=${() => setBulkMode(null)}>${t("common.cancel")}</button>
      </span>
    </div>`}
    <div className=${`esx-list${selected.size > 0 ? " has-selection" : ""}`} ref=${listRef} role="listbox"
        aria-activedescendant=${activeRow ? rowDomId(activeRow.key) : undefined}
        onScroll=${() => menu && onCloseMenu()}>
      ${error && html`<${Notice} tone="red" action=${html`<button type="button" className="btn sm" onClick=${onRetry}>${t("common.retry")}</button>`}>${error}<//>`}
      ${!error && busy && !rows.length && html`<div className="esx-state"><${Spinner} /> ${t("essential.searching")}</div>`}
      ${showEmpty && (offline
        ? html`<div className="esx-state">${t("essential.needsServer")}</div>`
        : html`<div className="esx-lib-empty">
          <span className="esx-lib-empty-icon"><${Icon} name="library" size="xl" /></span>
          <h3>${capture ? t("essential.libEmptyPick") : t("essential.libEmptyTitle")}</h3>
          <p>${t("essential.libEmptyBody")}</p>
          <button type="button" className="btn" onClick=${() => uploadRef.current?.click()}>${t("essential.libUpload")}</button>
          <span className="esx-lib-empty-note">${t("essential.libEmptyNote")}</span>
        </div>`)}
      ${uploading && html`<div className="esx-row" key="uploading">
        <span className="esx-row-icon thumb"><${Spinner} /></span>
        <span className="esx-row-main"><span className="esx-row-title">${t("essential.libUploading", { name: uploading.name })}</span></span>
      </div>`}
      ${rows.map((row, i) => (row.type === "folder" ? renderFolderRow(row, i) : renderAssetRow(row, i)))}
    </div>
    <input ref=${uploadRef} type="file" hidden onChange=${onUploadFiles} />
    ${menu?.row && html`<div className="esx-menu" role="menu" style=${{"left":`${menu.x}px`, "top":`${menu.y}px`}}>
      ${menuItems(menu.row).map((mi) => html`<button type="button" key=${mi.key} role="menuitem" className="esx-menu-item" onClick=${mi.run}>${mi.label}</button>`)}
    </div>`}
  </${Fragment}>`;
}

// A functional Library page. The presentation is intentionally replaceable when a design is supplied.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, Spinner } from "../components/ui.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";
import { fmtSize } from "../lib/format.js";
import { libraryFileUrl, uploadLibraryFile } from "../lib/library.js";
import { LibraryFilterBar } from "../components/library-filter-bar.js";
import { FolderGrid, AssetGrid } from "../components/library-content.js";

function displayName(name) { return name.replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/, ""); }
function Preview({ item, botName, onClose, onFavorite }) {
  const url = libraryFileUrl(item.id);
  const content = item.kind === "image" ? h("img", { src: url, alt: item.name }) :
    item.kind === "video" ? h("video", { controls: true, playsInline: true, preload: "metadata", src: url }) :
    item.kind === "audio" ? h("audio", { controls: true, preload: "metadata", src: url }) :
    item.name.toLowerCase().endsWith(".pdf") ? h("iframe", { title: item.name, src: url }) :
    h("div", { class: "lib-no-preview" }, h(Icon, { name: "file", size: "xl" }),
      h("span", null, "Download this file to open it."));
  return h("div", { class: "lib-modal", role: "presentation", onClick: onClose },
    h("section", { class: "lib-modal-panel", role: "dialog", "aria-modal": true,
      "aria-label": item.name, onClick: (e) => e.stopPropagation() },
      h("div", { class: "lib-modal-head" },
        h("div", { class: "lib-modal-title" },
          h("strong", { title: item.name }, displayName(item.name)),
          h("span", null, (botName || item.botId) + " · " + fmtSize(item.size))),
        h("button", { type: "button", class: "icon-btn", "aria-label": "Close preview", onClick: onClose },
          h(Icon, { name: "close", size: "md" }))),
      h("div", { class: "lib-modal-media" }, content),
      h("div", { class: "lib-modal-foot" },
        h("span", null, new Date(item.modifiedAt).toLocaleString()),
        h("div", null,
          h("button", { type: "button", class: "btn", "aria-pressed": item.favorite, onClick: () => onFavorite(item) },
            item.favorite ? "★ Saved" : "☆ Save"),
          h("a", { class: "btn primary", href: libraryFileUrl(item.id, true), download: item.name },
            h(Icon, { name: "download", size: "sm" }), " Download")))));
}

export function LibraryScreen({ bots = [] }) {
  const [kind, setKind] = useState("");
  const [bot, setBot] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(!frontendOnly);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [uploadBot, setUploadBot] = useState("");
  const [uploading, setUploading] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const [folders, setFolders] = useState([]);
  const [currentFolder, setCurrentFolder] = useState(null);
  const [selectedFolders, setSelectedFolders] = useState([]);

  const input = useRef(null);
  const names = Object.fromEntries(bots.map(b => [b.id, b.name]));
  const targetBot = (uploadBot && bots.some(b => b.id === uploadBot) ? uploadBot :
    bot && bots.some(b => b.id === bot) ? bot : bots[0]?.id) || "";

  useEffect(() => {
    if (frontendOnly) { setLoading(false); return; }
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      const query = new URLSearchParams({ limit: "48", offset: String(offset) });
      if (bot) query.set("bot", bot);
      if (kind) query.set("kind", kind);
      if (favorites) query.set("favorite", "1");
      query.set("folder", currentFolder?.id || "");
      if (search.trim()) query.set("q", search.trim());
      api("/library?" + query.toString()).then(data => {
        if (!active) return;
        setItems(prev => offset ? [...prev.filter(x => !data.items.some(y => y.id === x.id)), ...data.items] : data.items);
        setTotal(data.total);
        setHasMore(data.hasMore);
        setError("");
      }).catch(err => { if (active) setError(err.message); })
        .finally(() => { if (active) setLoading(false); });
    }, search ? 220 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [bot, kind, search, favorites, offset, reload, currentFolder?.id]);

  useEffect(() => {
    if (frontendOnly || currentFolder) { setFolders([]); return; }
    let alive = true;
    const query = new URLSearchParams();
    if (search.trim()) query.set("q", search.trim());
    if (favorites) query.set("favorite", "1");
    api("/library/folders?" + query.toString())
      .then(data => { if (alive) setFolders(data.folders || []); })
      .catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [search, favorites, reload, currentFolder?.id]);


  useEffect(() => {
    if (!picked) return;
    const close = e => { if (e.key === "Escape") setPicked(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [picked?.id]);

  const favorite = async item => {
    try {
      const result = await api("/library/" + encodeURIComponent(item.id) + "/favorite",
        { method: "PUT", body: { favorite: !item.favorite } });
      setItems(prev => prev.map(x => x.id === item.id ? result.item : x));
      setPicked(prev => prev?.id === item.id ? result.item : prev);
    } catch (e) { setError(e.message); }
  };
  const upload = async event => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (!files.length || !targetBot) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const uploaded = await uploadLibraryFile(targetBot, file);
        if (currentFolder?.id && uploaded?.id) {
          await api("/library/" + encodeURIComponent(uploaded.id) + "/folder",
            { method: "PUT", body: { folderId: currentFolder.id } });
        }
      }
      setOffset(0);
      setReload(n => n + 1);
    } catch (e) { setError(e.message); }
    finally { setUploading(false); }
  };
  const filter = (setter, value) => { setter(value); setOffset(0); };
  const root = () => { setCurrentFolder(null); setOffset(0); setItems([]); };
  const openFolder = folder => { setCurrentFolder(folder); setOffset(0); setItems([]); };
  const refresh = () => setReload(n => n + 1);
  const createFolder = async () => {
    if (frontendOnly) return;
    const name = window.prompt("Folder name", "New folder");
    if (!name?.trim()) return;
    try {
      const result = await api("/library/folders", { method: "POST", body: { name: name.trim() } });
      refresh();
      setSelectedFolders([]);
      if (result.folder) setCurrentFolder(null);
    } catch (e) { setError(e.message); }
  };
  const renameFolder = async folder => {
    const name = window.prompt("Rename folder", folder.name);
    if (!name?.trim() || name.trim() === folder.name) return;
    try {
      const result = await api("/library/folders/" + encodeURIComponent(folder.id), {
        method: "PATCH", body: { name: name.trim() },
      });
      if (currentFolder?.id === folder.id) setCurrentFolder(result.folder);
      refresh();
    } catch (e) { setError(e.message); }
  };
  const deleteFolder = async folder => {
    if (!window.confirm("Delete “" + folder.name + "”? Files will return to All files, not be deleted.")) return;
    try {
      await api("/library/folders/" + encodeURIComponent(folder.id), { method: "DELETE" });
      if (currentFolder?.id === folder.id) root();
      setSelectedFolders(ids => ids.filter(id => id !== folder.id));
      refresh();
    } catch (e) { setError(e.message); }
  };
  const favoriteFolder = async folder => {
    try {
      const result = await api("/library/folders/" + encodeURIComponent(folder.id) + "/favorite",
        { method: "PUT", body: { favorite: !folder.favorite } });
      if (currentFolder?.id === folder.id) setCurrentFolder(result.folder);
      refresh();
    } catch (e) { setError(e.message); }
  };
  const dropAsset = async (folder, assetId) => {
    try {
      await api("/library/" + encodeURIComponent(assetId) + "/folder",
        { method: "PUT", body: { folderId: folder.id } });
      refresh();
    } catch (e) { setError(e.message); }
  };
  const selectFolder = id => setSelectedFolders(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const shown = items;
  return h("section", { class: "library-page", "aria-label": "File library" },
    h("div", { class: "library-header" },
      h("div", null, h("h1", null, "Library"),
        h("p", null, "Files, media and assets from your bots — in one place.")),
      h("div", { class: "library-header-actions" },
        h("select", { class: "field", "aria-label": "Upload to bot", disabled: !bots.length || uploading,
          value: targetBot, onChange: e => setUploadBot(e.currentTarget.value) },
          bots.map(b => h("option", { key: b.id, value: b.id }, b.name))),
        h("input", { type: "file", ref: input, multiple: true, hidden: true, onChange: upload }),
        h("button", { type: "button", class: "btn lib-create-folder", disabled: frontendOnly,
          onClick: createFolder }, "New folder"),
        h("button", { type: "button", class: "btn primary", disabled: frontendOnly || !targetBot || uploading,
          onClick: () => input.current?.click() },
          uploading ? h(Spinner, {}) : h(Icon, { name: "plus", size: "sm" }),
          uploading ? " Uploading…" : " Upload files"))),
    h("div", { class: "library-toolbar" },
      h("label", { class: "library-search" }, h(Icon, { name: "search", size: "md" }),
        h("input", { type: "search", class: "field", placeholder: "Search files",
          "aria-label": "Search library", value: search, onInput: e => filter(setSearch, e.currentTarget.value) })),
    ),
    h(LibraryFilterBar, {
      favorites, onFavorites: () => { setFavorites(v => !v); setOffset(0); },
      bot, onBot: value => filter(setBot, value), bots,
      kind, onKind: value => filter(setKind, value),
    }),
    frontendOnly ? h("div", { class: "library-notice", role: "status" },
      "Library requires the Dotg backend for actual files. Cloudflare Pages publishes the interface only.") : null,
    error ? h("div", { class: "library-error", role: "alert" }, error,
      h("button", { type: "button", onClick: () => setReload(n => n + 1) }, "Retry")) : null,
    h("main", { class: "lib-main", "aria-label": "Library content" },
      currentFolder ? h("div", { class: "lib-breadcrumb" },
        h("button", { type: "button", onClick: root }, "All files"),
        h("span", { "aria-hidden": "true" }, "/"),
        h("span", { class: "lib-breadcrumb-current" }, currentFolder.name)
      ) : null,
      !currentFolder && !kind ? h(FolderGrid, {
        folders, selected: selectedFolders, onSelect: selectFolder,
        onOpen: openFolder, onRename: renameFolder, onDelete: deleteFolder,
        onFavorite: favoriteFolder, onDropAsset: dropAsset,
      }) : null,
      selectedFolders.length > 0 && !currentFolder
        ? h("div", { class: "lib-selected-folders" },
          selectedFolders.length + " selected",
          h("button", { type: "button", onClick: () => setSelectedFolders([]) }, "Clear"))
        : null,
      loading && !items.length ? h("div", { class: "lib-empty" }, h(Spinner, {})) :
        !shown.length && !(folders.length && !kind && !currentFolder)
          ? h("div", { class: "lib-empty" },
            h(Icon, { name: "file", size: "xl" }),
            h("strong", null, "No files to show"),
            h("span", null, frontendOnly ? "Connect the backend to browse." : "Upload a file or adjust the filters."))
          : h(AssetGrid, { items: shown, onOpen: setPicked, onFavorite: favorite }),
      hasMore && !loading
        ? h("div", { class: "library-more" },
          h("button", { type: "button", class: "btn",
            onClick: () => setOffset(x => x + 48) }, "Load more"))
        : null,
    ),
    picked ? h(Preview, { item: picked, botName: names[picked.botId],
      onClose: () => setPicked(null), onFavorite: favorite }) : null);
}

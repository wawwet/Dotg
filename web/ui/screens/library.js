// A functional Library page. The presentation is intentionally replaceable when a design is supplied.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, Icon, Menu, Spinner } from "../components/ui.js";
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const input = useRef(null);
  const searchInput = useRef(null);
  const searchShell = useRef(null);
  const addButton = useRef(null);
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
  const openSearch = () => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchInput.current?.focus());
  };
  const closeSearch = () => {
    setSearchOpen(false);
    if (search) { setSearch(""); setOffset(0); }
  };
  return h("section", { class: "library-page", "aria-label": "File library" },
    h("div", { class: "lib-shell-header shell-header-row" + (searchOpen ? " is-search-open" : "") },
      h("nav", { "data-slot": "breadcrumb", class: "lib-shell-breadcrumb", "aria-label": "breadcrumb" },
        h("ol", { "data-slot": "breadcrumb-list", class: "lib-shell-breadcrumb-list" },
          h("li", { "data-slot": "breadcrumb-item", class: "lib-shell-breadcrumb-item" },
            currentFolder
              ? h("button", { type: "button", class: "lib-shell-breadcrumb-link", onClick: root }, "Files")
              : h("span", { "data-slot": "breadcrumb-page", role: "link",
                  "aria-disabled": "true", "aria-current": "page",
                  class: "lib-shell-breadcrumb-page" }, "Files")),
          currentFolder
            ? [
              h("li", { class: "lib-shell-breadcrumb-separator", "aria-hidden": "true" }, "/"),
              h("li", { "data-slot": "breadcrumb-item", class: "lib-shell-breadcrumb-item" },
                h("span", { "data-slot": "breadcrumb-page", class: "lib-shell-breadcrumb-page",
                  role: "link", "aria-disabled": "true", "aria-current": "page" }, currentFolder.name)),
            ]
            : null)),
      h("div", { ref: searchShell,
        class: "lib-shell-search" + (searchOpen ? " is-open" : ""),
        role: "search",
        onFocusOut: e => {
          if (searchOpen && !e.currentTarget.contains(e.relatedTarget) && !search.trim())
            setSearchOpen(false);
        },
      },
        h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
          class: "lib-shell-search-icon", "aria-hidden": "true" },
          h("path", { d: "M17 17L21 21", stroke: "currentColor",
            "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }),
          h("path", { d: "M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z",
            stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round",
            "stroke-width": 1.5 })),
        h("input", { ref: searchInput, type: "search",
          "data-slot": "input", class: "lib-shell-search-input",
          placeholder: "Search in Agent context", "aria-label": "Search assets",
          value: search, tabIndex: searchOpen ? 0 : -1,
          "aria-hidden": searchOpen ? undefined : "true",
          onInput: e => filter(setSearch, e.currentTarget.value),
          onKeyDown: e => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); } },
        }),
        !searchOpen && h("button", { type: "button", "data-slot": "button",
          class: "lib-shell-search-trigger", "aria-label": "Search assets",
          "aria-expanded": false, onClick: openSearch })),
      h(Button, { variant: "primary",
        class: "lib-shell-add", "data-slot": "dropdown-menu-trigger",
        "aria-haspopup": "menu", "aria-expanded": addOpen,
        "data-state": addOpen ? "open" : "closed",
        onClick: e => { addButton.current = e.currentTarget; setAddOpen(value => !value); } },
        h("svg", { width: 16, height: 16, viewBox: "0 0 24 24",
          fill: "none", "aria-hidden": "true" },
          h("path", { d: "M12 4V20M20 12H4", stroke: "currentColor",
            "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" })),
        "Add"),
      h("input", { type: "file", ref: input, multiple: true, hidden: true, onChange: upload }),
      addOpen && h(Menu, { anchor: addButton.current,
        label: "Add", width: 208, align: "right",
        onClose: () => setAddOpen(false),
        items: [
          { label: "New folder", disabled: frontendOnly,
            onSelect: createFolder },
          { label: "Upload files", disabled: frontendOnly || !targetBot || uploading,
            onSelect: () => input.current?.click() },
        ] }),
    ),
    h(LibraryFilterBar, {
      favorites, onFavorites: () => { setFavorites(v => !v); setOffset(0); },
      bot, onBot: value => filter(setBot, value), bots,
      kind, onKind: value => filter(setKind, value),
    }),
    error ? h("div", { class: "library-error", role: "alert" }, error,
      h("button", { type: "button", onClick: () => setReload(n => n + 1) }, "Retry")) : null,
    h("main", {
      class: "lib-main", "aria-label": "Library content",
      onScroll: e => {
        const el = e.currentTarget;
        if (hasMore && !loading && el.scrollHeight - el.scrollTop - el.clientHeight < 200) {
          setOffset(current => current + 48);
        }
      },
    },
      !currentFolder && !kind ? h(FolderGrid, {
        folders, selected: selectedFolders, onSelect: selectFolder,
        onOpen: openFolder, onRename: renameFolder, onDelete: deleteFolder,
        onFavorite: favoriteFolder, onDropAsset: dropAsset,
      }) : null,
      h(AssetGrid, { items: shown, onOpen: setPicked, onFavorite: favorite }),
    ),
    picked ? h(Preview, { item: picked, botName: names[picked.botId],
      onClose: () => setPicked(null), onFavorite: favorite }) : null);
}

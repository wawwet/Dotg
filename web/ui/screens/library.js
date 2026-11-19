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

// Exact SVG paths from the supplied Add dropdown. Rendered by the existing Menu primitive.
const addMenuIcon = (...paths) => h("svg", {
  xmlns: "http://www.w3.org/2000/svg", width: 24, height: 24,
  viewBox: "0 0 24 24", fill: "none", color: "currentColor", "aria-hidden": "true",
}, paths.map(([d, joins = true]) => h("path", {
  d, stroke: "currentColor", "stroke-width": 1.5,
  "stroke-linecap": "round", ...(joins ? { "stroke-linejoin": "round" } : {}),
})));
const addMenuIcons = () => ({
  files: addMenuIcon(
    ["M2.99994 17C2.99994 17.93 2.99994 18.395 3.10216 18.7765C3.37956 19.8117 4.18821 20.6204 5.22348 20.8978C5.60498 21 6.06997 21 6.99994 21L16.9999 21C17.9299 21 18.3949 21 18.7764 20.8978C19.8117 20.6204 20.6203 19.8117 20.8977 18.7765C20.9999 18.395 20.9999 17.93 20.9999 17"],
    ["M16.5 7.49993C16.5 7.49993 13.1858 2.99997 12 2.99996C10.8141 2.99995 7.50002 7.49996 7.50002 7.49996M12 3.99996V16"]
  ),
  folder: addMenuIcon(
    ["M22 16C21.4102 15.3932 19.8403 13 19 13C18.1597 13 16.5898 15.3932 16 16M19 14L19 21"],
    ["M15.0035 21H12.0027C7.28739 21 4.92973 21 3.46487 19.5355C2 18.0711 2 15.714 2 11V7.94427C2 6.1278 2 5.21956 2.38042 4.53806C2.6516 4.05227 3.05255 3.65142 3.53848 3.38032C4.22017 3 5.12865 3 6.94562 3C8.10968 3 8.69172 3 9.20122 3.19101C10.3645 3.62712 10.8442 4.68358 11.3691 5.73313L12.0027 7M8.00163 7H16.754C18.8613 7 19.9149 7 20.6718 7.50559C20.9995 7.72447 21.2808 8.00572 21.4997 8.33329C21.8937 8.92282 21.9808 9.69244 22 11", false]
  ),
  newFolder: addMenuIcon(
    ["M13 21H12C7.28595 21 4.92893 21 3.46447 19.5355C2 18.0711 2 15.714 2 11V7.94427C2 6.1278 2 5.21956 2.38032 4.53806C2.65142 4.05227 3.05227 3.65142 3.53806 3.38032C4.21956 3 5.1278 3 6.94427 3C8.10802 3 8.6899 3 9.19926 3.19101C10.3622 3.62712 10.8418 4.68358 11.3666 5.73313L12 7M8 7H16.75C18.8567 7 19.91 7 20.6667 7.50559C20.9943 7.72447 21.2755 8.00572 21.4944 8.33329C21.9796 9.05942 21.9992 10.0588 22 12", false],
    ["M18 13V21M22 17H14"]
  ),
  text: addMenuIcon(
    ["M4 12.0005L4 14.5446C4 17.7896 4 19.4122 4.88607 20.5111C5.06508 20.7331 5.26731 20.9354 5.48933 21.1144C6.58831 22.0005 8.21082 22.0005 11.4558 22.0005C12.1614 22.0005 12.5141 22.0005 12.8372 21.8865C12.9044 21.8627 12.9702 21.8355 13.0345 21.8047C13.3436 21.6569 13.593 21.4075 14.0919 20.9086L18.8284 16.172C19.4065 15.594 19.6955 15.3049 19.8478 14.9374C20 14.5699 20 14.1611 20 13.3436V10.0005C20 6.22922 20 4.34361 18.8284 3.17203C17.7693 2.11287 16.1265 2.01125 13.0345 2.0015M13 21.5005V21.0005C13 18.172 13 16.7578 13.8787 15.8791C14.7574 15.0005 16.1716 15.0005 19 15.0005H19.5"],
    ["M12 5.99954H4M8 1.99954V9.99954"]
  ),
});

function displayName(name) { return name.replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/, ""); }
function Preview({ item, botName, onClose, onFavorite }) {
  const url = item.storage === "meta" ? null : libraryFileUrl(item.id);
  const content = item.storage === "meta"
    ? h("div", { class: "lib-no-preview" },
        h(Icon, { name: "file", size: "xl" }),
        h("strong", null, item.kind),
        h("span", null, item.capabilities?.join(" · ") || "No controls exposed"),
        h("pre", null, JSON.stringify(item.properties || {}, null, 2)))
    : item.kind === "image" ? h("img", { src: url, alt: item.name }) :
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
          h("span", null, (botName || item.botId) + " · " + (item.storage === "meta" ? item.kind : fmtSize(item.size)))),
        h("button", { type: "button", class: "icon-btn", "aria-label": "Close preview", onClick: onClose },
          h(Icon, { name: "close", size: "md" }))),
      h("div", { class: "lib-modal-media" }, content),
      h("div", { class: "lib-modal-foot" },
        h("span", null, new Date(item.modifiedAt).toLocaleString()),
        h("div", null,
          h("button", { type: "button", class: "btn", "aria-pressed": item.favorite, onClick: () => onFavorite(item) },
            item.favorite ? "★ Saved" : "☆ Save"),
          item.storage !== "meta" && h("a", { class: "btn primary", href: libraryFileUrl(item.id, true), download: item.name },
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
  const folderInput = useRef(null);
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
  const uploadFolder = async event => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (!files.length || !targetBot || frontendOnly) return;
    const name = (files[0].webkitRelativePath || "").split("/")[0];
    if (!name) { setError("A folder could not be selected"); return; }
    setUploading(true);
    setError("");
    try {
      // A virtual Library folder keeps all selected bytes in their original
      // per-bot workspace. No parallel file tree or separate index.
      let folder;
      for (let attempt = 1; attempt <= 20 && !folder; attempt++) {
        const suffix = attempt === 1 ? "" : " (" + attempt + ")";
        const candidate = name.slice(0, 80 - suffix.length) + suffix;
        try {
          const result = await api("/library/folders", { method: "POST", body: { name: candidate } });
          folder = result.folder;
        } catch (error) {
          if (!/already exists/i.test(error.message)) throw error;
        }
      }
      if (!folder) throw new Error("Could not create a unique folder name");
      for (const file of files) {
        const saved = await uploadLibraryFile(targetBot, file);
        await api("/library/" + encodeURIComponent(saved.id) + "/folder",
          { method: "PUT", body: { folderId: folder.id } });
      }
      setOffset(0);
      setReload(x => x + 1);
    } catch (e) { setError(e.message); }
    finally { setUploading(false); }
  };
  const createTextFile = async () => {
    if (frontendOnly || !targetBot) return;
    setError("");
    try {
      await api("/library/text?bot=" + encodeURIComponent(targetBot), {
        method: "POST", body: { name: "Untitled.txt", folderId: currentFolder?.id ?? null },
      });
      setOffset(0);
      setReload(x => x + 1);
    } catch (e) { setError(e.message); }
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
  // Fresh VNodes for each render; the shared Menu can reopen without stale icon nodes.
  const menuIcons = addMenuIcons();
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
      h("input", { type: "file", ref: folderInput, hidden: true,
        webkitdirectory: "", directory: "", multiple: true, onChange: uploadFolder }),
      addOpen && h(Menu, { anchor: addButton.current,
        label: "Add", width: 208, align: "right", class: "lib-add-dropdown",
        selectFirst: false,
        onClose: () => setAddOpen(false),
        items: [
          { label: "Upload files", icon: menuIcons.files,
            disabled: frontendOnly || !targetBot || uploading,
            onSelect: () => input.current?.click() },
          { label: "Upload folder", icon: menuIcons.folder,
            disabled: frontendOnly || !targetBot || uploading,
            onSelect: () => folderInput.current?.click() },
          { sep: true },
          { label: "New folder", icon: menuIcons.newFolder,
            disabled: frontendOnly, onSelect: createFolder },
          { label: "New text file", icon: menuIcons.text,
            disabled: frontendOnly || !targetBot, onSelect: createTextFile },
        ],
      }),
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

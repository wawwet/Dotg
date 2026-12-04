// Context-aware Composer picker: real workspace files, connected apps, bot skills and existing actions.
// The command surface is one UI; data and permissions remain owned by Dotg's existing services.
import { createElement as h } from "react";
import { useEffect, useRef, useState } from "react";
import { Icon, Popover, Spinner } from "./ui.js";
import { api } from "../lib/api.js";
import { appsStore, appLabel, loadApps, openConnect, openManage, orderCatalog } from "../lib/apps.js";
import { failed, useStore } from "../lib/store.js";
import { frontendOnly } from "../lib/runtime.js";
import { t, useLang } from "../lib/i18n.js";
import { uploadComposerAttachment } from "../lib/composer-attachments.js";
import { fold } from "../lib/text-fold.js";
import { loadBotSkills, prefillOf, useBotSkills } from "../lib/usage.js";

const node = (tag, props, ...children) => h(tag, props, ...children);
const picture = (name) => node(Icon, { name, size: "md" });
const LIMIT = 6;

export function ComposerCommand({ anchor, bot, perm, onPick, onClose, onOpenSkills, onOpenApps, actions = [] }) {
  const lang = useLang();
  const state = useStore(appsStore);
  const skills = useBotSkills(bot?.id);
  const [settings, setSettings] = useState(null);
  const [files, setFiles] = useState([]);
  const [synapseRefs, setSynapseRefs] = useState([]);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    loadApps();
    if (!bot?.id || frontendOnly) return;
    let alive = true;
    loadBotSkills(bot.id).catch(() => {});
    api("/bots/" + encodeURIComponent(bot.id) + "/settings")
      .then((d) => { if (alive) setSettings(d.settings); })
      .catch(() => {});
    api("/bots/" + encodeURIComponent(bot.id) + "/chat/resources")
      .then((d) => { if (alive) setFiles(d.files || []); })
      .catch(() => { if (alive) setFiles([]); });
    api("/bots/" + encodeURIComponent(bot.id) + "/chat/synapse")
      .then((d) => { if (alive) setSynapseRefs(d.references || []); })
      .catch(() => { if (alive) setSynapseRefs([]); });
    return () => { alive = false; };
  }, [bot?.id]);

  const insert = (text, start, end) => {
    onPick({ text, start: start ?? text.length, end: end ?? text.length });
    onClose();
  };
  const useName = (name) => {
    const p = prefillOf(name);
    insert(p.text, p.start, p.end);
  };
  const useFile = (file) => {
    const text = 'Use the workspace file "' + file.path + '" as context for this request.';
    insert(text);
  };
  const upload = async (event) => {
    const chosen = Array.from(event.target.files || []);
    event.target.value = "";
    if (!chosen.length) return;
    if (!bot?.id || frontendOnly) return failed(new Error("Connect the Dotg backend to attach files."));
    setBusy(true);
    const added = [];
    try {
      for (const file of chosen) {
        added.push(await uploadComposerAttachment(bot.id, file));
      }
      if (added.length) insert(added.map((file) => 'Use the workspace file "' + file.path + '" (' + file.name + ') as context for this request.').join("\n"));
    } catch (err) {
      failed(err);
      // Retain successful uploads in the workspace even if another selected file failed.
      if (added.length) setFiles((all) => [...added.map((file) => ({ ...file, kind: "workspace" })), ...all]);
    } finally {
      setBusy(false);
    }
  };

  const appsSet = settings?.apps || { mode: "all", selected: [], toolsOff: {} };
  const barred = !!bot?.app && !(bot.app.permissions || []).includes("accounts");
  const readonly = (settings?.permission || perm) === "readonly";
  const valid = (v) => (v.custom ? v.enabled && v.state === "connected" : v.state === "connected" && v.accounts?.length > 0);
  const reachable = (v) => v.access === "all" || (Array.isArray(v.access) && v.access.includes(bot?.id));
  const assigned = (v) => reachable(v) && (appsSet.mode === "all" || appsSet.selected.includes(v.key));
  const onTools = (v) => !v.tools?.length || v.tools.some((tool) => !(appsSet.toolsOff?.[v.key] || []).includes(tool.name));
  const canRead = (v) => !v.tools?.length || v.tools.some((tool) => tool.category === "read" && !(appsSet.toolsOff?.[v.key] || []).includes(tool.name));
  const usable = (v) => !!bot?.id && !barred && valid(v) && assigned(v) && onTools(v) && (!readonly || canRead(v));
  const nameOf = (v) => appLabel(v, state.catalog, lang);
  const viewOf = (id) => state.apps.find((v) => !v.custom && v.app === id);
  const rows = (group, entries) => ({ group, entries });
  const item = (key, title, description, icon, run, disabled = false, media) => ({ key, title, description, icon, run, disabled, media });

  // Selected references carry stable Unit IDs through the existing Composer send flow.
  const synapseRows = synapseRefs.map((ref) => item("synapse:" + ref.unitId, ref.display || ref.label,
    ref.location ? ref.location + " · " + ref.kind : ref.owner + " · " + ref.kind, ref.kind === "skill" ? "star" : "link",
    () => {
      onPick({ text: ref.label, start: ref.label.length, end: ref.label.length,
        reference: { unitId: ref.unitId, label: ref.label } });
      onClose();
    }));
  const resourceRows = files.map((file) => {
    const preview = bot?.id && /\.(png|webp|jpe?g|gif)$/i.test(file.name) && node("img", {
      src: "/amb/api/bots/" + encodeURIComponent(bot.id) + "/chat/resource-image?path=" + encodeURIComponent(file.path),
      alt: "", loading: "lazy", decoding: "async",
    });
    return item("file:" + file.path, file.name, file.kind === "delivered" ? "Workspace · delivered" : "Workspace",
      "file", () => useFile(file), false, preview);
  });
  const connectorRows = orderCatalog(state.catalog, lang).map((entry) => {
    const view = viewOf(entry.id);
    const connected = view && usable(view);
    return item("integration:" + entry.id, entry.name?.[lang.startsWith("zh") ? "zh" : "en"] || entry.id,
      connected ? "Connected · ready to use" : !view?.accounts?.length ? "Connect to use" : "Not assigned to this bot",
      "link", () => connected ? useName(nameOf(view)) : (onClose(), onOpenApps?.(), !frontendOnly && openConnect(entry.id)), frontendOnly);
  });
  const customRows = state.apps.filter((v) => v.custom).map((v) => item("custom:" + v.key, nameOf(v),
    usable(v) ? "Connected · ready to use" : "Manage connection", "globe",
    () => usable(v) ? useName(nameOf(v)) : (onClose(), !frontendOnly && openManage(v.key)), frontendOnly));
  const skillRows = (skills || []).filter((s) => s.enabled && s.modelInvocable !== false).map((s) =>
    item("skill:" + s.name, s.title, s.summary || "Skill", "star", () => useName(s.title), s.state === "loading"));
  const driveRows = state.apps.filter((v) => /(^|[\s_-])drive($|[\s_-])/i.test(v.app || v.name || "") && !v.custom)
    .map((v) => item("drive:" + v.key, nameOf(v), usable(v) ? "Connected" : "Connect to use", "folder",
      () => usable(v) ? useName(nameOf(v)) : (onClose(), onOpenApps?.()), frontendOnly));
  const actionRows = actions.filter((a) => a.label && !a.sep && !a.sub).map((a, i) =>
    item("action:" + i, a.label, a.note || "", "gear", () => { onClose(); a.onSelect?.(); }, !!a.disabled));

  const groups = [
    rows("Add", [
      item("add:files", "Files", "Attach files from your computer", "file", () => fileRef.current?.click(), !bot?.id || frontendOnly),
      // Asset library: Essential opens scoped to the Library in capture mode;
      // picking a row adds it to the draft as a reference and closes.
      item("add:library", "Asset library", "Add from your Dotg workspace", "photo",
        () => { onClose(); window.dispatchEvent(new CustomEvent("amb-open-essential",
          { detail: { owner: "library", pick: true, botId: bot?.id } })); }, !bot?.id || frontendOnly),
    ]),
    rows("References", synapseRows.length ? synapseRows :
      [item("synapse:empty", "No linked references", "Select an existing Dotg resource", "link", null, true)]),
    rows("Files", resourceRows.length ? resourceRows :
      [item("files:empty", "No workspace files", "Upload a file to add it here", "folder", null, true)]),
    rows("Drive", driveRows.length ? driveRows :
      [item("drive:none", "No Drive connection", "Connect a supported app to use Drive files", "folder", () => { onClose(); onOpenApps?.(); }, true)]),
    rows("Connectors", connectorRows),
    rows("Custom apps", customRows.length ? customRows :
      [item("custom:none", "No custom apps", "Manage your custom app connections", "globe", () => { onClose(); onOpenApps?.(); }, frontendOnly)]),
    rows("Skills", skillRows.length ? skillRows :
      [item("skills:empty", skills === null ? "Loading skills…" : "No enabled skills", "Manage this bot's skills", "star", () => { onClose(); onOpenSkills?.(); }, skills === null || !bot)]),
    ...(actionRows.length ? [rows("Actions", actionRows)] : []),
  ];
  const q = fold(query.trim());
  const visible = groups.map((g) => {
    const matches = q ? g.entries.filter((e) => fold(e.title + " " + e.description + " " + g.group).includes(q)) : g.entries;
    const clipped = !q && matches.length > LIMIT;
    return { ...g, entries: clipped ? matches.slice(0, LIMIT) : matches.slice(0, 80), remaining: clipped ? matches.length - LIMIT : 0 };
  }).filter((g) => g.entries.length);
  const picks = visible.flatMap((g) => g.entries.filter((e) => !e.disabled));
  const active = picks.length ? picks[Math.min(sel, picks.length - 1)] : null;

  useEffect(() => setSel(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active?.key]);
  const pick = (entry) => { if (entry && !entry.disabled && !busy) entry.run?.(); };
  const onKey = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!picks.length) return;
      setSel((s) => (s + (e.key === "ArrowDown" ? 1 : -1) + picks.length) % picks.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Backspace" && e.target === listRef.current) {
      e.preventDefault();
      setQuery((s) => s.slice(0, -1));
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && e.target === listRef.current) {
      e.preventDefault();
      setQuery((s) => s + e.key);
    }
  };

  const itemId = (key) => "composer-command-" + key.replace(/[^a-zA-Z0-9_-]/g, "_");
  const renderItem = (entry) => {
    const selected = active?.key === entry.key;
    return node("div", {
      key: entry.key, id: itemId(entry.key), "data-slot": "command-item", "data-command-item": "",
      "data-value": entry.key, "data-group": entry.group, "data-selected": selected ? "true" : undefined,
      role: "option", "aria-selected": selected, "aria-disabled": !!entry.disabled,
      class: "command-picker-item" + (selected ? " selected" : "") + (entry.disabled ? " disabled" : ""),
      title: entry.title, onPointerMove: () => { const index = picks.findIndex((p) => p.key === entry.key); if (index >= 0) setSel(index); },
      onClick: () => pick(entry),
    },
      node("span", { class: "command-picker-media", "data-slot": "menu-row-media", "aria-hidden": "true" },
        entry.media || picture(entry.icon)),
      node("span", { class: "command-picker-title", "data-slot": "menu-row-value" }, entry.title),
      entry.description && node("span", { class: "command-picker-description", "data-slot": "menu-row-description" }, entry.description));
  };

  return node(Popover, { class: "command-picker", anchor, prefer: "up", width: Math.min(424, window.innerWidth - 16), maxHeight: 420, label: "Add files, apps and skills", onClose },
    node("div", { "data-slot": "command", "data-command-root": "", class: "command-picker-surface", role: "application" },
    node("input", { type: "file", multiple: true, ref: fileRef, hidden: true, onChange: upload }),
    busy && node("div", { class: "command-picker-status", role: "status" }, node(Spinner), " Uploading files…"),
    query && node("div", { class: "command-picker-query", role: "search" },
      picture("search"), node("span", { "aria-live": "polite" }, query),
      node("button", { type: "button", "aria-label": "Clear search", onClick: () => setQuery("") }, "×")),
    node("div", { class: "command-picker-list", "data-slot": "command-list", "data-command-list": "",
      role: "listbox", "aria-label": "Suggestions", "aria-activedescendant": active ? itemId(active.key) : undefined,
      tabIndex: 0, ref: listRef, "data-autofocus": "", onKeyDown: onKey },
      ...visible.map((g) => node("div", { class: "command-picker-group", key: g.group,
        "data-slot": "command-group", "data-command-group": "", "data-group": g.group, role: "presentation" },
        node("div", { class: "command-picker-heading", "data-command-group-heading": "" }, g.group),
        ...g.entries.map((entry) => renderItem({ ...entry, group: g.group })),
        g.remaining > 0 && node("div", { class: "command-picker-overflow", "aria-disabled": "true" },
          g.remaining + " more — keep typing to filter"))),
      !visible.length && node("div", { class: "command-picker-overflow" }, "No matches")),
    )
  );
}

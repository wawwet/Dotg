// 输入框（参考 Codex 的输入框）：对话页和目录 Bot 的专属界面用的是同一个。上面是文字；下面一行左边 ＋ 菜单和文件权限，
// 右边模型和发送 / 停止；打 / 弹出命令。草稿、发送和停止由页面管（发出去以后两边显示的地方不一样）；模型和文件权限在这里读写。
import { Compressor, useEffect, useRef, useState } from "/amb/vendor/hairline-live.mjs";
import { html, Icon, Menu, Popover, Spinner, autoGrow } from "./ui.js";
import { ModelPicker, prefetchModelInfo, shortModel, sameModel } from "./model-picker.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";
import { confirmSheet, createStore, failed, saved, useStore } from "../lib/store.js";
import { markDone } from "../lib/guide.js";
import { perms, confirmPermission } from "../lib/perms.js";
import { prefs } from "../lib/prefs.js";
import { t } from "../lib/i18n.js";
import { ComposerCommand } from "./command-picker.js";
import { focusRange, insertPhrase } from "../lib/usage.js";
import { bindComposerEditor, composerText } from "../lib/composer-editor.js";

// 文案跟着界面语言：渲染时再取（写成函数，不在模块顶层缓存翻译）
const commands = () => [
  ["/model", t("chat.commands.model")],
  ["/new", t("chat.commands.new")],
  ["/reset", t("chat.commands.reset")],
  // 存成技能：交给机器人处理（等同于说「把刚才做的事存成技能」），不是固定回复的命令
  ["/skill", t("mySkills.slash")],
  ["/status", t("chat.commands.status")],
  ["/stop", t("chat.commands.stop")],
  ["/tasks", t("chat.commands.tasks")],
  ["/help", t("chat.commands.help")],
];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD_ENTER = isMac ? "⌘Enter" : "Ctrl+Enter";

// 控制台对话的模型（空 = 跟着 Bot），按 Bot id 存：目录 Bot 的界面和右边的完整对话同时开着时，两个输入框显示同一个。
// 目录 Bot 还没有实例时用 catalog:<目录 id> 先记着，第一次发消息建好实例后由页面写进去
const convModels = createStore({});
export const convModelOf = (key) => convModels.get()[key] || "";
export const setConvModel = (key, model) => convModels.set((all) => ({ ...all, [key]: model || "" }));
export const useConvModel = (key) => useStore(convModels)[key] || "";

/**
 * bot：null 时是目录 Bot 的示例（还没有实例）：只能选模型，不显示 ＋ 菜单和文件权限。
 * onSend(raw)：raw 不给时发输入框里的文字。steer：回复进行中可以接着发（并进那一轮）。
 * alwaysExpanded：true 时输入框始终是展开态（Home 用；Chat 不传，行为不变）。
 * ctl：页面拿到 { openModel, closeSlash }（出错提示里的「换个模型」、引导卡片填入句子）。
 */
export function Composer({ bot, modelKey = bot?.id, text, setText, taRef, placeholder, label, generating = false, stopping = false, sent = false, steer = false, onSend, onStop,
  models, modelsError, reloadModels, defaultModel, account, onAccount, onBotUpdated, onOpenBotSettings, showPerm = true, guide = false, ctl, onNewConversation,
  variant = "default", references = [], onAddReferences, onRemoveReference, referenceBusy = false, onSelectReference,
  onShowOriginal, originalAvailable = false, alwaysExpanded = false }) {
  const own = useRef(null);
  const ta = taRef || own;
  const plusRef = useRef(null);
  const modelRef = useRef(null);
  const permRef = useRef(null);
  const [menu, setMenu] = useState(null); // "plus" | "reference" | "perm" | "model" | null
  const [focused, setFocused] = useState(false);
  const [editorHeight, setEditorHeight] = useState(48);
  const shellRef = useRef(null);
  const promptRef = useRef(null);
  const [perm, setPerm] = useState("");
  const [slashSel, setSlashSel] = useState(0);
  const [slashOff, setSlashOff] = useState(false);
  const { sendKey } = useStore(prefs);
  const convModel = useConvModel(modelKey);
  const botId = bot?.id;
  const openModel = () => requestAnimationFrame(() => setMenu("model"));
  if (ctl) ctl.current = { openModel, closeSlash: () => setSlashOff(true) };

  // —— 文件权限 ——
  useEffect(() => {
    setPerm("");
    if (!botId || !showPerm) return;
    let alive = true;
    api(`/bots/${encodeURIComponent(botId)}/settings`).then((d) => alive && setPerm(d.settings.permission)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [botId, showPerm]);
  const pickPerm = async (p) => {
    if (!(await confirmPermission(p))) return;
    const prev = perm;
    setPerm(p);
    try {
      const d = await api(`/bots/${encodeURIComponent(botId)}/settings`, { method: "PUT", body: { permission: p } });
      setPerm(d.settings.permission);
      saved();
    } catch (e) {
      setPerm(prev);
      failed(e);
    }
  };

  // —— 模型 ——
  const botDefault = bot?.defaultModel || "";
  const effective = convModel || botDefault || defaultModel || (models && models[0]) || "";
  // 模型资料（滑块要用）先取好，打开选择器时不用等
  useEffect(() => {
    if (models && models.length) prefetchModelInfo();
  }, [!!(models && models.length)]);
  const pickModel = async (m) => {
    try {
      if (botId) await api(`/bots/${encodeURIComponent(botId)}/chat/model`, { method: "PUT", body: { model: m } });
      setConvModel(modelKey, m);
      if (botId) {
        saved();
        markDone("model");
      }
    } catch (e) {
      failed(e);
    }
  };
  const setBotDefault = async () => {
    try {
      const r = await api(`/bots/${encodeURIComponent(botId)}`, { method: "PUT", body: { defaultModel: effective } });
      await api(`/bots/${encodeURIComponent(botId)}/chat/model`, { method: "PUT", body: { model: "" } });
      setConvModel(modelKey, "");
      onBotUpdated?.(r.bot);
      saved();
      markDone("model");
    } catch (e) {
      failed(e);
    }
  };
  const plusItems = bot ? [
    { label: t("chat.menu.switchModel"), onSelect: openModel },
    ...(showPerm ? [{ label: t("chat.perm.menu"), onSelect: () => setMenu("perm") }] : []),
    { sep: true },
    // 开始新的一段对话：和右上角新建按钮一样（不发消息）；回复进行中置灰，悬停说明原因
    { label: t("chat.menu.newConv"), note: "/new", disabled: generating, title: generating ? t("chat.newConv.busy") : undefined, onSelect: () => (onNewConversation ? onNewConversation() : onSend("/new")) },
    {
      label: t("chat.menu.reset"),
      note: "/reset",
      onSelect: async () => {
        if (await confirmSheet({ title: t("chat.reset.title"), body: t("chat.reset.body", { name: bot.name }), confirmLabel: t("chat.reset.confirm"), danger: true })) onSend("/reset");
      },
    },
    // 存成技能：把刚才做成的事整理成草稿卡（skills/drafts.ts）
    { label: t("mySkills.menu"), note: "/skill", onSelect: () => onSend("/skill") },
    { label: t("chat.menu.status"), note: "/status", onSelect: () => onSend("/status") },
    { label: t("chat.menu.allCommands"), note: "/help", onSelect: () => onSend("/help") },
  ] : frontendOnly ? [
    { label: t("chat.menu.switchModel"), onSelect: openModel },
    { label: t("chat.menu.newConv"), note: "/new", onSelect: () => onNewConversation?.() },
  ] : null;
  /** 技能与应用里点了一项：插进输入框（不丢草稿），选中「帮我」后面的省略号 */
  const pickUsable = (p) => {
    setMenu(null);
    const r = insertPhrase(text, ta.current, p.text, { start: p.start, end: p.end });
    setText(r.text);
    if (p.reference) onSelectReference?.(p.reference);
    setSlashOff(true);
    requestAnimationFrame(() => autoGrow(ta.current));
    focusRange(ta.current, r.start, r.end);
  };
  // An @ after whitespace opens the same command source picker. The selection
  // replaces that @, rather than appending a second prompt fragment after it.
  const pickReference = (p) => {
    const el = ta.current;
    const draft = el?.value ?? text;
    const cursor = el?.selectionStart ?? draft.length;
    const at = draft.lastIndexOf("@", cursor);
    if (at < 0 || (at > 0 && !/\s/.test(draft[at - 1]))) return pickUsable(p);
    const next = draft.slice(0, at) + p.text + draft.slice(cursor);
    setText(next);
    if (p.reference) onSelectReference?.(p.reference);
    setMenu(null);
    setSlashOff(true);
    requestAnimationFrame(() => autoGrow(el));
    focusRange(el, at + p.start, at + p.end);
  };

  // —— 斜杠命令菜单 ——
  const slashQuery = /^\/\S*$/.test(text) && !slashOff ? text.toLowerCase() : null;
  const slashHits = slashQuery !== null ? commands().filter(([c]) => c.startsWith(slashQuery)) : [];
  const slashOpen = slashHits.length > 0 && !(slashHits.length === 1 && slashHits[0][0] === text);
  const completeSlash = (cmd) => {
    setText(cmd === "/model" ? "/model " : cmd);
    setSlashOff(cmd === "/model");
    ta.current?.focus();
  };

  const insertNewline = () => {
    const el = ta.current;
    const draft = el?.value ?? text;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const next = draft.slice(0, start) + "\n" + draft.slice(end);
    if (el) { el.value = next; el.setSelectionRange(start + 1); }
    setText(next);
  };
  const onBeforeEdit = (e) => {
    // Mobile keyboards can emit beforeinput without a keydown. Plaintext
    // newlines must use the same real prompt state as desktop Shift+Enter.
    if (e.isComposing || !["insertParagraph", "insertLineBreak"].includes(e.inputType)) return;
    e.preventDefault();
    if (sendKey !== "mod" && e.inputType === "insertParagraph") onSend();
    else insertNewline();
  };
  const onKey = (e) => {
    if ((e.nativeEvent || e).isComposing || e.keyCode === 229) return;
    if (slashOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        return setSlashSel((s) => (s + 1) % slashHits.length);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        return setSlashSel((s) => (s - 1 + slashHits.length) % slashHits.length);
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        return completeSlash(slashHits[Math.min(slashSel, slashHits.length - 1)][0]);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return setSlashOff(true);
      }
    }
    // 发送键（设置 › 常规 › 发送消息）：Enter 发送、Shift+Enter 换行；或 ⌘/Ctrl+Enter 发送、Enter 换行
    if (e.key === "Enter" && !e.shiftKey && (sendKey !== "mod" || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSend();
    } else if (e.key === "Enter") {
      // Avoid browser-generated nested divs inside plaintext contenteditable.
      e.preventDefault();
      insertNewline();
    } else if (e.key === "Escape" && generating) {
      e.preventDefault();
      onStop();
    }
  };

  const key = sendKey === "mod" ? MOD_ENTER : "Enter";
  const permMap = perms();
  const permChip = showPerm && bot && permMap[perm];
  const hero = variant === "discover-hero";
  const bindEditor = (el) => {
    promptRef.current = bindComposerEditor(el);
    if (taRef) taRef.current = el;
    else own.current = el;
  };
  useEffect(() => {
    const editor = ta.current;
    if (editor && composerText(editor) !== (text || "")) {
      editor.textContent = text || "";
    }
  }, [text]);
  const onEditorInput = (e) => {
    const draft = composerText(e.currentTarget);
    setText(draft);
    setSlashOff(false);
    setSlashSel(0);
    const cursor = e.currentTarget.selectionStart ?? draft.length;
    if (/(^|\s)@$/.test(draft.slice(0, cursor))) setMenu("reference");
    else if (menu === "reference") setMenu(null);
  };
  useEffect(() => {
    // Opening the Add/Model menu expands the shell, but closing a menu without
    // editing should return to initial. Do not leave it stuck expanded.
    if (!menu && !(text || "").trim() && promptRef.current !== document.activeElement) {
      setFocused(false);
    }
  }, [menu, text, focused]);
  const expanded = alwaysExpanded || focused || !!(text || "").trim() || !!menu || (hero && references.length > 0);
  const editorPlaceholder = expanded ? (hero ? placeholder || "Create anything..." : "Create anything...") : "Create a visual identity";
  useEffect(() => {
    const editor = ta.current;
    if (!editor) return;
    const height = Math.min(192, Math.max(48, editor.scrollHeight));
    setEditorHeight((current) => current === height ? current : height);
  }, [text, focused, menu, references.length]);
  useEffect(() => {
    // The host's existing scroll-to-bottom control uses --composer-h.
    // Match it to the actual animated shell so longer prompts don't cover
    // messages; keep the source's 116px baseline for a normal prompt.
    const container = shellRef.current?.closest(".chat");
    if (!container) return;
    container.style.setProperty("--composer-h", (expanded ? 116 + editorHeight - 48 : 52) + "px");
    return () => container.style.removeProperty("--composer-h");
  }, [expanded, editorHeight]);
  return html`<${Compressor} expanded=${expanded} hero=${hero} guide=${guide}
    text=${text} placeholder=${editorPlaceholder} extraHeight=${editorHeight - 48}
    shellRef=${shellRef} plusRef=${plusRef} modelRef=${modelRef}
    bindEditor=${bindEditor} onBeforeEdit=${onBeforeEdit} onEditorInput=${onEditorInput}
    onKey=${onKey} setFocused=${setFocused}
    add=${{ enabled: !!plusItems, open: menu === "plus", onToggle: () => { setFocused(true); setMenu(menu === "plus" ? null : "plus"); } }}
    model=${{ text: convModel ? shortModel(effective) : "Auto",
      detail: !convModel && effective ? shortModel(effective) : undefined,
      title: effective ? t("chat.composer.currentModel", { model: effective }) : t("chat.composer.pickModel"),
      open: menu === "model", onToggle: () => { setFocused(true); setMenu(menu === "model" ? null : "model"); } }}
    send=${{
      label: generating ? t("chat.composer.stop") : hero ? "Generate" : t("chat.composer.send"),
      title: generating ? t("chat.composer.stopTitle") : hero ? "Generate" : t("chat.composer.sendTitle", { key }),
      disabled: generating ? stopping : !hero && !text.trim(),
      busy: stopping, onClick: generating ? onStop : () => onSend(),
      status: generating ? (stopping ? html`<${Spinner} />` : html`<${Icon} name="stop" size="md" />`) : undefined,
      steer: steer && generating && text.trim() && !text.trim().startsWith("/") && !stopping
        ? { title: t("chat.composer.steerTitle", { key }), label: t("chat.composer.steer"), onClick: () => onSend(),
          icon: html`<${Icon} name="arrowUp" size="sm" />` } : undefined,
    }}
    referenceImages=${{ items: references, busy: referenceBusy, onAdd: onAddReferences,
      onRemove: onRemoveReference, onShowOriginal, originalAvailable,
      closeIcon: html`<${Icon} name="close" size="xs" />`, addIcon: html`<${Icon} name="plus" size="sm" />`,
    }} />
    ${slashOpen && ta.current && html`<${Popover} anchor=${ta.current} prefer="up" width=${320} class="compressor-pop" keepFocus label=${t("chat.commandsLabel")} onClose=${() => setSlashOff(true)}>
      <ul role="listbox" aria-label=${t("chat.commandsLabel")}>
        ${slashHits.map(([c, d], i) => html`<li role="option" aria-selected=${i === slashSel} class=${`explained${i === Math.min(slashSel, slashHits.length - 1) ? " sel" : ""}`}
          onPointerDown=${(e) => e.preventDefault()} onPointerMove=${() => setSlashSel(i)} onClick=${() => completeSlash(c)}>
          <span class="v">${c}</span><span class="n">${d}</span>
        </li>`)}
      </ul>
    <//>`}
    ${menu === "plus" && plusItems && html`<${ComposerCommand} anchor=${plusRef.current} bot=${bot} perm=${perm} onPick=${pickUsable} onClose=${() => setMenu(null)} actions=${plusItems}
      onOpenSkills=${() => onOpenBotSettings?.(botId, "skills")} onOpenApps=${() => (location.hash = "#/apps")} />`}
    ${menu === "reference" && ta.current && html`<${ComposerCommand} anchor=${ta.current} bot=${bot} perm=${perm} onPick=${pickReference} onClose=${() => setMenu(null)}
      onOpenSkills=${() => onOpenBotSettings?.(botId, "skills")} onOpenApps=${() => (location.hash = "#/apps")} />`}
    ${menu === "perm" && permChip && html`<${Menu} anchor=${permRef.current} prefer="up" width=${280} class="compressor-pop" label=${t("chat.perm.menu")} onClose=${() => setMenu(null)}
      items=${[
        { group: t("chat.perm.menu") },
        ...Object.entries(permMap).map(([k, p]) => ({ label: p.label, note: p.note, icon: p.icon, danger: p.danger, cur: k === perm, onSelect: () => k !== perm && pickPerm(k) })),
        { sep: true },
        { label: t("chat.perm.more"), onSelect: () => onOpenBotSettings?.(botId, "permission") },
      ]} />`}
    ${menu === "model" && html`<${ModelPicker} anchor=${modelRef.current} class="compressor-pop" prefer="up" align="right" models=${models} error=${modelsError} onRetry=${reloadModels}
      current=${convModel || botDefault || defaultModel} onPick=${pickModel} onClose=${() => setMenu(null)} account=${account} onAccount=${onAccount || (() => {})}
      reset=${{ label: t("chat.model.followBot"), note: shortModel(botDefault || defaultModel) || t("common.auto"), onSelect: () => pickModel("") }}
      foot=${bot ? { label: t("chat.model.setDefault"), disabled: !effective || sameModel(effective, botDefault), onClick: setBotDefault } : undefined} />`}`;
}

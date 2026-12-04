// 机器人设置的「应用」一节：这个机器人能用哪些已连接的应用、每个应用里的哪些工具。
// 默认「使用全部已连接的应用」（之后新连的也算）；关掉后只用选定的。每个应用可以展开，按工具开关，
// 工具旁写着它的类别（只读 / 写入 / 删除 / 对外发送）；点过「以后这个工具都允许」的在这里能看到、能撤销。
// 应用页的「谁能用」是同一份设置的另一头：应用那边没把这个机器人算进去的，这里勾不了。
import { useEffect, useState } from "react";
import {html, Button, Check, Icon, Spinner} from "./ui.js";
import { Switch } from "./switch.js";
import { AppMark } from "./app-mark.js";
import { ATTENTION, appLabel, appsStore, loadApps, openConnect, openCustom, repairActions, stateText, stateTone } from "../lib/apps.js";
import { useStore } from "../lib/store.js";
import { t, useLang } from "../lib/i18n.js";
import { appExample, fillChat } from "../lib/usage.js";

/** 一次最多直接列出这么多工具，其余的展开「显示全部」再看（上百个工具的服务器不把设置页撑得没法滚） */
const TOOLS_SHOWN = 40;

function ToolRows({ view, apps, onChange }) {
  const [all, setAll] = useState(false);
  const off = apps.toolsOff[view.key] || [];
  const granted = apps.alwaysAllow[view.key] || {};
  const tools = all ? view.tools : view.tools.slice(0, TOOLS_SHOWN);
  const toggle = (name, on) => {
    const next = on ? off.filter((x) => x !== name) : [...off, name];
    const toolsOff = { ...apps.toolsOff };
    if (next.length) toolsOff[view.key] = next;
    else delete toolsOff[view.key];
    onChange({ ...apps, toolsOff });
  };
  const revoke = (name) => {
    const rest = { ...granted };
    delete rest[name];
    const alwaysAllow = { ...apps.alwaysAllow };
    if (Object.keys(rest).length) alwaysAllow[view.key] = rest;
    else delete alwaysAllow[view.key];
    onChange({ ...apps, alwaysAllow });
  };
  return html`<ul className="apps-tools in-bot">
    ${tools.map((x) => html`<li key=${x.name}>
      <${Check} value=${!off.includes(x.name)} onChange=${(v) => toggle(x.name, v)}><span className="apps-tool-text"><span className="apps-tool-name mono">${x.title || x.name}</span>${x.description && html`<span className="hint">${x.description}</span>`}</span><//>
      <span className="apps-tool-side">
        <span className="badge">${t(`apps.category.${x.category}`)}</span>
        ${granted[x.name] === x.hash && html`<span className="apps-granted">${t("apps.bot.always")}<button type="button" className="text" onClick=${() => revoke(x.name)}>${t("apps.bot.revoke")}</button></span>`}
      </span>
    </li>`)}
    ${!all && view.tools.length > TOOLS_SHOWN && html`<li><button type="button" className="text" onClick=${() => setAll(true)}>${t("apps.bot.showAll", { n: view.tools.length })}</button></li>`}
  </ul>`;
}

export function BotApps({ bot, apps, readonly = false, onPut, onOpenApps, onOpenSettings }) {
  const lang = useLang();
  const s = useStore(appsStore);
  const [open, setOpen] = useState("");
  useEffect(() => {
    loadApps();
  }, []);
  // 目录 Bot 没声明「使用你授权的账号」这项权限：它用不了任何应用
  const barred = !!bot.app && !(bot.app.permissions || []).includes("accounts");
  const usable = s.apps.filter((v) => (v.custom ? v.enabled : v.accounts.length > 0));
  const reachable = (v) => v.access === "all" || v.access.includes(bot.id);
  const mine = usable.filter((v) => reachable(v) && (apps.mode === "all" || apps.selected.includes(v.key)));
  const attention = mine.some((v) => ATTENTION.includes(v.state));
  const setMode = (allOn) => onPut({ apps: allOn ? { ...apps, mode: "all" } : { ...apps, mode: "selected", selected: usable.filter(reachable).map((v) => v.key) } });
  const pick = (key, on) => onPut({ apps: { ...apps, selected: on ? [...new Set([...apps.selected, key])] : apps.selected.filter((x) => x !== key) } });
  const fix = (v, id) => {
    if (id === "network") return onOpenSettings?.("network");
    if (id === "logs") return onOpenSettings?.("troubleshoot");
    if (v.custom) return openCustom(v.accounts[0].id);
    const account = v.accounts.find((a) => a.state === v.state) || v.accounts[0];
    openConnect(v.app, { accountId: account?.id });
  };
  return html`<div className="list-head" id="bot-apps">${t("apps.bot.head")}${attention && html`<span className="dot warn apps-head-dot" title=${t("apps.attention")}></span>`}</div>
    ${barred && html`<p className="set-note">${t("apps.bot.barred")}</p>`}
    ${!barred && html`<div className="list">
      <div className="row"><div className="who"><div className="name">${t("apps.bot.useAll")}</div><div className="sub">${t(apps.mode === "all" ? "apps.bot.useAllSub" : "apps.bot.selectedSub")}</div></div>
        <div className="ctl"><${Switch} value=${apps.mode === "all"} label=${t("apps.bot.useAll")} onChange=${setMode} /></div></div>
      ${!s.loaded && html`<div className="row"><${Spinner} /></div>`}
      ${s.loaded && usable.map((v) => {
        const name = appLabel(v, s.catalog, lang);
        const can = reachable(v);
        const on = can && (apps.mode === "all" || apps.selected.includes(v.key));
        const tools = v.tools.length;
        const expanded = open === v.key;
        const actions = ATTENTION.includes(v.state) ? repairActions(v.state, { custom: v.custom, method: v.accounts[0]?.method }) : [];
        return html`<div key=${v.key} className=${`row apps-bot-row${on ? "" : " off"}`}>
          <${AppMark} app=${v.custom ? undefined : v.app} name=${name} size="sm" />
          <div className="who">
            ${apps.mode === "selected" ? html`<${Check} class="apps-bot-name" value=${on} disabled=${!can} onChange=${(v) => pick(v.key, v)}><span className="name">${name}</span><//>` : html`<label className="sheet-check apps-bot-name"><span className="name">${name}</span></label>`}
            <div className="sub"><span className=${`apps-state ${stateTone(v.state)}`}>${stateText(v.state, tools)}</span>${!can ? ` · ${t("apps.bot.notShared")}` : ""}</div>
            ${on && (() => {
              // 「试试这样说」：应用连上就能用，不经过重启，所以这里不另标生效状态（连接状态就在上一行）
              const example = appExample(v, name, readonly);
              return html`<button type="button" className="text skill-try" title=${t("chat.use.fillTitle")} onClick=${() => fillChat(bot.id, example)}>${t("chat.use.try", { example })}</button>`;
            })()}
          </div>
          <div className="ctl">
            ${actions.map((a) => html`<${Button} key=${a.id} size="sm" onClick=${() => fix(v, a.id)}>${a.label}<//>`)}
            ${on && tools > 0 && html`<button type="button" className="icon-btn" aria-expanded=${expanded} aria-label=${t("apps.bot.tools", { name })} title=${t("apps.bot.tools", { name })} onClick=${() => setOpen(expanded ? "" : v.key)}><${Icon} name=${expanded ? "chevDown" : "chevRight"} size="sm" /></button>`}
          </div>
          ${on && expanded && html`<${ToolRows} view=${v} apps=${apps} onChange=${(next) => onPut({ apps: next })} />`}
        </div>`;
      })}
      ${s.loaded && !usable.length && html`<div className="row"><div className="who"><div className="sub">${t("apps.bot.none")}</div></div></div>`}
      <div className="row"><div className="who"></div><div className="ctl"><${Button} onClick=${onOpenApps}>${t("apps.bot.more")}<//></div></div>
    </div>`}`;
}

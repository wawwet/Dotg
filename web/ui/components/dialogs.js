// 弹窗总入口：全局一个（main.js 挂一次）。一个槽 dialog，分两层：app 在下（connect/manage/custom)，confirm 在上——
// confirm 经常在应用弹窗里打开（断开连接、执行本地命令），所以两层不能合成一个值；
// 样子是一套：都走 Sheet，内容区 .body、底部按钮 .actions 都在 design/components/sheet.css。
import { createElement as h } from "react";
import { useRef, useState } from "react";
import htm from "htm";
import { Button, Sheet } from "./ui.js";
import { Switch } from "./switch.js";
import { dialog, useStore } from "../lib/store.js";
import { appsStore, closeAppDialog } from "../lib/apps.js";
import { usePresence } from "../design/motion.js";
import { t } from "../lib/i18n.js";
import { ConnectSheet, ManageSheet } from "./app-dialogs.js";
import { CustomConnectorSheet } from "./custom-connector.js";
import { KreaIntegrationDialog } from "./krea-integration-dialog.js";
const html = htm.bind(h);

export function DialogHost({ bots, chatBot, onOpenSettings }) {
  const cur = useStore(dialog);
  const last = useRef(cur.confirm);
  if (cur.confirm) last.current = cur.confirm;
  const { mounted, leaving } = usePresence(!!cur.confirm);
  const [, bump] = useState(0);
  const s = useStore(appsStore);
  const d = last.current;
  const done = (v) => {
    if (leaving) return;
    dialog.set((prev) => ({ ...prev, confirm: null }));
    d.resolve(v);
  };
  const close = () => {
    // 回到管理弹窗的场合（从管理里点了修复、添加账号）不做：关了就是关了，清单已经是最新的
    closeAppDialog();
  };
  const app = cur.app;
  return html`${app && s.loaded && html`${app.kind === "connect" && html`<${ConnectSheet} key=${`${app.app}:${app.accountId || ""}`} dialog=${app} catalog=${s.catalog} apps=${s.apps} chatBot=${chatBot} onClose=${close} />`}
    ${app.kind === "manage" && html`<${ManageSheet} key=${app.key} dialog=${app} catalog=${s.catalog} apps=${s.apps} bots=${bots} onClose=${close} onOpenSettings=${onOpenSettings} />`}
    ${app.kind === "custom" && (app.id
      ? html`<${CustomConnectorSheet} key=${app.id} id=${app.id} apps=${s.apps} full=${s.customCount >= s.maxCustom} chatBot=${chatBot} onClose=${close} />`
      : html`<${KreaIntegrationDialog} key="new" full=${s.customCount >= s.maxCustom} chatBot=${chatBot} onClose=${close} />`)}`}
  ${mounted && d && html`<${Sheet} title=${d.title} leaving=${leaving} closable=${false} onClose=${() => done(false)}>
    ${d.body && html`<p className="body">${d.body}</p>`}
    ${d.check && html`<label className="sheet-check"><${Switch} label=${d.check.label} value=${d.check.value} onChange=${(v) => { d.check.value = v; bump((x) => x + 1); }} /><span>${d.check.label}</span></label>`}
    <div className="actions">
      <${Button} variant=${d.cancelVariant} data-autofocus onClick=${() => done(false)}>${d.cancelLabel || t("common.cancel")}<//>
      <${Button} variant=${d.confirmVariant || (d.danger ? "danger" : "primary")} onClick=${() => done(true)}>${d.confirmLabel || t("common.confirm")}<//>
    </div>
  <//>`}`;
}

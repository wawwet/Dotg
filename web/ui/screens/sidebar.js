// 侧栏 280（参考 Grok Bot，宽度可以拖右边的分隔条调整）：顶部收起按钮靠左、搜索和新建靠右（见 SideActions），
// 机器人行（头像 + 名称 + 时间 + 一行预览；悬停出现"更多"，和右键是同一份菜单），左下角账户（点头像打开菜单，余额在设置 › 模型中的 Modelflare 账户区 中展示）。
// 侧栏收起后，同样三个按钮浮在主区左上角（SideRail）。
// 新建在主区的新建页（screens/new-bot.js）；新建页打开时，机器人列表末尾（建好后它就在这）有一行占位，跟着显示头像和名字。
// 机器人和群聊的增删：新行淡入并定位到它（新机器人的头像打个招呼），删掉的行淡出（design/motion.js 的 useListPresence）。
// 群聊排在机器人后面（screens/group.js）；有两个以上机器人时，新建按钮是一个菜单（机器人 / 群聊）。
// 顶部按钮下面是固定的导航（和设置导航同一种行）：「发现」「定时」，有事在等你时下面多一行「需要你 N」（没事时没有这一行）；
// 导航之下才是可滚动的分组列表（lib/sections.js）：默认「我的」和「上新」，用户可以新建、改名、删除分组，拖分组标题上下排；
// 机器人、群聊和目录 Bot 的行可以拖到别的分组（或用行菜单里的「移到分组」）。分组标题点一下折叠。
// 有事在等的机器人，行的第二行换成最早那件事。
import { useEffect, useRef, useState } from "preact/hooks";
import { html, Icon, IconButton, Menu, Popover, Skeleton, Spinner } from "../components/ui.js";
import { BotAvatar } from "../components/avatar.js";
import { UserAvatar, accountIdentity } from "../components/user-avatar.js";
import { GuidePill } from "../components/guide.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";
import { updateActionLabel, updateError } from "../components/app-update.js";
import { confirmSheet, failed, toast, useStore } from "../lib/store.js";
import { deleteBot } from "../lib/bots.js";
import { useListPresence } from "../design/motion.js";
import { newBotDraft } from "./new-bot.js";
import { fmtAgo } from "../lib/format.js";
import { t, useLang } from "../lib/i18n.js";
import { NeedsRow } from "./needs-you.js";
import { catalogSeen, locallyRemoved, tr } from "../lib/catalog.js";
import { addSection, defaultLayout, deleteSection, keyOfBot, keyOfEntry, keyOfGroup, loadSideLayout, markSideLayoutPruned, moveItem, moveSection, place, prune, renameSection, saveSideLayout, sectionOf, sideFold, sideLayout, sideLayoutLoaded, sideLayoutPruned, toggleSideFold } from "../lib/sections.js";
import { resumeAccountLogin } from "../lib/account-login.js";
import { AccountLogin } from "./onboarding.js";
import { CommunityLinks } from "../components/community.js";
import { previewText } from "../lib/errors.js";
import { appsStore } from "../lib/apps.js";
import { openFeedback } from "../lib/feedback.js";
import { ScheduledButton } from "./scheduled.js";
import { GroupAvatars } from "./group.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * 左下角账户区（第 12、10、19 项）：
 * - 头像 + 昵称常驻，整行可点，向上展开菜单：设置、连接应用、意见和反馈（应用内弹窗，components/feedback.js）、检查更新。
 *   退出登录放在设置 › 常规底部的账户区域；设置入口还有 ⌘, 快捷键，账户行旁边不再单独摆齿轮。
 *   菜单贴着整个账户区往上开、和账户区一样宽。
 * - 余额和 Bot 额度在设置 › 模型中的 Modelflare 账户区 顶部直接展示，账户行只保留头像、昵称和菜单入口。
 * - 用自己的 API Key、没登录 Modelflare 时，账户行上面是"登录 Modelflare"的独立入口，不显示不存在的余额。
 * - 余额加载中 / 读取失败不显示成 0；登录后优先显示缓存资料；没有可显示资料时使用 Modelflare 账号，不显示本地账户占位。
 * - 账户行和菜单顶部用同一份名称和头像（components/user-avatar.js 的 accountIdentity）：昵称 → 自设用户名 → 完整邮箱 →「Modelflare 账号」；
 *   菜单副标题是邮箱（名称是昵称或用户名时）或「Modelflare 账号」。名称、副标题单行，末尾省略，悬停看全称。
 */
export function AccountButton({ account, onSettings, update, onUpdateChanged }) {
  // 连接应用：侧栏和设置页的账户菜单都有这一项，直接改地址（main.js 的路由）；提醒点读共享的应用状态
  const appsAttention = useStore(appsStore).attention;
  const onApps = () => {
    location.hash = "/apps";
  };
  const [open, setOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const updateRequest = useRef(false);
  const [check, setCheck] = useState(""); // 这次手动检查的结果：checking / latest / failed（没检查过时为空，不说"已是最新"）
  const ref = useRef(null);
  const stackRef = useRef(null);
  const updateRef = useRef(null);
  const [blockedHint, setBlockedHint] = useState(false);
  const hintTimer = useRef(null);
  useEffect(() => {
    if (!blockedHint) return;
    const close = (e) => { if (!updateRef.current?.contains(e.target)) setBlockedHint(false); };
    hintTimer.current = setTimeout(() => setBlockedHint(false), 3000);
    document.addEventListener("pointerdown", close);
    return () => { clearTimeout(hintTimer.current); document.removeEventListener("pointerdown", close); };
  }, [blockedHint]);
  useEffect(() => { if (!update?.busy) setBlockedHint(false); }, [update?.busy]);
  const signedIn = account?.state === "signed_in";
  useEffect(() => resumeAccountLogin(account), [account?.state]);
  const id = accountIdentity(account);
  const me = id.name;
  const profileLoading = signedIn && !(account.profileCached ?? !!(account.name || account.avatar)) && (account.profileState === "loading" || (!account.profileState && !account.profileReady && !account.error));
  const profileFailed = signedIn && (account.profileState === "error" || (!account.profileState && !!account.error));
  const retryProfile = () => { setOpen(false); window.dispatchEvent(new Event("amb-account-refresh")); };
  const changed = () => window.dispatchEvent(new Event("amb-connection-change"));
  const phase = update?.phase;
  const ready = phase === "ready";
  const updateWorking = ["checking", "downloading", "installing"].includes(phase);
  const runUpdate = async () => {
    if (updateRequest.current || updateWorking) return;
    if (ready && update?.busy) { setBlockedHint(true); clearTimeout(hintTimer.current); hintTimer.current = setTimeout(() => setBlockedHint(false), 3000); return; }
    setOpen(false);
    // 有新版本：已下载好的按"重启更新"（有任务在跑时服务端会拒绝）；没下载的开始下载；不支持应用内更新的打开下载页
    if (!update?.supported) return void window.open(update?.downloadUrl || update?.releaseUrl || "https://github.com/modelflare-ai/AnyModelBot/releases", "_blank", "noopener");
    updateRequest.current = true;
    setUpdating(true);
    try {
      await api(`/update/${ready ? "install" : "download"}`, { method: "POST", body: {} });
    } catch (e) {
      failed(updateError(e));
    } finally {
      updateRequest.current = false;
      setUpdating(false);
      onUpdateChanged?.();
    }
  };
  const checkUpdate = async () => {
    // 已下载好的「重启并更新到 …」直接重启（有任务在运行时 runUpdate 只说明原因）
    if (update?.available || ready) return runUpdate();
    if (!update?.supported) { setOpen(false); return void window.open(update?.releaseUrl || "https://github.com/modelflare-ai/AnyModelBot/releases", "_blank", "noopener"); }
    setCheck("checking");
    try {
      const result = await api("/update/check", { method: "POST", body: {} });
      setCheck(result.error ? "failed" : result.available ? "" : "latest");
    } catch {
      setCheck("failed");
    } finally {
      onUpdateChanged?.();
    }
  };
  const checkLabel = check === "checking" || phase === "checking" ? t("firstUse.checking")
    : updateWorking || ready || update?.available ? updateActionLabel(update)
    : check === "failed" ? t("firstUse.updateFailed")
    : check === "latest" ? t("firstUse.latest")
    : t("firstUse.checkUpdate");
  const showUpdate = update?.available || ["downloading", "installing", "ready"].includes(phase);
  const updateLabel = updateActionLabel(update);
  return html`<div class="account-stack" ref=${stackRef}>
    ${!signedIn && account && account.state !== "unavailable" && html`<${AccountLogin} inline manual=${!!account.manualLogin} />`}
    <div class=${`account-row${open ? " on" : ""}`}>
      <div class=${`account${open ? " on" : ""}`}>
        <button type="button" class="account-identity" ref=${ref} title=${me} aria-label=${t("firstUse.accountMenu", { name: me })} aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen((v) => !v)}>
          <${UserAvatar} name=${me} tone=${id.key} src=${id.avatar} fallback=${id.logo} loading=${profileLoading} class="me" /><span class="side-reference-user-text"><span class=${`who${profileLoading ? " connecting" : ""}`}>${profileLoading ? t("account.profile.connecting") : me}</span><span class="side-reference-user-sub">${id.sub}</span></span>
        </button>
        ${appsAttention && html`<span class="dot warn account-dot" title=${t("apps.attention")}></span>`}
        ${profileFailed && html`<button type="button" class="icon-btn account-retry" title=${t("account.profile.retryHint")} aria-label=${t("account.profile.retry")} onClick=${retryProfile}><${Icon} name="refresh" size="sm" /></button>`}
        <button type="button" class="account-menu-toggle" aria-label=${t("firstUse.accountMenu", { name: me })} aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen((v) => !v)}><${Icon} name="chevDown" size="xs" class="account-chevron" /></button>
      </div>
      ${showUpdate && html`<div class="side-update-wrap" ref=${updateRef}><button type="button" class="icon-btn side-update" title=${updateLabel} aria-label=${updateLabel}
        aria-disabled=${!!(updating || updateWorking || (ready && update?.busy))} aria-describedby=${blockedHint ? "update-busy-hint" : undefined} aria-busy=${updating || updateWorking} onClick=${runUpdate}>
        ${updating || updateWorking ? html`<${Spinner} />` : html`<${Icon} name=${ready ? "refresh" : "down"} size="md" />`}
      </button>${blockedHint && html`<${Popover} class="update-reason-pop" anchor=${updateRef.current} prefer="up" align="right" width=${300} keepFocus label=${t("updates.busy")} onClose=${() => setBlockedHint(false)}><div id="update-busy-hint" class="update-busy-hint" role="status">${t("updates.busy")}</div><//>`}</div>`}
    </div>
    ${open && html`<${Popover} class="account-popover" anchor=${stackRef.current} trigger=${ref.current} prefer="up" width=${Math.max(stackRef.current?.offsetWidth || 0, 280)} label=${t("sidebar.account")} onClose=${() => setOpen(false)}>
      <div class="account-menu-head">
        <${UserAvatar} name=${me} tone=${id.key} src=${id.avatar} fallback=${id.logo} loading=${profileLoading} class="account-menu-avatar" />
        <div class="account-menu-identity"><span class="name" title=${me}>${me}</span><span class="hint" title=${id.sub}>${id.sub}</span></div>
      </div>
      <div class="account-menu primary" role="menu">
        ${profileFailed && html`<button type="button" role="menuitem" onClick=${retryProfile}><span class="menu-icon"><${Icon} name="refresh" size="md" /></span><span class="menu-label">${t("account.profile.reload")}</span></button>`}
        <button type="button" role="menuitem" onClick=${() => { setOpen(false); onSettings?.(); }}>
          <span class="menu-icon"><${Icon} name="gear" size="md" /></span><span class="menu-label">${t("sidebar.settings")}</span><kbd>${isMac ? "⌘," : "Ctrl+,"}</kbd></button>
        <button type="button" role="menuitem" onClick=${() => { setOpen(false); onApps?.(); }}>
          <span class="menu-icon"><${Icon} name="link" size="md" /></span><span class="menu-label">${t("apps.menu")}</span>${appsAttention && html`<span class="dot warn" title=${t("apps.attention")}></span>`}</button>
        <button type="button" role="menuitem" aria-haspopup="dialog" onClick=${() => { setOpen(false); openFeedback(); }}>
          <span class="menu-icon"><${Icon} name="chat" size="md" /></span><span class="menu-label">${t("firstUse.feedback")}</span></button>
        <div class="account-community" role="group" aria-label=${t("firstUse.community")}>
          <span class="menu-icon"><${Icon} name="chats" size="md" /></span><span class="menu-label">${t("firstUse.community")}</span>
          <${CommunityLinks} icons role="menuitem" onPick=${() => setOpen(false)} /></div>
        <button type="button" role="menuitem" disabled=${check === "checking" || updating || updateWorking || (ready && update.busy)} title=${ready && update.busy ? t("updates.busy") : ""} onClick=${checkUpdate}>
          <span class="menu-icon"><${Icon} name="refresh" size="md" /></span><span class="menu-label" role="status">${checkLabel}${ready && update.busy && html`<small class="update-disabled-reason">${t("updates.busy")}</small>`}</span>${update?.available && html`<span class="dot new"></span>`}</button>
      </div>
    <//>`}
  </div>`;
}

// Full sidebar reference: reproduce the provided trigger and four primary menu icons
// without copying a second set of routes, conversations or application state.
const SIDEBAR_REFERENCE_PATHS = {
  board: [
    "M4 4H20V20H4V4Z",
    "M8 4V20M4 9H20M12 9V20",
  ],
  // Provided Chat / "New side chat" bubble: preserve the source SVG path data.
  chat: [
    "M21.5 12C21.5 17.2467 17.2467 21.5 12 21.5C10.3719 21.5 8.8394 21.0904 7.5 20.3687C5.63177 19.362 4.37462 20.2979 3.26592 20.4658C3.09774 20.4913 2.93024 20.4302 2.80997 20.31C2.62741 20.1274 2.59266 19.8451 2.6935 19.6074C3.12865 18.5818 3.5282 16.6382 2.98341 15C2.6698 14.057 2.5 13.0483 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12Z",
    "M12.1257 12H12.0007M8.125 12H8M16.125 12H16M12.2507 12C12.2507 12.1381 12.1388 12.25 12.0007 12.25C11.8627 12.25 11.7507 12.1381 11.7507 12C11.7507 11.8619 11.8627 11.75 12.0007 11.75C12.1388 11.75 12.2507 11.8619 12.2507 12ZM8.25 12C8.25 12.1381 8.13807 12.25 8 12.25C7.86193 12.25 7.75 12.1381 7.75 12C7.75 11.8619 7.86193 11.75 8 11.75C8.13807 11.75 8.25 11.8619 8.25 12ZM16.25 12C16.25 12.1381 16.1381 12.25 16 12.25C15.8619 12.25 15.75 12.1381 15.75 12C15.75 11.8619 15.8619 11.75 16 11.75C16.1381 11.75 16.25 11.8619 16.25 12Z",
  ],
  // Provided Discover / "All" 2 × 2 square grid with squared stroke caps.
  discover: [
    "M13.6903 19.4567C13.5 18.9973 13.5 18.4149 13.5 17.25C13.5 16.0851 13.5 15.5027 13.6903 15.0433C13.944 14.4307 14.4307 13.944 15.0433 13.6903C15.5027 13.5 16.0851 13.5 17.25 13.5C18.4149 13.5 18.9973 13.5 19.4567 13.6903C20.0693 13.944 20.556 14.4307 20.8097 15.0433C21 15.5027 21 16.0851 21 17.25C21 18.4149 21 18.9973 20.8097 19.4567C20.556 20.0693 20.0693 20.556 19.4567 20.8097C18.9973 21 18.4149 21 17.25 21C16.0851 21 15.5027 21 15.0433 20.8097C14.4307 20.556 13.944 20.0693 13.6903 19.4567Z",
    "M13.6903 8.95671C13.5 8.49728 13.5 7.91485 13.5 6.75C13.5 5.58515 13.5 5.00272 13.6903 4.54329C13.944 3.93072 14.4307 3.44404 15.0433 3.1903C15.5027 3 16.0851 3 17.25 3C18.4149 3 18.9973 3 19.4567 3.1903C20.0693 3.44404 20.556 3.93072 20.8097 4.54329C21 5.00272 21 5.58515 21 6.75C21 7.91485 21 8.49728 20.8097 8.95671C20.556 9.56928 20.0693 10.056 19.4567 10.3097C18.9973 10.5 18.4149 10.5 17.25 10.5C16.0851 10.5 15.5027 10.5 15.0433 10.3097C14.4307 10.056 13.944 9.56928 13.6903 8.95671Z",
    "M3.1903 19.4567C3 18.9973 3 18.4149 3 17.25C3 16.0851 3 15.5027 3.1903 15.0433C3.44404 14.4307 3.93072 13.944 4.54329 13.6903C5.00272 13.5 5.58515 13.5 6.75 13.5C7.91485 13.5 8.49728 13.5 8.95671 13.6903C9.56928 13.944 10.056 14.4307 10.3097 15.0433C10.5 15.5027 10.5 16.0851 10.5 17.25C10.5 18.4149 10.5 18.9973 10.3097 19.4567C10.056 20.0693 9.56928 20.556 8.95671 20.8097C8.49728 21 7.91485 21 6.75 21C5.58515 21 5.00272 21 4.54329 20.8097C3.93072 20.556 3.44404 20.0693 3.1903 19.4567Z",
    "M3.1903 8.95671C3 8.49728 3 7.91485 3 6.75C3 5.58515 3 5.00272 3.1903 4.54329C3.44404 3.93072 3.93072 3.44404 4.54329 3.1903C5.00272 3 5.58515 3 6.75 3C7.91485 3 8.49728 3 8.95671 3.1903C9.56928 3.44404 10.056 3.93072 10.3097 4.54329C10.5 5.00272 10.5 5.58515 10.5 6.75 10.5C5.58515 10.5 5.00272 10.5 4.54329 10.3097C3.93072 10.056 3.44404 9.56928 3.1903 8.95671Z",
  ],
  new: [
    "M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z",
    "M12 8V16M16 12H8",
  ],
  files: [
    "M8 7H16.75C18.8567 7 19.91 7 20.6667 7.50559C20.9943 7.72447 21.2755 8.00572 21.4944 8.33329C22 9.08996 22 10.1433 22 12.25C22 15.7612 22 17.5167 21.1573 18.7779C20.7926 19.3238 20.3238 19.7926 19.7779 20.1573C18.5167 21 16.7612 21 13.25 21H12C7.28595 21 4.92893 21 3.46447 19.5355C2 18.0711 2 15.714 2 11V7.94427C2 6.1278 2 5.21956 2.38032 4.53806C2.65142 4.05227 3.05227 3.65142 3.53806 3.38032C4.21956 3 5.1278 3 6.94427 3C8.10802 3 8.6899 3 9.19926 3.19101C10.3622 3.62712 10.8418 4.68358 11.3666 5.73313L12 7",
  ],
  integrations: [
    "M17.25 3V10.5M21 6.75L13.5 6.75",
    "M13.6903 19.4567C13.5 18.9973 13.5 18.4149 13.5 17.25C13.5 16.0851 13.5 15.5027 13.6903 15.0433C13.944 14.4307 14.4307 13.944 15.0433 13.6903C15.5027 13.5 16.0851 13.5 17.25 13.5C18.4149 13.5 18.9973 13.5 19.4567 13.6903C20.0693 13.944 20.556 14.4307 20.8097 15.0433C21 15.5027 21 16.0851 21 17.25C21 18.4149 21 18.9973 20.8097 19.4567C20.556 20.0693 20.0693 20.556 19.4567 20.8097C18.9973 21 18.4149 21 17.25 21C16.0851 21 15.5027 21 15.0433 20.8097C14.4307 20.556 13.944 20.0693 13.6903 19.4567Z",
    "M3.1903 19.4567C3 18.9973 3 18.4149 3 17.25C3 16.0851 3 15.5027 3.1903 15.0433C3.44404 14.4307 3.93072 13.944 4.54329 13.6903C5.00272 13.5 5.58515 13.5 6.75 13.5C7.91485 13.5 8.49728 13.5 8.95671 13.6903C9.56928 13.944 10.056 14.4307 10.3097 15.0433C10.5 15.5027 10.5 16.0851 10.5 17.25C10.5 18.4149 10.5 18.9973 10.3097 19.4567C10.056 20.0693 9.56928 20.556 8.95671 20.8097C8.49728 21 7.91485 21 6.75 21C5.58515 21 5.00272 21 4.54329 20.8097C3.93072 20.556 3.44404 20.0693 3.1903 19.4567Z",
    "M3.1903 8.95671C3 8.49728 3 7.91485 3 6.75C3 5.58515 3 5.00272 3.1903 4.54329C3.44404 3.93072 3.93072 3.44404 4.54329 3.1903C5.00272 3 5.58515 3 6.75 3C7.91485 3 8.49728 3 8.95671 3.1903C9.56928 3.44404 10.056 3.93072 10.3097 4.54329C10.5 5.00272 10.5 5.58515 10.5 6.75C10.5 7.91485 10.5 8.49728 10.3097 8.95671C10.056 9.56928 9.56928 10.056 8.95671 10.3097C8.49728 10.5 7.91485 10.5 6.75 10.5C5.58515 10.5 5.00272 10.5 4.54329 10.3097C3.93072 10.056 3.44404 9.56928 3.1903 8.95671Z",
  ],
  apps: [
    "M13.3382 10H10.6618C9.1273 10 8.36006 10 8.08543 9.49297C7.8108 8.98594 8.21743 8.32019 9.0307 6.9887L10.3689 4.79773C11.101 3.59924 11.467 3 12 3C12.533 3 12.899 3.59924 13.6311 4.79773L14.9693 6.9887C15.7826 8.32019 16.1892 8.98594 15.9146 9.49297C15.6399 10 14.8727 10 13.3382 10Z",
    "M9.66294 20.1111C10 19.6067 10 18.9045 10 17.5C10 16.0955 10 15.3933 9.66294 14.8889C9.51702 14.6705 9.32952 14.483 9.11114 14.3371C8.60669 14 7.90446 14 6.5 14C5.09554 14 4.39331 14 3.88886 14.3371C3.67048 14.483 3.48298 14.6705 3.33706 14.8889C3 15.3933 3 16.0955 3 17.5C3 18.9045 3 19.6067 3.33706 20.1111C3.48298 20.3295 3.67048 20.517 3.88886 20.6629C4.39331 21 5.09554 21 6.5 21C7.90446 21 8.60669 21 9.11114 20.6629C9.32952 20.517 9.51702 20.3295 9.66294 20.1111Z",
    "M21 17.5C21 19.433 19.433 21 17.5 21C15.567 21 14 19.433 14 17.5C14 15.567 15.567 14 17.5 14C19.433 14 21 15.567 21 17.5Z",
  ],
};
function ReferenceSidebarIcon({ kind, size = 20 }) {
  const menuIcon = kind === "chat" || kind === "discover";
  return html`<svg viewBox="0 0 24 24" fill="none" width=${size} height=${size}
    class=${menuIcon ? "ic ic-lg" : undefined} aria-hidden="true">
    ${(SIDEBAR_REFERENCE_PATHS[kind] || []).map((d) => html`<path d=${d} stroke="currentColor" stroke-width="1.5"
      stroke-linecap=${kind === "discover" ? "square" : "round"} stroke-linejoin="round" />`)}
  </svg>`;
}
export function ReferenceSidebarTrigger({ collapsed = false, onClick }) {
  return html`<button type="button" class="side-ref-toggle" data-slot="sidebar-trigger" data-sidebar="trigger"
    aria-label=${t(collapsed ? "sidebar.expand" : "sidebar.collapse")}
    aria-expanded=${!collapsed} aria-controls="dotg-sidebar" onClick=${onClick}>
    <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
      <path d="M11 3H13C16.7712 3 18.6569 3 19.8284 4.17157C21 5.34315 21 7.22876 21 11V13C21 16.7712 21 18.6569 19.8284 19.8284C18.6569 21 16.7712 21 13 21H11C7.22876 21 5.34315 21 4.17157 19.8284C3 18.6569 3 16.7712 3 13V11C3 7.22876 3 5.34315 4.17157 4.17157C5.34315 3 7.22876 3 11 3Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M8 8L8 16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
        class="side-ref-toggle-line" style=${{ transform: collapsed ? "translateX(8px)" : "translateX(0)" }} />
    </svg>
  </button>`;
}

/**
 * 顶部只保留收起、搜索、新建：收起靠左，搜索和新建靠右，新建使用常驻底色。
 * children 放在收起之后（Windows 的应用名和撑开的空白）；定时作为带文字的导航行。
 */
export function SideActions({ collapsed, bots, onToggleSide, onOpenSearch, onNew, onTemplates, onNewGroup, children, hideToggle = false }) {
  const [newMenu, setNewMenu] = useState(null); // 新建菜单的锚点
  const canGroup = !!bots && bots.length >= 2;
  return html`
    ${!hideToggle && html`<${ReferenceSidebarTrigger} collapsed=${collapsed} onClick=${onToggleSide} />`}
    ${children}
    <${IconButton} icon="search" iconSize="md" class="side-search-btn" label=${t("sidebar.searchShortcut", { keys: isMac ? "⌘⇧F" : "Ctrl+Shift+F" })} aria-haspopup="dialog" onClick=${() => onOpenSearch?.()} />
    <${IconButton} icon="plus" iconSize="md" class="side-new" label=${t("sidebar.newMenu")} on=${!!newMenu} aria-haspopup="menu" aria-expanded=${!!newMenu}
      onClick=${(e) => { const el = e.currentTarget; setNewMenu((m) => (m ? null : el)); }} />
    ${newMenu && html`<${Menu} anchor=${newMenu} align=${collapsed ? undefined : "right"} label=${t("sidebar.newMenu")} onClose=${() => setNewMenu(null)}
      items=${[
        { label: t("sidebar.newBotItem"), icon: "spark", kbd: isMac ? "⌘N" : "Ctrl+N", onSelect: onNew },
        ...(canGroup ? [{ label: t("sidebar.newGroupItem"), icon: "chat", onSelect: onNewGroup }] : []),
        { label: t("templates.title"), icon: "compass", onSelect: onTemplates },
      ]} />`}`;
}

/**
 * 常驻细导航栏（桌面，参考 Midjourney 的窄图标栏）：收起/搜索/新建 + 主导航 + 底部账户。
 * 完整侧栏收进浮层抽屉（shell.css 的 .side-off）；导航目标全部是 Dotg 现有视图。
 */
export function SideRail(props) {
  const { view, onSelect, onDiscover, onOpenFiles, onOpenBoard, onOpenApps, onNewSession, account, onOpenSettings, update, onUpdateChanged } = props;
  const link = (kind, label, on, onClick, disabled) => html`<button type="button"
    class=${`rail-link${on ? " active" : ""}`} title=${label} aria-label=${label} aria-current=${on ? "page" : undefined}
    disabled=${disabled || undefined} onClick=${onClick}>
    <${ReferenceSidebarIcon} kind=${kind} size=${24} /><span class="rail-label">${label}</span>
  </button>`;
  return html`<nav class="side-rail anim-fade-in" aria-label=${t("sidebar.bots")}>
    <div class="rail-top"><${SideActions} collapsed ...${props} /></div>
    <div class="rail-nav">
      ${link("new", "New", false, onNewSession)}
      ${link("chat", "Chats", ["chat", "conversation", "group"].includes(view), onSelect)}
      ${link("apps", "Studio", view === "studio", onDiscover)}
      ${link("files", "Files", view === "library", onOpenFiles, !onOpenFiles)}
      ${link("board", "Board", view === "board", onOpenBoard)}
      ${link("integrations", "Skills", view === "apps", onOpenApps)}
    </div>
    <div class="rail-bottom">${account && account.state === "signed_in" && html`<${AccountButton} account=${account} onSettings=${onOpenSettings} update=${update} onUpdateChanged=${onUpdateChanged} />`}</div>
  </nav>`;
}

/** 手机底部导航（参考 Midjourney：图标 + 10px 标签，当前页用 --active 色）：抽屉、Studio、新建、Board、Files。 */
export function BottomNav({ view, onOpenMenu, onDiscover, onNewSession, onOpenBoard, onOpenFiles }) {
  const item = (kind, label, on, onClick) => html`<button type="button"
    class=${`bottom-nav-item${on ? " active" : ""}`} aria-label=${label} aria-current=${on ? "page" : undefined} onClick=${onClick}>
    <${ReferenceSidebarIcon} kind=${kind} size=${24} /><span class="bottom-nav-label">${label}</span>
  </button>`;
  return html`<nav class="bottom-nav" aria-label="Navigation">
    ${item("chat", "Chats", ["chat", "conversation", "group", "new"].includes(view), onOpenMenu)}
    ${item("apps", "Studio", view === "studio", onDiscover)}
    <button type="button" class="bottom-nav-item bottom-nav-new" aria-label="New session" onClick=${onNewSession}>
      <${ReferenceSidebarIcon} kind="new" size=${24} /><span class="bottom-nav-label">New</span>
    </button>
    ${item("board", "Board", view === "board", onOpenBoard)}
    ${item("files", "Files", view === "library", onOpenFiles)}
  </nav>`;
}

export function Sidebar({ bots, botsError, reloadBots, selectedId, view, previews, pending, working, needs = { n: 0, bots: {} }, username, account, update, onUpdateChanged, onNew, onTemplates, onSelect, onNeeds, onDeleted, onOpenSettings, onBotSettings, onGuide, groups = [], groupsLoaded = true, groupId, onNewGroup, onSelectGroup, onEditGroup, onDeletedGroup, catalog = [], catalogId, onDiscover, onOpenCatalog, onOpenSearch, collapsed, onToggleSide, onNewSession, onOpenFiles, onOpenBoard, onOpenApps }) {
  const lang = useLang();
  const seen = useStore(catalogSeen);
  const removedNow = useStore(locallyRemoved);
  catalog = catalog.map((e) => removedNow.includes(e.id) ? { ...e, userRemoved: true, instanceId: undefined } : e);
  const fold = useStore(sideFold);
  const stored = useStore(sideLayout);
  const hasNew = catalog.some((e) => !e.instanceId && !e.userRemoved && !seen.includes(e.id));
  const [ctx, setCtx] = useState(null); // 行的操作菜单：右键 { bot, x, y }，或者"更多"按钮 { bot, el }
  const [groupCtx, setGroupCtx] = useState(null); // 群聊行的操作菜单：{ group, x, y } 或 { group, el }
  const [secCtx, setSecCtx] = useState(null); // 分组标题的操作菜单：{ sec, x, y } 或 { sec, el }
  const [moveCtx, setMoveCtx] = useState(null); // 「移到分组」菜单：{ key, x, y } 或 { key, el }
  const [secRenaming, setSecRenaming] = useState("");
  const [secText, setSecText] = useState("");
  const secRenameRef = useRef(null);
  const secCancel = useRef(false); // 按了 Esc：输入框随后失焦时不保存
  const [drag, setDrag] = useState(null); // 正在拖的：{ type: "item", key } 或 { type: "section", id }
  const [drop, setDrop] = useState(null); // 落点：{ sec, key?, where: "before" | "after" | "into" }
  const [renaming, setRenaming] = useState("");
  const [renameText, setRenameText] = useState("");
  const root = useRef(null);
  const renameRef = useRef(null);
  useEffect(() => {
    if (renaming) requestAnimationFrame(() => (renameRef.current?.focus(), renameRef.current?.select()));
  }, [renaming]);
  useEffect(() => {
    if (secRenaming) requestAnimationFrame(() => (secRenameRef.current?.focus(), secRenameRef.current?.select()));
  }, [secRenaming]);
  useEffect(() => void loadSideLayout(), []);

  const rename = async (bot) => {
    const n = renameText.trim();
    setRenaming("");
    if (!n || n === bot.name) return;
    try {
      await api(`/bots/${bot.id}`, { method: "PUT", body: { name: n } });
      reloadBots();
      toast(t("sidebar.renamed"));
    } catch (e) {
      failed(e);
    }
  };
  const del = async (bot) => {
    if (await deleteBot(bot)) onDeleted(bot.id);
  };

  const delGroup = async (g) => {
    if (!(await confirmSheet({ title: t("group.delete.title", { name: g.name }), body: t("group.delete.body"), confirmLabel: t("group.delete.confirm"), danger: true }))) return;
    try {
      await api(`/groups/${encodeURIComponent(g.id)}`, { method: "DELETE" });
      onDeletedGroup?.(g.id);
    } catch (e) {
      failed(e);
    }
  };
  const groupBots = (g) => g.members.map((id) => (bots || []).find((b) => b.id === id)).filter(Boolean);

  const draft = useStore(newBotDraft);
  const botRows = useListPresence(bots);
  const groupRows = useListPresence(groupsLoaded ? groups : null);
  // 还不在任何分组里的行放进去（新机器人 / 群聊进默认分组，新上架的目录 Bot 进「上新」），放好的结果存回服务端
  const layout = place(stored || defaultLayout(), { bots, groups: groupsLoaded ? groups : null, catalog });
  useEffect(() => {
    if (!stored || !sideLayoutLoaded()) return;
    let next = layout;
    // 打开应用后第一次读齐机器人和群聊时，顺手丢掉已经删掉的那些的键
    if (bots && groupsLoaded && !sideLayoutPruned()) {
      markSideLayoutPruned();
      const alive = new Set([...bots.map(keyOfBot), ...groups.map(keyOfGroup)]);
      next = prune(next, (k) => alive.has(k));
    }
    if (next !== stored) saveSideLayout(next).catch(() => {});
  }, [layout, !!bots, groupsLoaded]);
  // 拖回原处、移到本来就在的分组：内容没变就不存
  const save = (next) => JSON.stringify(next) !== JSON.stringify(layout) && saveSideLayout(next).catch(failed);
  // 键 → 行。淡出中的行也在（useListPresence），删掉的机器人在原来的位置淡出
  const botByKey = new Map(botRows.map((r) => [keyOfBot(r.item), r]));
  const groupByKey = new Map(groupRows.map((r) => [keyOfGroup(r.item), r]));
  const entryByKey = new Map(catalog.filter((e) => !e.instanceId && !e.userRemoved).map((e) => [keyOfEntry(e), e]));
  const rowOf = (key) => {
    if (botByKey.has(key)) return { kind: "bot", key, row: botByKey.get(key) };
    if (bots && groupByKey.has(key)) return { kind: "group", key, row: groupByKey.get(key) }; // 群聊行要用到机器人列表
    if (entryByKey.has(key)) return { kind: "entry", key, entry: entryByKey.get(key) };
    return null; // 已经删掉的行：键留到下次打开应用时再丢（prune）
  };
  const rowsIn = (s) => s.items.map(rowOf).filter(Boolean);
  // 没有目录时空着的「上新」不显示
  const sections = layout.sections.filter((s) => !(s.inbox && !catalog.length && !rowsIn(s).length));
  const secName = (s) => s.name || (s.preset ? t(`botapp.sidebar.${s.preset}`) : t("sidebar.section.untitled"));
  // 新行可能在列表下面看不见的地方：滚过去
  const entered = [...botRows, ...groupRows].filter((r) => r.state === "enter").map((r) => r.item.id).join();
  useEffect(() => {
    if (entered || view === "new") root.current?.querySelector(".thread-item.anim-fade-in, .thread.draft")?.scrollIntoView({ block: "nearest" });
  }, [entered, view === "new"]);
  // 定时常驻于导航区；发现、需要你按已有条件显示，不占用顶部工具栏。
  const showHeads = sections.length > 0; // the reference always shows the Older/group heading, even with one section

  // —— 分组操作 ——
  const newSection = ({ afterId, items } = {}) => {
    const name = t("sidebar.section.untitled");
    const { layout: next, id } = addSection(layout, name, { afterId, items });
    save(next);
    startRenameSec(id, name);
  };
  const startRenameSec = (id, text) => {
    secCancel.current = false;
    setSecText(text);
    setSecRenaming(id);
  };
  const renameSec = (s) => {
    const text = secText.trim();
    setSecRenaming("");
    if (secCancel.current) return void (secCancel.current = false);
    // 清空名字：预设的分组回到预设名（跟着语言变），自己建的保持原名
    if (text === s.name || (!text && !s.preset)) return;
    save(renameSection(layout, s.id, text));
  };
  const delSection = async (s) => {
    const moving = rowsIn(s).filter((r) => r.kind !== "entry").length;
    const to = s.default ? layout.sections.find((x) => x.id !== s.id) : layout.sections.find((x) => x.default);
    // 没有要移走的机器人和群聊时直接删（没用过的目录 Bot 回到「上新」或只在发现页，都还找得到）
    if (moving || s.inbox) {
      const body = [moving ? t("sidebar.section.deleteMove", { name: to ? secName(to) : "" }) : "", s.inbox ? t("sidebar.section.deleteInbox") : ""].filter(Boolean).join(" ");
      if (!(await confirmSheet({ title: t("sidebar.section.deleteTitle", { name: secName(s) }), body, confirmLabel: t("sidebar.section.delete"), danger: true }))) return;
    }
    // 确认框开着时布局可能变了：按现在的布局删
    const now = place(sideLayout.get() || defaultLayout(), { bots, groups: groupsLoaded ? groups : null, catalog });
    saveSideLayout(deleteSection(now, s.id, (k) => botByKey.has(k) || groupByKey.has(k)).layout).catch(failed);
  };
  const moveTo = (key, secId) => save(moveItem(layout, key, secId));
  const at = (c) => c.el || { left: c.x, right: c.x, top: c.y, bottom: c.y, width: 0 };

  // —— 拖动：行拖到行的上半 / 下半（插在前面 / 后面）或分组里的空处（放到末尾）；分组标题拖到别的分组的上半 / 下半 ——
  const startDrag = (e, d) => {
    e.stopPropagation();
    try {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("application/x-amb-side", d.key || d.id);
    } catch {
      /* 个别浏览器不让写：照样拖 */
    }
    setDrag(d);
  };
  const endDrag = () => (setDrag(null), setDrop(null));
  const half = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? "before" : "after";
  };
  const over = (e, next) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDrop((d) => (d?.sec === next?.sec && d?.key === next?.key && d?.where === next?.where ? d : next));
  };
  const onDropHere = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const d = drag;
    const to = drop;
    endDrag();
    if (!d || !to) return;
    if (d.type === "item") {
      if (to.key === d.key) return;
      let before = null;
      if (to.key) {
        const keys = rowsIn(layout.sections.find((s) => s.id === to.sec) || { items: [] }).map((r) => r.key);
        before = to.where === "before" ? to.key : keys[keys.indexOf(to.key) + 1] ?? null;
      }
      save(moveItem(layout, d.key, to.sec, before));
    } else {
      const ids = sections.map((s) => s.id);
      const before = to.where === "before" ? to.sec : ids[ids.indexOf(to.sec) + 1] ?? null;
      if (to.sec === d.id || before === d.id) return;
      save(moveSection(layout, d.id, before));
    }
  };
  /** 行的拖动属性；淡出中、改名中的行不能拖 */
  const itemDnd = (key, sec, on = true) =>
    on
      ? {
          draggable: true,
          onDragStart: (e) => startDrag(e, { type: "item", key }),
          onDragEnd: endDrag,
          onDragOver: (e) => drag?.type === "item" && over(e, drag.key === key ? null : { sec, key, where: half(e) }),
          onDrop: onDropHere,
        }
      : {};
  const itemFx = (key) => (drop?.key === key ? ` drop-${drop.where}` : "") + (drag?.type === "item" && drag.key === key ? " drag-src" : "");

  /** 机器人行 */
  const botRow = ({ item: b, state: rowState }, key, sec) => {
    const sel = (view === "chat" || view === "bot-settings" || view === "app") && b.id === selectedId;
    // 等你的：「需要你」里这个机器人的件数和最早那件（没有时退回待审批数）
    const nd = needs.bots[b.id];
    const n = nd?.n || pending[b.id] || 0;
    if (renaming === b.id)
      return html`<div class="thread sel" key=${b.id}><${BotAvatar} bot=${b} size=${38} />
        <input class="field" value=${renameText} aria-label=${t("sidebar.newName")} ref=${renameRef}
          onInput=${(e) => setRenameText(e.target.value)} onBlur=${() => rename(b)}
          onKeyDown=${(e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) e.target.blur(); if (e.key === "Escape") { e.stopPropagation(); setRenaming(""); } }} /></div>`;
    const pv = previews[b.id];
    const menuOpen = !!(ctx && ctx.el && ctx.bot.id === b.id);
    const rowFx = rowState === "enter" ? " anim-fade-in" : rowState === "leave" ? " anim-fade-out" : "";
    return html`<div data-slot="sidebar-menu-item" data-sidebar="menu-item" class=${`thread-item${rowFx}${itemFx(key)}`} key=${b.id} inert=${rowState === "leave" || undefined} ...${itemDnd(key, sec, rowState !== "leave")}>
      <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" class=${`thread bot-hover${sel && rowState !== "leave" ? " sel" : ""}`} aria-current=${sel ? "page" : undefined}
        onClick=${() => onSelect(b.id)} onContextMenu=${(e) => { e.preventDefault(); setCtx({ bot: b, x: e.clientX, y: e.clientY }); }}>
        <span class="avatar-wrap"><${BotAvatar} bot=${b} size=${38} greet=${rowState === "enter"} state=${n > 0 ? "waiting" : working[b.id] ? "working" : "idle"} />${working[b.id] && html`<span class="working-dot" title=${t("sidebar.working")}></span>`}</span>
        <span class="body">
          <span class="line"><span class="title">${b.name}</span>${pv?.at && html`<span class="when num">${fmtAgo(pv.at)}</span>`}${n > 0 && html`<span class="needs-dot" role="img" title=${t("sidebar.needs", { count: n })} aria-label=${t("sidebar.needs", { count: n })}></span>`}</span>
          <span class="line"><span class="snip">${nd?.line || (working[b.id] ? t("sidebar.workingNow") : pv?.text || t("sidebar.noChats"))}</span>${n > 0 && html`<span class="needs-dot" role="img" title=${t("sidebar.needs", { count: n })} aria-label=${t("sidebar.needs", { count: n })}></span>`}</span>
        </span>
      </button>
      <${IconButton} icon="more" class="thread-more" label=${t("sidebar.moreFor", { name: b.name })} aria-haspopup="menu" aria-expanded=${menuOpen}
        onClick=${(e) => { const el = e.currentTarget; setCtx((c) => (c && c.el && c.bot.id === b.id ? null : { bot: b, el })); }} />
    </div>`;
  };
  /** 群聊行 */
  const groupRow = ({ item: g, state: rowState }, key, sec) => {
    const sel = view === "group" && g.id === groupId && rowState !== "leave";
    const who = g.last?.botId ? (bots.find((b) => b.id === g.last.botId)?.name ?? "") : "";
    const line = g.running && g.current ? t("group.working", { name: bots.find((b) => b.id === g.current)?.name ?? "" }) : g.last ? `${who ? `${who}: ` : ""}${previewText(g.last.text)}` : t("group.noMessages");
    const menuOpen = !!(groupCtx && groupCtx.el && groupCtx.group.id === g.id);
    const rowFx = rowState === "enter" ? " anim-fade-in" : rowState === "leave" ? " anim-fade-out" : "";
    return html`<div data-slot="sidebar-menu-item" data-sidebar="menu-item" class=${`thread-item${rowFx}${itemFx(key)}`} key=${"g" + g.id} inert=${rowState === "leave" || undefined} ...${itemDnd(key, sec, rowState !== "leave")}>
      <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" class=${`thread${sel ? " sel" : ""}`} aria-current=${sel ? "page" : undefined}
        onClick=${() => onSelectGroup(g.id)} onContextMenu=${(e) => { e.preventDefault(); setGroupCtx({ group: g, x: e.clientX, y: e.clientY }); }}>
        <span class="avatar-wrap"><${GroupAvatars} bots=${groupBots(g)} size=${38} pile />${g.running && html`<span class="working-dot" title=${t("sidebar.working")}></span>`}</span>
        <span class="body">
          <span class="line"><span class="title">${g.name}</span>${g.last?.at && html`<span class="when num">${fmtAgo(g.last.at)}</span>`}${g.running && html`<span class="thread-new-dot" aria-label=${t("sidebar.working")}></span>`}</span>
          <span class="line"><span class="snip">${line}</span></span>
        </span>
      </button>
      <${IconButton} icon="more" class="thread-more" label=${t("sidebar.moreFor", { name: g.name })} aria-haspopup="menu" aria-expanded=${menuOpen}
        onClick=${(e) => { const el = e.currentTarget; setGroupCtx((c) => (c && c.el && c.group.id === g.id ? null : { group: g, el })); }} />
    </div>`;
  };
  /** 还没用过的目录 Bot：点开是示例界面；"更多"里只有「移到分组」 */
  const entryRow = (e, key, sec) => {
    const on = view === "preview" && catalogId === e.id;
    return html`<div data-slot="sidebar-menu-item" data-sidebar="menu-item" class=${`thread-item${itemFx(key)}`} key=${"c" + e.id} ...${itemDnd(key, sec)}>
      <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" class=${`thread bot-hover${on ? " sel" : ""}`} aria-current=${on ? "page" : undefined} onClick=${() => onOpenCatalog(e)}
        onContextMenu=${(ev) => { ev.preventDefault(); setMoveCtx({ key, x: ev.clientX, y: ev.clientY }); }}>
        <span class="avatar-wrap"><${BotAvatar} char=${e.avatar} size=${38} /></span>
        <span class="body">
          <span class="line"><span class="title">${tr(e.name, lang)}</span>${!seen.includes(e.id) && html`<span class="thread-new-dot" title=${t("botapp.sidebar.new")}></span>`}</span>
          <span class="line"><span class="snip">${tr(e.summary, lang)}</span></span>
        </span>
      </button>
      <${IconButton} icon="more" class="thread-more" label=${t("sidebar.section.moveFor", { name: tr(e.name, lang) })} aria-haspopup="menu" aria-expanded=${!!(moveCtx && moveCtx.el && moveCtx.key === key)}
        onClick=${(ev) => { const el = ev.currentTarget; setMoveCtx((c) => (c && c.el && c.key === key ? null : { key, el })); }} />
    </div>`;
  };

  // 收起时侧栏滑出窗口（shell.css 的 .side-off），这期间和收起之后都不让它拿到焦点
  return html`<aside id="dotg-sidebar" data-slot="sidebar" data-state=${collapsed ? "collapsed" : "expanded"}
    data-variant="sidebar" data-side="left" data-collapsible=${collapsed ? "offcanvas" : ""}
    class="side side-reference" ref=${root} aria-label=${t("sidebar.bots")} inert=${collapsed || undefined}>
    <div data-slot="sidebar-inner" data-sidebar="sidebar" class="side-reference-inner">
      <div data-slot="sidebar-header" data-sidebar="header" class="side-top side-reference-header">
        <${ReferenceSidebarTrigger} collapsed=${collapsed} onClick=${onToggleSide} />
        <div data-slot="sidebar-menu" data-sidebar="menu" class="side-reference-mode">
          <div data-slot="sidebar-menu-item" data-sidebar="menu-item">
            <span data-mode-selector="true" class="side-reference-mode-label">
              <span>Agent</span><${Icon} name="chevDown" size="xs" />
            </span>
          </div>
        </div>
        <div class="side-reference-header-actions">
          <${SideActions} hideToggle bots=${bots} view=${view} onToggleSide=${onToggleSide}
            onOpenSearch=${onOpenSearch} onNew=${onNew} onTemplates=${onTemplates} onNewGroup=${onNewGroup} />
        </div>
      </div>
      <div data-slot="sidebar-content" data-sidebar="content" class="side-reference-content">
        <div data-slot="sidebar-group" data-sidebar="group" class="side-reference-group">
          <ul data-slot="sidebar-menu" data-sidebar="menu" class="side-reference-menu">
            <li data-slot="sidebar-menu-item" data-sidebar="menu-item">
              <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" class="side-reference-link"
                onClick=${onNewSession}><${ReferenceSidebarIcon} kind="new" /><span>New session</span></button>
            </li>
            <li data-slot="sidebar-menu-item" data-sidebar="menu-item">
              <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button" class=${`side-reference-link${view === "library" ? " active" : ""}`}
                aria-current=${view === "library" ? "page" : undefined} disabled=${!onOpenFiles} onClick=${onOpenFiles}><${ReferenceSidebarIcon} kind="files" /><span>Files</span></button>
            </li>
            <li data-slot="sidebar-menu-item" data-sidebar="menu-item">
              <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button"
                class=${`side-reference-link${view === "board" ? " active" : ""}`}
                aria-current=${view === "board" ? "page" : undefined} onClick=${onOpenBoard}>
                <${ReferenceSidebarIcon} kind="board" /><span>Board</span></button>
            </li>
            <li data-slot="sidebar-menu-item" data-sidebar="menu-item">
              <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button"
                class=${`side-reference-link${view === "apps" && !location.hash.includes("/custom") ? " active" : ""}`}
                onClick=${onOpenApps}><${ReferenceSidebarIcon} kind="integrations" /><span>Skills & Integrations</span></button>
            </li>
            <li data-slot="sidebar-menu-item" data-sidebar="menu-item">
              <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button"
                class=${`side-reference-link${view === "studio" ? " active" : ""}`} aria-current=${view === "studio" ? "page" : undefined}
                onClick=${onDiscover}><${ReferenceSidebarIcon} kind="apps" /><span>Studio</span>${hasNew && html`<span class="thread-new-dot" title=${t("botapp.sidebar.new")}></span>`}</button>
            </li>
          </ul>
        </div>
        <div class="side-nav side-reference-extra" data-slot="sidebar-group" data-sidebar="group">
      ${frontendOnly && html`<button type="button" class=${`nav-item${view === "chat" ? " sel" : ""}`} aria-current=${view === "chat" ? "page" : undefined} onClick=${() => onSelect()}>
        <${ReferenceSidebarIcon} kind="chat" /><span class="label">${t("sidebar.chat")}</span>
      </button>`}
      <${ScheduledButton} active=${view === "scheduled"} />
      <${NeedsRow} count=${needs.n} on=${view === "needs"} onClick=${onNeeds} showEmpty=${frontendOnly} />
    </div>
    <nav data-slot="sidebar-group-content" data-sidebar="group-content" class="side-list side-reference-history" aria-label=${t("sidebar.list")} onDragLeave=${(e) => drag && !e.currentTarget.contains(e.relatedTarget) && setDrop(null)}>
      ${sections.map((s) => {
        const rows = rowsIn(s);
        const name = s.default && !s.name ? "Older" : secName(s);
        const folded = showHeads && fold.includes(s.id);
        const secFx = (drop?.sec === s.id && !drop.key ? ` drop-${drop.where}` : "") + (drag?.type === "section" && drag.id === s.id ? " drag-src" : "");
        const menuOpen = !!(secCtx && secCtx.el && secCtx.sec.id === s.id);
        return html`<div role="group" data-slot="sidebar-group" data-sidebar="group" aria-label=${name} class=${`side-sec${secFx}`} key=${"s" + s.id}
          onDragOver=${(e) => drag && over(e, drag.type === "section" ? (drag.id === s.id ? null : { sec: s.id, where: half(e) }) : { sec: s.id, where: "into" })}
          onDrop=${onDropHere}>
          ${showHeads && (secRenaming === s.id
            ? html`<div class="side-sec-head editing"><input class="field" value=${secText} maxlength="40" aria-label=${t("sidebar.section.name")} ref=${secRenameRef}
                onInput=${(e) => setSecText(e.target.value)} onBlur=${() => renameSec(s)}
                onKeyDown=${(e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.stopPropagation(); secCancel.current = true; setSecRenaming(""); } }} /></div>`
            : html`<div data-slot="sidebar-group-label" data-sidebar="group-label" class="side-sec-head" draggable="true" onDragStart=${(e) => startDrag(e, { type: "section", id: s.id })} onDragEnd=${endDrag}
                onContextMenu=${(e) => { e.preventDefault(); setSecCtx({ sec: s, x: e.clientX, y: e.clientY }); }}>
                <button type="button" class="side-group text" aria-expanded=${!folded} onClick=${() => toggleSideFold(s.id)}>
                  <span class="text t-label">${name}</span><${Icon} name=${folded ? "chevRight" : "chevDown"} size="sm" />
                </button>
                <${IconButton} icon="more" class="side-sec-more" label=${t("sidebar.section.moreFor", { name })} aria-haspopup="menu" aria-expanded=${menuOpen}
                  onClick=${(e) => { const el = e.currentTarget; setSecCtx((c) => (c && c.el && c.sec.id === s.id ? null : { sec: s, el })); }} />
              </div>`)}
          ${s.default && !folded && html`
          ${botsError && html`<div class="side-empty"><span>${t("sidebar.loadFailed")}</span><button type="button" class="btn" onClick=${reloadBots}>${t("common.retry")}</button></div>`}
          ${!bots && !botsError && [0, 1, 2].map((k) => html`<div class="thread" key=${k}><${Skeleton} w="38px" circle /><span class="thread-skel"><${Skeleton} w="50%" /><${Skeleton} w="75%" /></span></div>`)}
          ${bots && !bots.length && html`<div class="side-empty"><span>${t("sidebar.empty")}</span><button type="button" class="btn primary" onClick=${onNew}>${t("sidebar.create")}</button><button type="button" class="text" onClick=${onTemplates}>${t("templates.orTemplate")}</button></div>`}
          `}
          ${!folded && rows.map(({ kind, key, row, entry }) => {
            const sec = s.id;
            if (kind === "bot") return botRow(row, key, sec);
            if (kind === "group") return groupRow(row, key, sec);
            return entryRow(entry, key, sec);
          })}
          ${s.default && !folded && html`
          ${view === "new" && html`<div class="thread sel draft anim-fade-in" aria-current="page"><${BotAvatar} char=${draft?.avatar} neutral size=${38} />
            <span class="body"><span class="line"><span class="title">${draft?.name || t("sidebar.newBot")}</span></span><span class="line"><span class="snip">${t("sidebar.creating")}</span></span></span></div>`}
          `}
          ${!folded && !rows.length && drag?.type === "item" && html`<div class="side-sec-drop">${t("sidebar.section.dropHere")}</div>`}
        </div>`;
      })}
    </nav>
      </div>
      <div data-slot="sidebar-footer" data-sidebar="footer" class="side-foot side-reference-footer">
        ${bots && bots.length > 0 && html`<${GuidePill} onGo=${onGuide} />`}
        <${AccountButton} username=${username} account=${account} update=${update}
          onUpdateChanged=${onUpdateChanged} onSettings=${() => onOpenSettings()} onModelflare=${() => onOpenSettings("modelflare")} />
      </div>
    </div>
    ${ctx && html`<${Menu} anchor=${ctx.el || { left: ctx.x, right: ctx.x, top: ctx.y, bottom: ctx.y, width: 0 }} align=${ctx.el ? "right" : undefined}
      width=${200} label=${t("sidebar.actionsFor", { name: ctx.bot.name })} onClose=${() => setCtx(null)}
      items=${[
        ...(onBotSettings ? [{ label: t("sidebar.menu.settings"), icon: "gear", onSelect: () => onBotSettings(ctx.bot.id) }, { sep: true }] : []),
        { label: t("common.rename"), icon: "compose", onSelect: () => { setRenameText(ctx.bot.name); setRenaming(ctx.bot.id); } },
        { label: t("sidebar.section.moveItem"), icon: "folder", onSelect: () => setMoveCtx({ ...ctx, key: keyOfBot(ctx.bot) }) },
        { label: t("sidebar.menu.copyId"), icon: "copy", onSelect: () => navigator.clipboard?.writeText(ctx.bot.id).then(() => toast(t("common.copied"))).catch(failed) },
        { sep: true },
        { label: t("sidebar.menu.delete"), icon: "trash", danger: true, onSelect: () => del(ctx.bot) },
      ]} />`}
    ${groupCtx && html`<${Menu} anchor=${groupCtx.el || { left: groupCtx.x, right: groupCtx.x, top: groupCtx.y, bottom: groupCtx.y, width: 0 }} align=${groupCtx.el ? "right" : undefined}
      width=${200} label=${t("sidebar.groupActionsFor", { name: groupCtx.group.name })} onClose=${() => setGroupCtx(null)}
      items=${[
        { label: t("sidebar.groupEdit"), icon: "compose", onSelect: () => onEditGroup(groupCtx.group) },
        { label: t("sidebar.section.moveItem"), icon: "folder", onSelect: () => setMoveCtx({ ...groupCtx, key: keyOfGroup(groupCtx.group) }) },
        { sep: true },
        { label: t("sidebar.menu.delete"), icon: "trash", danger: true, onSelect: () => delGroup(groupCtx.group) },
      ]} />`}
    ${secCtx && (() => {
      const s = secCtx.sec;
      const i = sections.findIndex((x) => x.id === s.id);
      return html`<${Menu} anchor=${at(secCtx)} align=${secCtx.el ? "right" : undefined} width=${200} label=${t("sidebar.section.actionsFor", { name: secName(s) })} onClose=${() => setSecCtx(null)}
        items=${[
          { label: t("common.rename"), icon: "compose", onSelect: () => startRenameSec(s.id, secName(s)) },
          { label: t("sidebar.section.new"), icon: "plus", onSelect: () => newSection({ afterId: s.id }) },
          { sep: true },
          { label: t("sidebar.section.up"), icon: "up", disabled: i <= 0, onSelect: () => save(moveSection(layout, s.id, sections[i - 1].id)) },
          { label: t("sidebar.section.down"), icon: "down", disabled: i < 0 || i >= sections.length - 1, onSelect: () => save(moveSection(layout, s.id, sections[i + 2]?.id ?? null)) },
          { sep: true },
          { label: t("sidebar.section.delete"), icon: "trash", danger: true, disabled: layout.sections.length <= 1, onSelect: () => delSection(s) },
        ]} />`;
    })()}
    ${moveCtx && html`<${Menu} anchor=${at(moveCtx)} align=${moveCtx.el ? "right" : undefined} width=${220} label=${t("sidebar.section.moveTo")} onClose=${() => setMoveCtx(null)}
      items=${[
        { group: t("sidebar.section.moveTo") },
        ...sections.map((s) => ({ label: secName(s), icon: "folder", cur: sectionOf(layout, moveCtx.key)?.id === s.id, onSelect: () => sectionOf(layout, moveCtx.key)?.id !== s.id && moveTo(moveCtx.key, s.id) })),
        { sep: true },
        { label: t("sidebar.section.new"), icon: "plus", onSelect: () => newSection({ items: [moveCtx.key] }) },
      ]} />`}
  </aside>`;
}

import { html, Button } from "./ui.js";
import { MF_TOPUP, usd } from "../lib/links.js";
import { fmtTimeOfDay } from "../lib/format.js";
import { t } from "../lib/i18n.js";

/** 未读到或读取失败时不把余额展示成零；搜索结果与账户概览共用。 */
export function balanceText(account) {
  if (account?.error) return t("firstUse.balanceUnavailable");
  return account?.balanceUsd == null ? t("firstUse.balanceLoading") : usd(account.balanceUsd);
}

/** 设置中的常驻账户概览：余额为主、Bot 额度为辅，操作入口直接可见。 */
export function AccountBalance({ account, refreshing = false, onRefresh, flash = false }) {
  const pending = !!account.error || account.balanceUsd == null;
  const bot = account.error ? null : account.bot;
  const percent = Math.min(100, Math.max(0, Number(bot?.remainingPercent) || 0));
  const updated = account.error ? t("settings.rows.balance.error", { error: account.error })
    : account.updatedAt ? t("settings.rows.balance.updated", { time: fmtTimeOfDay(account.updatedAt) }) : "";
  return html`<section id="set-balance" className=${`account-balance${flash ? " flash" : ""}`} aria-label=${t("settings.rows.balance.name")} aria-busy=${refreshing}>
    <div className="account-balance-main">
      <dl className="account-balance-value"><dt>${t("settings.rows.balance.name")}</dt>
        <dd className=${`num${pending ? " pending" : ""}`}>${balanceText(account)}</dd></dl>
      <a className="btn primary" href=${account.topupUrl || MF_TOPUP} target="_blank" rel="noopener noreferrer">${t("settings.rows.balance.topUp")}</a>
    </div>
    ${!pending && account.lowBalance && html`<p className="account-balance-warning"><span className="dot warn" aria-hidden="true"></span>${t("sidebar.belowLine", { amount: usd(account.alerts?.lowBalanceUsd) })}</p>`}
    ${bot && html`<div className="account-credit">
      <div className="account-credit-heading"><span>${t("sidebar.botQuota")}</span><strong className="num">${usd(bot.balanceUsd)}</strong><span className="account-credit-percent num">${t("sidebar.botLeft", { percent })}</span></div>
      <div className="account-credit-meter" role="meter" aria-label=${t("sidebar.botQuota")} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${percent} aria-valuetext=${t("sidebar.botLeft", { percent })}><span style=${{ width: `${percent}%` }}></span></div>
      <p>${t("sidebar.botQuotaScope")}</p>
    </div>`}
    <div className="account-balance-footer"><span className="account-balance-updated" role="status">${updated}</span>
      <${Button} variant="ghost" size="sm" icon="refresh" aria-label=${t("settings.rows.balance.refresh")} loading=${refreshing} onClick=${onRefresh}>${t("common.refresh")}<//>
    </div>
  </section>`;
}

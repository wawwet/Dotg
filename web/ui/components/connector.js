// Connector: one reusable row for anything the user can connect (connector, later skill/page/channel rows can reuse it).
// Presentational only: the caller passes the mark, texts, the primary action and the accounts; no data access here.
// Structure: a flat row (mark, name + description, actions) with the connected accounts listed under it.
import { html, Button, IconButton } from "./ui.js";

/** @param {{ mark: any, name: string, description?: string, action?: { label: string, onClick: () => void, disabled?: boolean },
 *   accounts?: Array<{ id: string, label: string, stateText?: string, tone?: "ok" | "warn" | "off", menuLabel?: string, onMenu?: () => void, disabled?: boolean }> }} props */
export function ConnectorRow({ mark, name, description, action, accounts = [] }) {
  return html`<li className="connector">
    <div className="connector-row">
      <span className="connector-mark">${mark}</span>
      <span className="connector-text">
        <span className="connector-name">${name}</span>
        ${description && html`<span className="connector-desc">${description}</span>`}
      </span>
      ${action && html`<span className="connector-actions">
        <${Button} onClick=${action.onClick} disabled=${action.disabled} aria-label=${`${action.label} ${name}`}>${action.label}<//>
      </span>`}
    </div>
    ${accounts.length > 0 && html`<ul className="connector-accounts">
      ${accounts.map((a) => html`<li key=${a.id} className="connector-account">
        <span className="connector-account-name">${a.label}</span>
        ${a.stateText && html`<span className=${`connector-account-state ${a.tone || ""}`}>${a.stateText}</span>`}
        ${a.onMenu && html`<${IconButton} icon="more" label=${a.menuLabel || name} onClick=${a.onMenu} disabled=${a.disabled} />`}
      </li>`)}
    </ul>`}
  </li>`;
}

/** The list wrapper: a flat list of ConnectorRow. */
export function ConnectorList({ children, label }) {
  return html`<ul className="connector-list" aria-label=${label}>${children}</ul>`;
}

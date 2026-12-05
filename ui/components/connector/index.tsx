import type { ReactNode } from "react";
import { Button } from "../../modules/button";
import { IconButton } from "../../modules/icon-button";

export type ConnectorAction = { label: string; onClick: () => void; disabled?: boolean };

export type ConnectorAccount = {
  id: string;
  label: string;
  stateText?: string;
  tone?: "ok" | "warn" | "off";
  menuLabel?: string;
  onMenu?: () => void;
  disabled?: boolean;
};

export type ConnectorEntry = {
  id: string;
  mark: ReactNode;
  name: string;
  description?: string;
  action?: ConnectorAction;
  accounts?: readonly ConnectorAccount[];
};

export function ConnectorRow({ entry, menuIcon }: { entry: ConnectorEntry; menuIcon?: ReactNode }) {
  const { mark, name, description, action, accounts = [] } = entry;
  return (
    <li className="connector">
      <div className="connector-row">
        <span className="connector-mark" aria-hidden="true">{mark}</span>
        <div className="connector-text">
          <span className="connector-name">{name}</span>
          {description && <span className="connector-desc">{description}</span>}
        </div>
        {action && <Button className="connector-actions" variant="secondary" size="sm" onClick={action.onClick}
          disabled={action.disabled} aria-label={`${action.label} ${name}`}>{action.label}</Button>}
      </div>
      {accounts.length > 0 && (
        <ul className="connector-accounts">
          {accounts.map((account) => <li key={account.id} className="connector-account">
            <span className="connector-account-name">{account.label}</span>
            {account.stateText && <span className="connector-account-state" data-tone={account.tone}>{account.stateText}</span>}
            {account.onMenu && <IconButton size="sm" label={account.menuLabel || name}
              onClick={account.onMenu} disabled={account.disabled}>{menuIcon}</IconButton>}
          </li>)}
        </ul>
      )}
    </li>
  );
}

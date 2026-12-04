import type { ReactNode } from "react";
import { ConnectorRow, type ConnectorAction, type ConnectorEntry } from "../components/connector";
import { IconButton } from "../modules/icon-button";

const tools = [
  { id: "library", name: "Library", description: "Files and folders" },
  { id: "skills", name: "Skills", description: "Official skills" },
  { id: "templates", name: "Templates", description: "Pick a role, add it and start chatting." },
] as const;

type ToolId = (typeof tools)[number]["id"];

type ExtensionsPageProps = {
  toolMarks: Record<ToolId, ReactNode>;
  connectors: readonly ConnectorEntry[];
  addConnector: ConnectorAction;
  addIcon: ReactNode;
  menuIcon: ReactNode;
};

export function ExtensionsPage({ toolMarks, connectors, addConnector, addIcon, menuIcon }: ExtensionsPageProps) {
  return (
    <section className="discover extensions" data-screen="extensions" aria-labelledby="extensions-heading">
      <header className="discover-head extensions-head">
        <h1 id="extensions-heading">Extensions</h1>
      </header>
      <section className="tools-section" aria-labelledby="extensions-tools">
        <div className="extensions-section-head">
          <h2 id="extensions-tools" className="tools-title">Tools</h2>
        </div>
        <ul className="connector-list" aria-labelledby="extensions-tools">
          {tools.map((tool) => <ConnectorRow key={tool.id} entry={{ ...tool, mark: toolMarks[tool.id] }} />)}
        </ul>
      </section>
      <section className="connectors-section" aria-labelledby="extensions-connectors">
        <div className="extensions-section-head connectors-head">
          <h2 id="extensions-connectors" className="connectors-title">Connectors</h2>
          <IconButton className="connectors-add" label={addConnector.label} disabled={addConnector.disabled}
            onClick={addConnector.onClick}>{addIcon}</IconButton>
        </div>
        <ul className="connector-list" aria-labelledby="extensions-connectors">
          {connectors.map((connector) => <ConnectorRow key={connector.id} entry={connector} menuIcon={menuIcon} />)}
        </ul>
      </section>
    </section>
  );
}

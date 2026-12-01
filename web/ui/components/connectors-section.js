// Connectors section for Extensions: the built-in apps and custom connectors from lib/apps.js as ConnectorRow rows.
// Reads the same store as the Apps page and opens the same dialogs; adds no connection logic of its own.
import { useEffect } from "preact/hooks";
import { html, IconButton } from "./ui.js";
import { ConnectorRow, ConnectorList } from "./connector.js";
import { IntegrationMark } from "./integration-mark.js";
import { AppMark } from "./app-mark.js";
import { appsStore, builtinName, loadApps, openConnect, openCustom, openManage, orderCatalog, stateText, stateTone } from "../lib/apps.js";
import { useStore } from "../lib/store.js";
import { has, t, useLang } from "../lib/i18n.js";
import { frontendOnly } from "../lib/runtime.js";

const accountsOf = (view, name) => (view?.accounts || []).map((a) => ({
  id: a.id,
  label: a.label,
  stateText: a.state === "connected" ? "" : stateText(a.state, a.tools),
  tone: stateTone(a.state),
  menuLabel: `${t("apps.card.manage")} ${name}`,
  onMenu: () => openManage(view.key),
  disabled: frontendOnly,
}));

export function ConnectorsSection() {
  const lang = useLang();
  const s = useStore(appsStore);
  useEffect(() => {
    loadApps();
    const timer = setInterval(loadApps, 15_000);
    return () => clearInterval(timer);
  }, []);
  const viewOf = (key) => s.apps.find((a) => a.key === key);
  const builtin = orderCatalog(s.catalog, lang).map((entry) => {
    const name = builtinName(entry, lang);
    const view = viewOf(entry.id);
    const linked = !!view?.accounts?.length;
    return html`<${ConnectorRow} key=${entry.id}
      mark=${html`<${IntegrationMark} app=${entry.id} name=${name} />`}
      name=${name}
      description=${has(`apps.catalog.${entry.id}.desc`) ? t(`apps.catalog.${entry.id}.desc`) : ""}
      action=${{ label: t(linked ? "apps.manage.addAccount" : "apps.card.connect"), onClick: () => openConnect(entry.id), disabled: frontendOnly }}
      accounts=${accountsOf(view, name)} />`;
  });
  const custom = s.apps.filter((a) => a.custom).map((view) => html`<${ConnectorRow} key=${view.key}
    mark=${view.iconDataUrl ? html`<span class="apps-mark branded" aria-hidden="true"><img src=${view.iconDataUrl} alt="" draggable="false" /></span>` : html`<${AppMark} name=${view.name} />`}
    name=${view.name}
    description=${view.description || ""}
    action=${{ label: t("apps.card.manage"), onClick: () => openManage(view.key), disabled: frontendOnly }}
    accounts=${accountsOf(view, view.name)} />`);
  const full = s.customCount >= s.maxCustom;
  return html`<section class="connectors-section">
    <div class="connectors-head">
      <h2 class="connectors-title">Connectors</h2>
      <${IconButton} icon="plus" iconSize="md" class="connectors-add" label=${full ? t("apps.limit", { max: s.maxCustom }) : t("apps.addCustom")}
        disabled=${frontendOnly || full} onClick=${() => openCustom()} />
    </div>
    <${ConnectorList} label="Connectors">${builtin}${custom}<//>
  </section>`;
}

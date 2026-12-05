// Route adapter: preserve the Apps store and dialogs; the React page owns presentation.
import { ExtensionsPage, useEffect } from "/amb/vendor/hairline-live.mjs";
import { html, Icon } from "../components/ui.js";
import { IntegrationMark } from "../components/integration-mark.js";
import { AppMark } from "../components/app-mark.js";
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

const toolMarks = {
  library: html`<${Icon} name="folder" size="lg" />`,
  skills: html`<${Icon} name="library" size="lg" />`,
  templates: html`<${Icon} name="doc" size="lg" />`,
};
const addIcon = html`<${Icon} name="plus" size="md" />`;
const menuIcon = html`<${Icon} name="more" size="sm" />`;

export function ExtensionsScreen() {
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
    return {
      id: entry.id,
      mark: html`<${IntegrationMark} app=${entry.id} name=${name} />`,
      name,
      description: has(`apps.catalog.${entry.id}.desc`) ? t(`apps.catalog.${entry.id}.desc`) : "",
      action: { label: t(linked ? "apps.manage.addAccount" : "apps.card.connect"), onClick: () => openConnect(entry.id), disabled: frontendOnly },
      accounts: accountsOf(view, name),
    };
  });
  const custom = s.apps.filter((a) => a.custom).map((view) => ({
    id: view.key,
    mark: view.iconDataUrl
      ? html`<span class="apps-mark branded" aria-hidden="true"><img src=${view.iconDataUrl} alt="" draggable="false" /></span>`
      : html`<${AppMark} name=${view.name} />`,
    name: view.name,
    description: view.description || "",
    action: { label: t("apps.card.manage"), onClick: () => openManage(view.key), disabled: frontendOnly },
    accounts: accountsOf(view, view.name),
  }));
  const full = s.customCount >= s.maxCustom;
  return html`<${ExtensionsPage} toolMarks=${toolMarks} connectors=${[...builtin, ...custom]}
    addIcon=${addIcon} menuIcon=${menuIcon}
    addConnector=${{ label: full ? t("apps.limit", { max: s.maxCustom }) : t("apps.addCustom"), disabled: full, onClick: () => openCustom() }} />`;
}

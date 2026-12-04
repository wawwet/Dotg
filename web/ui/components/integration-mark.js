// These brand SVGs are used only for the integrations catalog's original visual reference.
// The shared AppMark continues to serve other Bot/connection surfaces unchanged.
import { html } from "./ui.js";
import { AppMark } from "./app-mark.js";

const IDS = new Set(["krea","linear","notion","airtable","google-docs","google-sheets","slack","gmail","whatsapp","manychat","google-drive","dropbox","onedrive","box","frameio","pinterest","arena","meta","youtube","tiktok","webflow","github","supabase","figma"]);

export function IntegrationMark({ app, name }) {
  if (!IDS.has(app)) return html`<${AppMark} app=${app} name=${name} />`;
  return html`<span className="apps-mark branded" aria-hidden="true">
    <img src=${"/amb/static/assets/apps/reference/" + app + ".svg"} width="22" height="22" alt="" draggable="false" />
  </span>`;
}

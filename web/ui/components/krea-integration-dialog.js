// Krea reference dialog for NEW remote MCP integrations. The original editor remains
// available for local stdio, arbitrary headers, SSE and JSON import.
import { useRef, useState } from "preact/hooks";
import { html, Icon, MenuButton, Sheet, Spinner } from "./ui.js";
import { api } from "../lib/api.js";
import { appsStore, setApps, stateText } from "../lib/apps.js";
import { emptyDraft } from "../lib/connector-config.js";
import { ConnectedStep, ErrorLine, OAuthWait, useOAuthFlow } from "./app-dialogs.js";
import { CustomConnectorSheet } from "./custom-connector.js";

const AUTH = [["oauth2", "OAuth 2.0"], ["token", "API key / token"], ["none", "No authentication"]];
const isHttps = (raw) => {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password &&
      u.hostname.includes(".") && !/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname) &&
      !u.hostname.endsWith(".local") && !u.hostname.endsWith(".internal");
  } catch { return false; }
};

export function KreaIntegrationDialog({ full, chatBot, onClose }) {
  const fileRef = useRef(null);
  const [legacy, setLegacy] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [iconDataUrl, setIconDataUrl] = useState("");
  const [auth, setAuth] = useState("oauth2");
  const [token, setToken] = useState("");
  const [authorizationServer, setAuthorizationServer] = useState("");
  const [clientId, setClientId] = useState("");
  const [scopes, setScopes] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState("");
  const [result, setResult] = useState(null);
  const oauth = useOAuthFlow((f) => setResult({ key: f.key }));

  const chooseIcon = async (e) => {
    const file = e.currentTarget.files?.[0];
    if (!file) return;
    if (file.type !== "image/png" || file.size > 125 * 1024 || file.size < 8) {
      setError("PNG only. Max 125KB"); e.currentTarget.value = ""; return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if ([137, 80, 78, 71, 13, 10, 26, 10].some((v, i) => bytes[i] !== v)) {
      setError("Please select a valid PNG file."); return;
    }
    const reader = new FileReader();
    reader.onload = () => { setIconDataUrl(String(reader.result || "")); setError(""); };
    reader.onerror = () => setError("Could not read this PNG.");
    reader.readAsDataURL(file);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (busy || full || !agreed || !name.trim() || !isHttps(url.trim()) || (auth === "token" && !token.trim())) return;
    if (authorizationServer.trim() && auth === "oauth2" && !isHttps(authorizationServer.trim())) {
      setError("Authorization server must be a public HTTPS URL."); return;
    }
    const draft = emptyDraft();
    draft.name = name.trim().slice(0, 100);
    draft.description = description.trim().slice(0, 500);
    draft.iconDataUrl = iconDataUrl || undefined;
    draft.url = url.trim();
    draft.auth = auth === "oauth2" ? "oauth" : auth === "token" ? "headers" : "none";
    if (auth === "token") draft.headers = [["Authorization", /^Bearer\s/i.test(token.trim()) ? token.trim() : "Bearer " + token.trim()]];
    if (auth === "oauth2") draft.oauth = { ...draft.oauth, authorizationServer: authorizationServer.trim() || undefined, clientId: clientId.trim(), scopes: scopes.split(/[\s,]+/).filter(Boolean) };
    setBusy(true); setError("");
    try {
      const endpoint = savedId ? "/apps/custom/" + encodeURIComponent(savedId) : "/apps/custom";
      const response = await api(endpoint, { method: savedId ? "PUT" : "POST", body: { draft } });
      setApps(response);
      setSavedId(response.app.accounts[0].id);
      if (response.flow) oauth.begin(response.flow);
      else setResult({ key: response.app.key });
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  if (legacy) return html`<${CustomConnectorSheet} apps=${appsStore.get().apps} full=${full} chatBot=${chatBot} onClose=${onClose} />`;
  const view = result ? appsStore.get().apps.find((x) => x.key === result.key) : null;
  if (view) return html`<${Sheet} title="New integration" class="apps-krea-dialog apps-krea-outcome" sticky onClose=${onClose}>
    ${view.state === "connected"
      ? html`<${ConnectedStep} title=${stateText("connected", view.tools.length)} label=${view.name} chatBot=${chatBot} onClose=${onClose} example=${"Use " + view.name} />`
      : html`<div class="apps-krea-outcome-body"><p>${view.name} was saved but is not connected: ${stateText(view.state)}</p>
          <button type="button" onClick=${() => setResult(null)}>Edit connection</button>
          <button type="button" onClick=${onClose}>Done</button></div>`}
  <//>`;
  if (oauth.flow) return html`<${Sheet} title="New integration" class="apps-krea-dialog apps-krea-outcome" sticky onClose=${onClose}>
    <${OAuthWait} oauth=${oauth} onRetry=${async () => {
      try { const r = await api("/apps/custom/" + encodeURIComponent(savedId) + "/authorize", { method: "POST", body: {} }); oauth.begin(r.flow); }
      catch (e) { oauth.setError(e.message || String(e)); }
    }} />
    <div class="apps-krea-outcome-body"><button type="button" onClick=${onClose}>Cancel</button></div>
  <//>`;
  const ready = !full && !busy && agreed && name.trim() && isHttps(url.trim()) &&
    (auth !== "token" || token.trim()) && (auth !== "oauth2" || !authorizationServer.trim() || isHttps(authorizationServer.trim()));
  return html`<${Sheet} class="apps-krea-dialog" label="New integration" sticky onClose=${onClose}>
    <div class="apps-krea-dialog-head">
      <h2>New integration</h2>
      <p>Connect the Dotg agent to your own MCP server. Every tool from a custom server requires approval.</p>
    </div>
    <form class="apps-krea-dialog-form" onSubmit=${submit}>
      <div class=${advanced ? "apps-krea-dialog-scroll expanded" : "apps-krea-dialog-scroll"}>
        <div class="apps-krea-icon-row">
          <input ref=${fileRef} type="file" accept="image/png" hidden onChange=${chooseIcon} />
          <button type="button" class="apps-krea-icon-upload" aria-label="Upload integration icon" onClick=${() => fileRef.current?.click()}>
            ${iconDataUrl ? html`<img src=${iconDataUrl} alt="" />` : html`<${Icon} name="plus" size="sm" />`}
          </button>
          <div><label>Icon <i>(optional)</i></label><p>PNG only. Max 125KB</p></div>
        </div>
        <label class="apps-krea-field" for="custom-integration-name">
          <span>Name</span>
          <input id="custom-integration-name" placeholder="My App" maxlength="100" required value=${name} onInput=${(e) => setName(e.currentTarget.value)} />
        </label>
        <label class="apps-krea-field" for="custom-integration-description">
          <span>Description <i>(optional)</i></span>
          <input id="custom-integration-description" placeholder="A brief description of your connector" maxlength="500" value=${description} onInput=${(e) => setDescription(e.currentTarget.value)} />
        </label>
        <label class="apps-krea-field" for="custom-integration-url">
          <span>MCP server URL</span>
          <input id="custom-integration-url" type="url" placeholder="https://example.com/mcp" required autocomplete="off" value=${url} onInput=${(e) => setUrl(e.currentTarget.value)} />
          <small>Must be a public HTTPS MCP endpoint.</small>
        </label>
        <section class="apps-krea-advanced">
          <button type="button" class="apps-krea-advanced-toggle" aria-expanded=${advanced} aria-controls="apps-krea-advanced-content" onClick=${() => setAdvanced(!advanced)}>
            Advanced settings <${Icon} name="chevDown" size="sm" class=${advanced ? "rotated" : ""} />
          </button>
          ${advanced && html`<div id="apps-krea-advanced-content" class="apps-krea-advanced-content">
            <div class="apps-krea-field">
              <span>Authentication</span>
              <${MenuButton} label="Authentication" value=${auth} options=${AUTH} onChange=${setAuth} block width=${430} />
              ${auth === "oauth2" && html`<small>Members are redirected to this server to authorize Dotg.</small>`}
            </div>
            ${auth === "token" && html`<label class="apps-krea-field">
              <span>API key / token</span>
              <input type="password" autocomplete="off" placeholder="Paste API key or token" value=${token} onInput=${(e) => setToken(e.currentTarget.value)} />
              <small>Sent as an Authorization: Bearer header. For other headers use the full MCP configuration.</small>
            </label>`}
            ${auth === "oauth2" && html`<div class="apps-krea-oauth-fields">
              <label class="apps-krea-field">
                <span>Authorization server <i>(optional)</i></span>
                <input type="url" placeholder="https://auth.example.com" autocomplete="off" value=${authorizationServer} onInput=${(e) => setAuthorizationServer(e.currentTarget.value)} />
              </label>
              <label class="apps-krea-field">
                <span>Client ID <i>(optional)</i></span>
                <input maxlength="200" autocomplete="off" value=${clientId} onInput=${(e) => setClientId(e.currentTarget.value)} />
                <small>Without a client ID, the server must support OAuth dynamic client registration.</small>
              </label>
              <label class="apps-krea-field">
                <span>Scopes <i>(optional)</i></span>
                <input placeholder="read write" autocomplete="off" value=${scopes} onInput=${(e) => setScopes(e.currentTarget.value)} />
              </label>
            </div>`}
            <button type="button" class="apps-krea-other-config" onClick=${() => setLegacy(true)}>Use local MCP command or JSON configuration</button>
          </div>`}
        </section>
      </div>
      <div class="apps-krea-dialog-footer">
        <label class="apps-krea-consent">
          <input type="checkbox" checked=${agreed} onChange=${(e) => setAgreed(e.currentTarget.checked)} />
          <span><strong>I understand and want to continue</strong>
          <small>Dotg hasn't reviewed this MCP server. Attackers may attempt to steal your data or trick the agent into taking unintended actions.</small></span>
        </label>
        ${full && html`<p class="apps-krea-error">Maximum number of custom integrations reached.</p>`}
        <${ErrorLine} text=${error} />
        <div class="apps-krea-footer-actions">
          <button type="submit" class="apps-krea-submit" disabled=${!ready} aria-busy=${busy}>
            ${busy && html`<${Spinner} />`} ${busy ? "Connecting…" : savedId ? "Save changes" : "Add integration"}
          </button>
        </div>
      </div>
    </form>
    <button type="button" class="apps-krea-dialog-close" aria-label="Close" onClick=${onClose}><${Icon} name="close" size="sm" /></button>
  <//>`;
}

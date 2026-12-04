// Krea-styled New integration dialog: URL, local Command and JSON import share
// one form and a single backend. Existing connections still use the original editor.
import { useMemo, useRef, useState } from "react";
import {html, Check, Icon, Sheet, Spinner, Tabs} from "./ui.js";
import { Dropdown } from "./dropdown.js";
import { Switch } from "./switch.js";
import { api } from "../lib/api.js";
import { appsStore, setApps, stateText } from "../lib/apps.js";
import { autoName, draftProblem, draftsFromJson, emptyDraft, shellSplit } from "../lib/connector-config.js";
import { confirmSheet } from "../lib/store.js";
import { t } from "../lib/i18n.js";
import { ConnectedStep, ErrorLine, OAuthWait, useOAuthFlow } from "./app-dialogs.js";

const AUTH = [["oauth2", "OAuth 2.0"], ["token", "API key / token"], ["none", "No authentication"]];
const TRANSPORT_TABS = [["url", "URL"], ["command", "Command"], ["json", "JSON"]];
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
  const [mode, setMode] = useState("url");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [command, setCommand] = useState("");
  const [argumentsText, setArgumentsText] = useState("");
  const [environment, setEnvironment] = useState([]);
  const [jsonText, setJsonText] = useState("");
  const [picked, setPicked] = useState([]);
  const [addedCount, setAddedCount] = useState(0);
  const [skipped, setSkipped] = useState([]);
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
  const parsedJson = useMemo(() => draftsFromJson(jsonText), [jsonText]);
  const selectedJson = parsedJson.drafts.filter((_, i) => picked.includes(i));
  const multiJson = mode === "json" && parsedJson.drafts.length > 1;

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
  const commandDraft = () => {
    const words = shellSplit(command.trim());
    const d = emptyDraft("stdio");
    d.command = words[0] || "";
    d.args = [...words.slice(1), ...argumentsText.split(/\r?\n/).map((v) => v.trim()).filter(Boolean)];
    d.env = environment.filter(([k, v]) => k.trim() || v.trim());
    return d;
  };
  const attachShared = (d, single) => ({
    ...d,
    name: single ? (name.trim() || d.name?.trim() || autoName(d)).slice(0, 100) : (d.name?.trim() || autoName(d)).slice(0, 100),
    description: description.trim().slice(0, 500),
    ...(iconDataUrl ? { iconDataUrl } : {}),
  });
  const makeDrafts = () => {
    if (mode === "json") return selectedJson.map((d) => attachShared(d, selectedJson.length === 1));
    if (mode === "command") return [attachShared(commandDraft(), true)];
    const draft = emptyDraft();
    draft.name = name.trim().slice(0, 100);
    draft.description = description.trim().slice(0, 500);
    if (iconDataUrl) draft.iconDataUrl = iconDataUrl;
    draft.url = url.trim();
    draft.auth = auth === "oauth2" ? "oauth" : auth === "token" ? "headers" : "none";
    if (auth === "token") draft.headers = [["Authorization", /^Bearer\s/i.test(token.trim()) ? token.trim() : "Bearer " + token.trim()]];
    if (auth === "oauth2") draft.oauth = { ...draft.oauth, authorizationServer: authorizationServer.trim() || undefined, clientId: clientId.trim(), scopes: scopes.split(/[\s,]+/).filter(Boolean) };
    return [draft];
  };
  const drafts = makeDrafts();
  const remaining = Math.max(0, appsStore.get().maxCustom - appsStore.get().customCount);
  const room = savedId && drafts.length === 1 ? 1 : remaining;
  const configValid = drafts.length > 0 && drafts.every((d) => !!d.name && !draftProblem(d));
  const remoteValid = mode !== "url" || (isHttps(url.trim()) && (auth !== "token" || !!token.trim()) &&
    (auth !== "oauth2" || !authorizationServer.trim() || isHttps(authorizationServer.trim())));
  const ready = !busy && agreed && (mode === "json" || !!name.trim()) && drafts.length > 0 && drafts.length <= room && configValid && remoteValid;
  const onJsonInput = (text) => {
    setJsonText(text);
    const list = draftsFromJson(text).drafts;
    setPicked(list.map((_, i) => i));
    setError("");
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    if (mode === "command" || mode === "json") {
      // Confirm every local command explicitly before running the process.
      for (const d of drafts) {
        if (d.transport !== "stdio") continue;
        const fullCommand = [d.command, ...d.args].join(" ");
        if (!(await confirmSheet({ title: t("apps.custom.runTitle"), body: t("apps.custom.runBody", { command: fullCommand }), confirmLabel: t("apps.custom.runConfirm"), danger: true }))) return;
      }
    }
    setBusy(true);
    setError("");
    const failures = [];
    let last = null;
    let flow = null;
    let count = 0;
    for (const d of drafts) {
      try {
        const editing = !!savedId && drafts.length === 1;
        const endpoint = editing ? "/apps/custom/" + encodeURIComponent(savedId) : "/apps/custom";
        const response = await api(endpoint, { method: editing ? "PUT" : "POST", body: { draft: d } });
        setApps(response);
        if (drafts.length === 1) setSavedId(response.app.accounts[0].id);
        last = response.app.key;
        count++;
        if (response.flow && !flow) {
          flow = response.flow;
          setSavedId(response.app.accounts[0].id);
        }
      } catch (err) {
        failures.push(d.name);
        setError(err.message || String(err));
      }
    }
    setBusy(false);
    setAddedCount(count);
    setSkipped(failures);
    if (flow) oauth.begin(flow);
    else if (last) setResult({ key: last });
  };
  const view = result ? appsStore.get().apps.find((x) => x.key === result.key) : null;
  if (view) return html`<${Sheet} title="New integration" class="apps-krea-dialog apps-krea-outcome" sticky onClose=${onClose}>
    ${(drafts.length > 1 || skipped.length > 0) && addedCount > 0 && html`<p>${addedCount} integration${addedCount === 1 ? "" : "s"} added.${skipped.length ? " Skipped: " + skipped.join(", ") : ""}</p>`}
    ${view.state === "connected"
      ? html`<${ConnectedStep} title=${stateText("connected", view.tools.length)} label=${view.name} chatBot=${chatBot} onClose=${onClose} example=${"Use " + view.name} />`
      : html`<div className="apps-krea-outcome-body"><p>${view.name} was saved but is not connected: ${stateText(view.state)}</p>
          <button type="button" onClick=${() => setResult(null)}>${drafts.length > 1 ? "Back to form" : "Edit connection"}</button>
          <button type="button" onClick=${onClose}>Done</button></div>`}
  <//>`;
  if (oauth.flow) return html`<${Sheet} title="New integration" class="apps-krea-dialog apps-krea-outcome" sticky onClose=${onClose}>
    <${OAuthWait} oauth=${oauth} onRetry=${async () => {
      try { const r = await api("/apps/custom/" + encodeURIComponent(savedId) + "/authorize", { method: "POST", body: {} }); oauth.begin(r.flow); }
      catch (e) { oauth.setError(e.message || String(e)); }
    }} />
    <div className="apps-krea-outcome-body"><button type="button" onClick=${onClose}>Cancel</button></div>
  <//>`;
  return html`<${Sheet} class="apps-krea-dialog" label="New integration" sticky onClose=${onClose}>
    <div className="apps-krea-dialog-head">
      <h2>New integration</h2>
      <p>Connect the Dotg agent to your own MCP server. Every tool from a custom server requires approval.</p>
    </div>
    <form className="apps-krea-dialog-form" onSubmit=${submit}>
      <div className=${mode !== "url" || advanced ? "apps-krea-dialog-scroll expanded" : "apps-krea-dialog-scroll"}>
        <div className="apps-krea-icon-row">
          <input ref=${fileRef} type="file" accept="image/png" hidden onChange=${chooseIcon} />
          <button type="button" className="apps-krea-icon-upload" aria-label="Upload integration icon" onClick=${() => fileRef.current?.click()}>
            ${iconDataUrl ? html`<img src=${iconDataUrl} alt="" />` : html`<${Icon} name="plus" size="sm" />`}
          </button>
          <div><label>Icon <i>(optional)</i></label><p>PNG only. Max 125KB</p></div>
        </div>
        <label className="apps-krea-field" htmlFor="custom-integration-name">
          <span>Name</span>
          <input id="custom-integration-name" placeholder=${multiJson ? "Names from JSON configuration" : mode === "json" && selectedJson.length === 1 ? selectedJson[0].name || "My App" : "My App"} maxLength="100" required=${mode !== "json"} disabled=${multiJson} value=${name} onInput=${(e) => setName(e.currentTarget.value)} />
        </label>
        <label className="apps-krea-field" htmlFor="custom-integration-description">
          <span>Description <i>(optional)</i></span>
          <input id="custom-integration-description" placeholder="A brief description of your connector" maxLength="500" value=${description} onInput=${(e) => setDescription(e.currentTarget.value)} />
        </label>

        <${Tabs} class="apps-krea-transport-tabs" label="MCP connection method"
          value=${mode} onChange=${(value) => { setMode(value); setError(""); }}
          idPrefix="apps-krea-tab" panelId="apps-krea-transport-panel"
          items=${TRANSPORT_TABS.map(([value, label]) => ({ value, label }))} />
        <div role="tabpanel" className="apps-krea-transport-panel" id="apps-krea-transport-panel" aria-labelledby=${"apps-krea-tab-" + mode}>
          ${mode === "url" && html`<div className="apps-krea-transport-fields">
            <label className="apps-krea-field" htmlFor="custom-integration-url">
              <span>MCP server URL</span>
              <input id="custom-integration-url" type="url" placeholder="https://example.com/mcp" required autoComplete="off" value=${url} onInput=${(e) => setUrl(e.currentTarget.value)} />
              <small>Must be a public HTTPS MCP endpoint.</small>
            </label>
            <section className="apps-krea-advanced">
              <button type="button" className="apps-krea-advanced-toggle" aria-expanded=${advanced} aria-controls="apps-krea-advanced-content" onClick=${() => setAdvanced(!advanced)}>
                Advanced settings <${Icon} name="chevDown" size="sm" class=${advanced ? "rotated" : ""} />
              </button>
              ${advanced && html`<div id="apps-krea-advanced-content" className="apps-krea-advanced-content">
                <div className="apps-krea-field">
                  <span>Authentication</span>
                  <${Dropdown} label="Authentication" value=${auth} options=${AUTH} onChange=${setAuth} block width=${430} />
                  ${auth === "oauth2" && html`<small>Members are redirected to this server to authorize Dotg.</small>`}
                </div>
                ${auth === "token" && html`<label className="apps-krea-field">
                  <span>API key / token</span>
                  <input type="password" autoComplete="off" placeholder="Paste API key or token" value=${token} onInput=${(e) => setToken(e.currentTarget.value)} />
                  <small>Sent as an Authorization: Bearer header.</small>
                </label>`}
                ${auth === "oauth2" && html`<div className="apps-krea-oauth-fields">
                  <label className="apps-krea-field">
                    <span>Authorization server <i>(optional)</i></span>
                    <input type="url" placeholder="https://auth.example.com" autoComplete="off" value=${authorizationServer} onInput=${(e) => setAuthorizationServer(e.currentTarget.value)} />
                  </label>
                  <label className="apps-krea-field">
                    <span>Client ID <i>(optional)</i></span>
                    <input maxLength="200" autoComplete="off" value=${clientId} onInput=${(e) => setClientId(e.currentTarget.value)} />
                    <small>Without a client ID, the server must support OAuth dynamic client registration.</small>
                  </label>
                  <label className="apps-krea-field">
                    <span>Scopes <i>(optional)</i></span>
                    <input placeholder="read write" autoComplete="off" value=${scopes} onInput=${(e) => setScopes(e.currentTarget.value)} />
                  </label>
                </div>`}
              </div>`}
            </section>
          </div>`}
          ${mode === "command" && html`<div className="apps-krea-transport-fields">
            <label className="apps-krea-field" htmlFor="custom-integration-command">
              <span>Command</span>
              <input id="custom-integration-command" placeholder="npx -y package-name" autocapitalize="off" spellCheck="false" autoComplete="off"
                value=${command} onInput=${(e) => setCommand(e.currentTarget.value)} />
              <small>The MCP server runs locally using stdio.</small>
            </label>
            <label className="apps-krea-field" htmlFor="custom-integration-args">
              <span>Arguments <i>(optional)</i></span>
              <textarea id="custom-integration-args" rows="3" placeholder="One argument per line"
                value=${argumentsText} onInput=${(e) => setArgumentsText(e.currentTarget.value)} />
            </label>
            <div className="apps-krea-field">
              <span>Environment variables <i>(optional)</i></span>
              ${environment.map(([key, value], i) => html`<div className="apps-krea-env-row" key=${i}>
                <input aria-label="Variable name" placeholder="API_KEY" value=${key} autocapitalize="off" spellCheck="false"
                  onInput=${(e) => setEnvironment((rows) => rows.map((row, k) => k === i ? [e.currentTarget.value, row[1]] : row))} />
                <input type="password" aria-label="Variable value" placeholder="Value" value=${value} autoComplete="off"
                  onInput=${(e) => setEnvironment((rows) => rows.map((row, k) => k === i ? [row[0], e.currentTarget.value] : row))} />
                <button type="button" aria-label="Remove variable" className="apps-krea-remove-env"
                  onClick=${() => setEnvironment((rows) => rows.filter((_, k) => k !== i))}><${Icon} name="close" size="sm" /></button>
              </div>`)}
              <button type="button" className="apps-krea-add-env" onClick=${() => setEnvironment((rows) => [...rows, ["", ""]])}>+ Add variable</button>
            </div>
          </div>`}
          ${mode === "json" && html`<div className="apps-krea-transport-fields">
            <label className="apps-krea-field" htmlFor="custom-integration-json">
              <span>MCP configuration</span>
              <textarea id="custom-integration-json" className="apps-krea-json-editor" rows="8" spellCheck="false"
                placeholder='{"mcpServers": {"my-app": {"url": "https://example.com/mcp"}}}'
                value=${jsonText} onInput=${(e) => onJsonInput(e.currentTarget.value)} />
              <small>Paste an MCP configuration using mcpServers, including multiple servers.</small>
            </label>
            ${jsonText.trim() && parsedJson.error && html`<p className="apps-krea-error" role="alert">${parsedJson.error === "json" ? "Invalid JSON configuration." : "No MCP servers found in this configuration."}</p>`}
            ${parsedJson.drafts.length > 1 && html`<div className="apps-krea-json-select">
              <span>Select integrations to add</span>
              ${parsedJson.drafts.map((draft, i) => html`<${Check} key=${i} class="apps-krea-json-choice" value=${picked.includes(i)} onChange=${(v) => setPicked((items) => v ? [...items, i] : items.filter((x) => x !== i))}><span>${draft.name || autoName(draft)} <small>${draft.transport === "stdio" ? "Command" : "URL"}</small></span><//>`)}
              <small>Each server keeps its name from JSON. The icon and description are shared.</small>
            </div>`}
            ${selectedJson.some((draft) => draftProblem(draft)) && html`<p className="apps-krea-error" role="alert">Check the configuration for missing fields, variables, or placeholder credentials.</p>`}
          </div>`}
        </div>
      </div>
      <div className="apps-krea-dialog-footer">
        <label className="apps-krea-consent">
          <${Switch} label="I understand and want to continue" value=${agreed} onChange=${setAgreed} />
          <span><strong>I understand and want to continue</strong>
          <small>Dotg hasn't reviewed this MCP server. Attackers may attempt to steal your data or trick the agent into taking unintended actions.</small></span>
        </label>
        ${drafts.length > room && html`<p className="apps-krea-error" role="alert">Only ${remaining} custom integration${remaining === 1 ? "" : "s"} remaining.</p>`}
        <${ErrorLine} text=${error} />
        <div className="apps-krea-footer-actions">
          <button type="submit" className="apps-krea-submit" disabled=${!ready} aria-busy=${busy}>
            ${busy && html`<${Spinner} />`} ${busy ? "Connecting…" : savedId ? "Save changes" : "Add integration"}
          </button>
        </div>
      </div>
    </form>
    <button type="button" className="apps-krea-dialog-close" aria-label="Close" onClick=${onClose}><${Icon} name="close" size="sm" /></button>
  <//>`;
}

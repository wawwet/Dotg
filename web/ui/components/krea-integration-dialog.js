// Krea-styled New integration dialog: URL, local Command and JSON import share
// one form and a single backend. Existing connections still use the original editor.
import { useMemo, useRef, useState } from "preact/hooks";
import { html, Icon, MenuButton, Sheet, Spinner } from "./ui.js";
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
  const onTabKey = (e, index) => {
    const offset = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const next = e.key === "Home" ? 0 : e.key === "End" ? TRANSPORT_TABS.length - 1 : offset ? (index + offset + TRANSPORT_TABS.length) % TRANSPORT_TABS.length : -1;
    if (next < 0) return;
    e.preventDefault();
    setMode(TRANSPORT_TABS[next][0]);
    setError("");
    e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next]?.focus();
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
      : html`<div class="apps-krea-outcome-body"><p>${view.name} was saved but is not connected: ${stateText(view.state)}</p>
          <button type="button" onClick=${() => setResult(null)}>${drafts.length > 1 ? "Back to form" : "Edit connection"}</button>
          <button type="button" onClick=${onClose}>Done</button></div>`}
  <//>`;
  if (oauth.flow) return html`<${Sheet} title="New integration" class="apps-krea-dialog apps-krea-outcome" sticky onClose=${onClose}>
    <${OAuthWait} oauth=${oauth} onRetry=${async () => {
      try { const r = await api("/apps/custom/" + encodeURIComponent(savedId) + "/authorize", { method: "POST", body: {} }); oauth.begin(r.flow); }
      catch (e) { oauth.setError(e.message || String(e)); }
    }} />
    <div class="apps-krea-outcome-body"><button type="button" onClick=${onClose}>Cancel</button></div>
  <//>`;
  return html`<${Sheet} class="apps-krea-dialog" label="New integration" sticky onClose=${onClose}>
    <div class="apps-krea-dialog-head">
      <h2>New integration</h2>
      <p>Connect the Dotg agent to your own MCP server. Every tool from a custom server requires approval.</p>
    </div>
    <form class="apps-krea-dialog-form" onSubmit=${submit}>
      <div class=${mode !== "url" || advanced ? "apps-krea-dialog-scroll expanded" : "apps-krea-dialog-scroll"}>
        <div class="apps-krea-icon-row">
          <input ref=${fileRef} type="file" accept="image/png" hidden onChange=${chooseIcon} />
          <button type="button" class="apps-krea-icon-upload" aria-label="Upload integration icon" onClick=${() => fileRef.current?.click()}>
            ${iconDataUrl ? html`<img src=${iconDataUrl} alt="" />` : html`<${Icon} name="plus" size="sm" />`}
          </button>
          <div><label>Icon <i>(optional)</i></label><p>PNG only. Max 125KB</p></div>
        </div>
        <label class="apps-krea-field" for="custom-integration-name">
          <span>Name</span>
          <input id="custom-integration-name" placeholder=${multiJson ? "Names from JSON configuration" : mode === "json" && selectedJson.length === 1 ? selectedJson[0].name || "My App" : "My App"} maxlength="100" required=${mode !== "json"} disabled=${multiJson} value=${name} onInput=${(e) => setName(e.currentTarget.value)} />
        </label>
        <label class="apps-krea-field" for="custom-integration-description">
          <span>Description <i>(optional)</i></span>
          <input id="custom-integration-description" placeholder="A brief description of your connector" maxlength="500" value=${description} onInput=${(e) => setDescription(e.currentTarget.value)} />
        </label>

        <div class="tabs apps-krea-transport-tabs" role="tablist" aria-label="MCP connection method">
          ${TRANSPORT_TABS.map(([value, label], index) => html`<button type="button" id=${"apps-krea-tab-" + value} role="tab"
            aria-selected=${mode === value} aria-controls="apps-krea-transport-panel" tabindex=${mode === value ? 0 : -1}
            onKeyDown=${(e) => onTabKey(e, index)} onClick=${() => { setMode(value); setError(""); }}>${label}</button>`)}
        </div>
        <div role="tabpanel" class="apps-krea-transport-panel" id="apps-krea-transport-panel" aria-labelledby=${"apps-krea-tab-" + mode}>
          ${mode === "url" && html`<div class="apps-krea-transport-fields">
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
                  <small>Sent as an Authorization: Bearer header.</small>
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
              </div>`}
            </section>
          </div>`}
          ${mode === "command" && html`<div class="apps-krea-transport-fields">
            <label class="apps-krea-field" for="custom-integration-command">
              <span>Command</span>
              <input id="custom-integration-command" placeholder="npx -y package-name" autocapitalize="off" spellcheck="false" autocomplete="off"
                value=${command} onInput=${(e) => setCommand(e.currentTarget.value)} />
              <small>The MCP server runs locally using stdio.</small>
            </label>
            <label class="apps-krea-field" for="custom-integration-args">
              <span>Arguments <i>(optional)</i></span>
              <textarea id="custom-integration-args" rows="3" placeholder="One argument per line"
                value=${argumentsText} onInput=${(e) => setArgumentsText(e.currentTarget.value)} />
            </label>
            <div class="apps-krea-field">
              <span>Environment variables <i>(optional)</i></span>
              ${environment.map(([key, value], i) => html`<div class="apps-krea-env-row" key=${i}>
                <input aria-label="Variable name" placeholder="API_KEY" value=${key} autocapitalize="off" spellcheck="false"
                  onInput=${(e) => setEnvironment((rows) => rows.map((row, k) => k === i ? [e.currentTarget.value, row[1]] : row))} />
                <input type="password" aria-label="Variable value" placeholder="Value" value=${value} autocomplete="off"
                  onInput=${(e) => setEnvironment((rows) => rows.map((row, k) => k === i ? [row[0], e.currentTarget.value] : row))} />
                <button type="button" aria-label="Remove variable" class="apps-krea-remove-env"
                  onClick=${() => setEnvironment((rows) => rows.filter((_, k) => k !== i))}><${Icon} name="close" size="sm" /></button>
              </div>`)}
              <button type="button" class="apps-krea-add-env" onClick=${() => setEnvironment((rows) => [...rows, ["", ""]])}>+ Add variable</button>
            </div>
          </div>`}
          ${mode === "json" && html`<div class="apps-krea-transport-fields">
            <label class="apps-krea-field" for="custom-integration-json">
              <span>MCP configuration</span>
              <textarea id="custom-integration-json" class="apps-krea-json-editor" rows="8" spellcheck="false"
                placeholder='{"mcpServers": {"my-app": {"url": "https://example.com/mcp"}}}'
                value=${jsonText} onInput=${(e) => onJsonInput(e.currentTarget.value)} />
              <small>Paste an MCP configuration using mcpServers, including multiple servers.</small>
            </label>
            ${jsonText.trim() && parsedJson.error && html`<p class="apps-krea-error" role="alert">${parsedJson.error === "json" ? "Invalid JSON configuration." : "No MCP servers found in this configuration."}</p>`}
            ${parsedJson.drafts.length > 1 && html`<div class="apps-krea-json-select">
              <span>Select integrations to add</span>
              ${parsedJson.drafts.map((draft, i) => html`<label key=${i} class="apps-krea-json-choice">
                <input type="checkbox" checked=${picked.includes(i)}
                  onChange=${(e) => setPicked((items) => e.currentTarget.checked ? [...items, i] : items.filter((x) => x !== i))} />
                <span>${draft.name || autoName(draft)} <small>${draft.transport === "stdio" ? "Command" : "URL"}</small></span>
              </label>`)}
              <small>Each server keeps its name from JSON. The icon and description are shared.</small>
            </div>`}
            ${selectedJson.some((draft) => draftProblem(draft)) && html`<p class="apps-krea-error" role="alert">Check the configuration for missing fields, variables, or placeholder credentials.</p>`}
          </div>`}
        </div>
      </div>
      <div class="apps-krea-dialog-footer">
        <label class="apps-krea-consent">
          <input type="checkbox" checked=${agreed} onChange=${(e) => setAgreed(e.currentTarget.checked)} />
          <span><strong>I understand and want to continue</strong>
          <small>Dotg hasn't reviewed this MCP server. Attackers may attempt to steal your data or trick the agent into taking unintended actions.</small></span>
        </label>
        ${drafts.length > room && html`<p class="apps-krea-error" role="alert">Only ${remaining} custom integration${remaining === 1 ? "" : "s"} remaining.</p>`}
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

import { useEffect, useRef, useState } from "react";
import {html, Icon, Spinner} from "./ui.js";
import { Dropdown } from "./dropdown.js";
import { api } from "../lib/api.js";
import { t } from "../lib/i18n.js";
import { ms } from "../design/motion.js";
export const officialName = (p) => p.region ? t("official.named", { name: p.name, region: t(`official.region.${p.region}`) }) : p.name;
export function OfficialKeyForm({ provider, autoFocus = true, onConnected, onBusy, onFace, desktop = true }) {
  const [key, setKey] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [visible, setVisible] = useState(false); const [success, setSuccess] = useState(null); const input = useRef(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  useEffect(() => { setKey(""); setErr(""); setVisible(false); setSuccess(null); if (autoFocus) input.current?.focus(); }, [provider.id]);
  const spaces = /\s/.test(key); const error = spaces ? t("welcome.keySpaces") : err;
  const name = officialName(provider);
  const submit = async (e) => {
    e.preventDefault(); if (!key || spaces || busy || success !== null) return;
    setBusy(true); onBusy?.(true); onFace?.("thinking"); setErr("");
    try {
      const r = await api(`/official/${encodeURIComponent(provider.id)}`, { method: "PUT", body: { key } });
      if (!mounted.current) return;
      setSuccess(r.models?.length || 0); onFace?.("idle");
      await new Promise((resolve) => setTimeout(resolve, ms("--dur-hold", 600)));
      if (mounted.current) await onConnected(r);
    } catch (e2) {
      if (!mounted.current) return;
      setErr(e2.message); onFace?.("error"); setSuccess(null);
      requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
    } finally { if (mounted.current) setBusy(false); onBusy?.(false); }
  };
  return html`<form className="official-form" onSubmit=${submit}>
    <div className="official-key-label"><label htmlFor="official-key-input">${t("official.keyLabel", { name })}</label>
      <a className="text" href=${busy || success !== null ? undefined : provider.keysUrl} aria-disabled=${busy || success !== null} target="_blank" rel="noopener noreferrer">${t("official.getKey")}</a></div>
    <div className=${`official-secret${error ? " err" : ""}`}><input id="official-key-input" ref=${input} className=${`field mono${error ? " err" : ""}`} type=${visible ? "text" : "password"}
      autoComplete="off" spellCheck="false" placeholder=${t("welcome.pasteKey")} value=${key} readOnly=${busy || success !== null} aria-invalid=${!!error}
      onInput=${(e) => { const value = e.target.value.trim(); e.target.value = value; setKey(value); setErr(""); }} />
      <button type="button" className="icon-btn" disabled=${busy || success !== null} title=${t(visible ? "welcome.hideKey" : "welcome.showKey")} aria-label=${t(visible ? "welcome.hideKey" : "welcome.showKey")} onClick=${() => setVisible(!visible)}><${Icon} name=${visible ? "eyeOff" : "eye"} /></button></div>
    ${error ? html`<div className="err-text" role="alert"><${Icon} name="warning" size="sm" />${error}</div>` : provider.connected && html`<p className="hint official-replace">${t("welcome.replaceKey", { last4: provider.keyTail })}</p>`}
    <button type="submit" className=${`btn primary lg block${busy ? " checking" : ""}`} disabled=${!key || spaces || busy || success !== null}>
      ${success !== null ? html`<${Icon} name="check" />${t("welcome.keySuccess", { n: success })}` : busy ? html`<${Spinner} />${t("official.connecting")}` : t("official.connect")}</button>
    <p className="hint official-privacy">${t(desktop ? "welcome.keyPrivacy" : "welcome.keyPrivacyServer", { name })}</p>
  </form>`;
}
export function OfficialStart({ onConnected, onBusy, onFace, desktop }) {
  const [list, setList] = useState(null); const [cur, setCur] = useState("openai"); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { api("/official").then((r) => { setList(r.providers); setCur(r.providers.find((p) => p.id === "openai")?.id || r.providers[0]?.id || ""); }).catch((e) => setErr(e.message)); }, []);
  const provider = list?.find((p) => p.id === cur);
  return html`<div className="official-start">${err && html`<div className="err-text" role="alert">${err}</div>`}${!list && !err && html`<${Spinner} />`}
    ${provider && html`<div className="set-field"><span className="k">${t("welcome.provider")}</span>
      <${Dropdown} block label=${t("welcome.provider")} title=${officialName(provider)} value=${cur} disabled=${busy} onChange=${setCur}
        options=${list.map((p) => [p.id, html`<span className="provider-option"><span>${officialName(p)}</span>${p.connected && html`<small>${t("welcome.keyConnected", { last4: p.keyTail })}</small>`}</span>`])} /></div>
      <${OfficialKeyForm} provider=${provider} desktop=${desktop} onFace=${onFace} onBusy=${(v) => { setBusy(v); onBusy?.(v); }} onConnected=${onConnected} />`}</div>`;
}

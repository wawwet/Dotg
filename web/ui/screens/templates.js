import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {html, Button, Icon, Notice, Seg, autoGrow} from "../components/ui.js";
import { Switch } from "../components/switch.js";
import { BotAvatar, AvatarPicker } from "../components/avatar.js";
import { ModelButton } from "./bot-settings.js";
import { shortModel, sameModel, strategyOf, useModelInfoRaw } from "../components/model-picker.js";
import { api } from "../lib/api.js";
import { failed, toast, useStore } from "../lib/store.js";
import { getLang, t, useLang } from "../lib/i18n.js";
import { TEMPLATE_META, TEMPLATE_ALIASES, templateRequestId, templateOf, availableName, recommendTemplate, recommendationText, inTrial, capabilityState } from "../lib/templates.js";
import { templateFlow, blankBotDraft, clearTemplatePreview } from "../lib/template-flow.js";
import { appsStore, loadApps, builtinName } from "../lib/apps.js";
import { fillComposer, guide, isActive } from "../lib/guide.js";
const appName = (apps, id, lang) => builtinName(apps.catalog.find((a) => a.id === id), lang) || id;
const back = () => { location.hash = "/templates"; };
const list = (children) => html`<div className="list">${children}</div>`;
export function TemplateGallery({ bots }) {
  const lang = useLang(); const flow = useStore(templateFlow); const apps = useStore(appsStore); const root = useRef(null);
  useEffect(() => { loadApps(); }, []);
  useLayoutEffect(() => { const el = root.current; el.scrollTop = flow.scroll; return () => templateFlow.set((s) => ({ ...s, scroll: el.scrollTop })); }, []);
  const categories = ["all", "writing", "work", "learning", "coding"];
  const items = TEMPLATE_META.filter((x) => flow.category === "all" || x.category === flow.category).map((x) => templateOf(x.id));
  const preview = (id) => { location.hash = `/templates/${id}`; };
  return html`<section className="discover templates" ref=${root} data-screen="templates">
    <header className="discover-head">${flow.entry && html`<button type="button" className="text" onClick=${() => { location.hash = flow.entry === "discover" ? "/discover" : "/new"; }}>${t(flow.entry === "discover" ? "templates.backDiscover" : "templates.backNew")}</button>`}
      <h1 className="t-page">${t("templates.title")}</h1><p>${t("templates.lead")}</p></header>
    <div className="template-categories">
      <${Seg} label=${t("templates.category")} value=${flow.category} onChange=${(c) => templateFlow.set((s) => ({ ...s, category: c, scroll: 0 }))} options=${categories.map((c) => [c, t(`templates.categories.${c}`)])} /></div>
    <div className="template-grid">${items.map((item) => html`<article className="template-card" key=${item.id}>
      <button type="button" className="template-card-open" onClick=${() => preview(item.id)} aria-label=${t("templates.addLabel", { name: item.name, category: t(`templates.categories.${item.category}`) })}></button>
      <div className="template-card-heading"><${BotAvatar} char=${item.avatar} size=${48} /><span className="template-card-name"><b>${item.name}</b><small>${t(`templates.categories.${item.category}`)}${bots.some((b) => (TEMPLATE_ALIASES[b.templateId] || b.templateId) === item.id) ? ` · ${t("templates.addedBefore")}` : ""}</small></span>
        <button type="button" className="btn sm template-add" onClick=${() => preview(item.id)} aria-label=${t("templates.addLabel", { name: item.name, category: t(`templates.categories.${item.category}`) })}><${Icon} name="plus" size="sm" />${t("templates.add")}</button></div>
      <p className="template-description">${item.desc}</p><p className="template-sample"><span>${t("templates.try", { prompt: item.sample })}</span></p>
      ${(item.appIds.length || item.rule) ? html`<div className="template-meta" onClick=${() => preview(item.id)}>${item.appIds.length ? html`<span title=${t("templates.worksWith", { apps: item.appIds.map((id) => appName(apps, id, lang)).join(", ") })}>${t("templates.worksWith", { apps: item.appIds.map((id) => appName(apps, id, lang)).join(", ") })}</span>` : null}
        ${item.rule && html`<span title=${t("templates.includesRule")}>${t("templates.includesRule")}</span>`}</div>` : null}
    </article>`)}</div></section>`;
}
export function TemplatePreview({ id, bots, models, modelsError, reloadModels, defaultModel, account, onCreated }) {
  useLang(); const item = templateOf(id); const info = useModelInfoRaw(); const g = useStore(guide); const apps = useStore(appsStore);
  const [draft, setDraft] = useState(() => {
    const existing = templateFlow.get().preview;
    if (existing?.id === id) return existing;
    if (!item) return null;
    const name = availableName(item.name, bots);
    return { id, name, persona: item.persona, avatar: item.avatar, model: "", memory: true, initialName: name, initialPersona: item.persona,
      baseName: item.name, automaticName: name !== item.name, conflict: name !== item.name ? item.name : "", modelTouched: false, requestId: templateRequestId(), busy: false };
  });
  const prompt = useRef(null); const nameRef = useRef(null);
  const [timeZone, setTimeZone] = useState("");
  useEffect(() => {
    if (!item?.rule) return;
    let alive = true;
    api("/rules/preview", { method: "POST", body: { schedule: item.rule.schedule } }).then((d) => { if (alive) setTimeZone(d.schedule.tz); }).catch(() => {});
    return () => { alive = false; };
  }, [id]);
  useEffect(() => { loadApps(); }, []);
  useLayoutEffect(() => { templateFlow.set((s) => ({ ...s, preview: draft })); }, [draft]);
  useEffect(() => autoGrow(prompt.current, 1000), [draft?.persona]);
  const rec = useMemo(() => item ? !g.loaded ? { model: "", reason: "unavailable" } : recommendTemplate(item, models, info, strategyOf(account), defaultModel, inTrial(account, isActive(g))) : null, [id, models, info, account?.keyQuality?.strategy, account?.state, account?.billedToEnterprise, defaultModel, g.loaded, g.hidden, g.seen]);
  useEffect(() => { if (rec && !draft?.modelTouched && !draft?.busy) setDraft((d) => ({ ...d, model: rec.model })); }, [rec?.model, rec?.reason]);
  const patch = (value) => setDraft((d) => { const next = { ...d, ...value }; templateFlow.set((s) => ({ ...s, preview: next })); return next; });
  if (!item || !draft) return html`<section className="empty-state"><p>${t("templates.errors.missing")}</p><button className="btn" onClick=${back}>${t("templates.back")}</button></section>`;
  const effective = draft.model || defaultModel;
  const validModel = !!effective && (models?.some((m) => sameModel(m, effective)) || (!!modelsError && !draft.model && !!defaultModel));
  const capability = capabilityState(item, effective, info);
  const added = async (event) => {
    event.preventDefault(); if (draft.busy || !draft.name.trim() || !validModel) return;
    const name = availableName(draft.automaticName ? draft.baseName : draft.name, bots); const snapshot = { ...draft, name, busy: true };
    if (name !== draft.name) snapshot.conflict = draft.name;
    setDraft(snapshot); templateFlow.set((s) => ({ ...s, preview: snapshot }));
    try {
      const result = await api("/bots/from-template", { method: "POST", body: { templateId: id, requestId: draft.requestId, name, systemPrompt: draft.persona,
        avatar: draft.avatar, defaultModel: draft.model, memoryEnabled: draft.memory, ...(draft.automaticName ? { nameBase: draft.baseName } : {}) } });
      clearTemplatePreview(); blankBotDraft.set(null); fillComposer(result.sample, result.bot.id);
      await onCreated(result.bot);
      const layout = await api("/sidebar-layout").catch(() => ({}));
      const group = layout.layout?.sections.find((s) => s.default);
      const groupName = group?.name || t(group?.preset === "latest" ? "botapp.sidebar.latest" : "botapp.sidebar.mine");
      toast(t("templates.success", { name: result.bot.name, group: groupName }));
    } catch (e) { failed(e); patch({ busy: false }); }
  };
  const connectedApp = (id) => apps.apps.some((a) => a.key === id && a.state === "connected");
  const appStatus = (id) => !apps.loaded || apps.error ? t("templates.appUnknown") : t(connectedApp(id) ? "apps.state.connected" : "templates.notConnected");
  // 手动选过模型后，推荐理由保持打开时的那一句
  const why = recommendationText(item, draft.recShown || rec);
  return html`<section className="template-preview" data-screen="template-preview">
    <header className="chat-head"><span>${t("templates.previewTitle")}</span></header>
    <form className="template-preview-body" onSubmit=${added}>
      <button type="button" className="text template-back" disabled=${draft.busy} onClick=${back}><${Icon} name="arrowLeft" size="sm" />${t("templates.back")}</button>
      <fieldset disabled=${draft.busy} className="template-columns">
        <div className="template-identity"><${BotAvatar} char=${draft.avatar} size=${96} lively /><${AvatarPicker} value=${draft.avatar} onChange=${(avatar) => patch({ avatar })} size=${36} />
          <p className="hint">${t("templates.avatarHint")}</p>
          <label className="set-field"><span className="k">${t("newBot.name")}</span><input className="field" ref=${nameRef} maxLength="60" value=${draft.name}
            onInput=${(e) => patch({ name: e.target.value, automaticName: false, conflict: bots.some((b) => b.name === e.target.value.trim()) ? e.target.value.trim() : "" })} />
            ${draft.conflict && html`<span className="hint">${t("templates.nameConflict", { name: draft.conflict, newName: availableName(draft.name, bots) })}</span>`}</label>
          <label className="set-field"><span className="k">${t("newBot.persona")}</span><span className="hint">${t("templates.personaHint")}</span>
            <textarea className="field" rows="10" ref=${prompt} value=${draft.persona} onInput=${(e) => patch({ persona: e.target.value })} /></label></div>
        <div className="template-details">
          <section><h2 className="list-head">${t("botSettings.model.head")}</h2>${list(html`<div className="row"><div className="who"><div className="name">${t("botSettings.model.default")}</div>
            <div className="sub">${why.reason}</div></div>
            <${ModelButton} value=${draft.model} models=${models} modelsError=${modelsError} reloadModels=${reloadModels}
              resetLabel=${t(defaultModel ? "botSettings.model.followGlobalWith" : "botSettings.model.followGlobal", { model: shortModel(defaultModel || "") })}
              onChange=${(model) => patch({ model, modelTouched: true, recShown: draft.recShown || rec })} tiers=${{ account, onAccount: () => {}, effective: defaultModel, draftOnly: true }} /></div>`)}
            ${why.usual && html`<p className="hint">${why.usual}</p>`}
            ${capability !== "ok" && html`<${Notice} tone="amber">${t(`templates.capability.${capability}`)}<//>`}
            ${modelsError && html`<${Notice} tone="red" action=${html`<button type="button" className="btn" onClick=${reloadModels}>${t("common.retry")}</button>`}>${t("firstUse.modelFailed")}<//>`}</section>
          <section><h2 className="list-head">${t("templates.capabilities")}</h2>${list(html`<div className="row"><div className="who"><div className="name">${t("templates.memory")}</div><div className="sub">${item.memoryHint}</div></div>
            <${Switch} label=${t("templates.memory")} value=${draft.memory} onChange=${(memory) => patch({ memory })} /></div>
            ${["search", "workspace"].map((key) => html`<div className="row"><span>${t(`templates.${key}`)}</span><span className="hint">${t("templates.builtIn")}</span></div>`)}`)}
            ${id === "coding-partner" && html`<p className="hint">${t("templates.codingBoundary")}</p>`}</section>
          ${item.appIds.length > 0 && html`<section><h2 className="list-head">${t("templates.apps")}</h2>${list(item.appIds.map((app) => html`<div className="row"><span>${appName(apps, app, getLang())}</span>
            <span className=${apps.loaded && !apps.error && connectedApp(app) ? "template-connected" : "hint"}>${appStatus(app)}</span></div>`))}<p className="hint">${t("templates.appsHint")}</p></section>`}
          ${item.memory && html`<section><h2 className="list-head">${t("templates.startingMemory")}</h2><div className="template-note"><b>${item.memoryTitle}</b>${item.memoryNotes.map((note) => html`<p>${note}</p>`)}</div><p className="hint">${t(draft.memory ? "templates.memoryOnHint" : "templates.memoryOffHint")}</p></section>`}
          ${item.rule && html`<section><h2 className="list-head">${t("templates.scheduledRule")}</h2><div className="template-note"><div className="row compact"><b>${item.ruleTitle}</b><span className="badge">${t("templates.ruleOff")}</span></div>
            <p>${t(item.rule.schedule.kind === "weekly" ? "templates.friday" : "templates.weekdays", { time: item.rule.schedule.time })}${timeZone ? ` · ${timeZone}` : ""}</p><p>${item.ruleInstruction}</p></div><p className="hint">${t("templates.ruleHint")}</p>${item.rule.sourceRequired && html`<p className="hint">${t("templates.digestSourceHint")}</p>`}</section>`}
          <section><h2 className="list-head">${t("templates.sampleTitle")}</h2><p className="template-note">${item.sample}</p><p className="hint">${t("templates.sampleHint")}</p>${item.channelText && html`<p className="hint">${item.channelText}</p>`}</section>
        </div></fieldset>
      <footer className="template-footer"><${Button} disabled=${draft.busy} onClick=${back}>${t("templates.back")}<//><${Button} type="submit" variant="primary" size="lg" loading=${draft.busy} disabled=${!draft.name.trim() || !validModel}>${t("templates.addBot")}<//></footer>
    </form></section>`;
}

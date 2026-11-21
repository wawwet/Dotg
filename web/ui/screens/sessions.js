import { useEffect, useRef, useState } from "preact/hooks";
import { html, Notice } from "../components/ui.js";
import { Markdown } from "../components/markdown.js";
import { DeliveredFiles } from "../components/files.js";
import { PromptCard } from "./chat.js";
import { api, streamWork } from "../lib/api.js";

/** Real keyset-paged sessions only. No frontend sample sessions or synthetic history. */
export function SessionsScreen({ bots = [] }) {
  const [botId, setBot] = useState(bots[0]?.id || "");
  const [sessions, setSessions] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [page, setPage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [executionId, setExecutionId] = useState("");
  const [turn, setTurn] = useState(null);
  const [prompts, setPrompts] = useState([]);
  const [sending, setSending] = useState(false);
  const connection = useRef(null);
  const submissions = useRef(new Map());
  const flights = useRef(new Set());
  const drafts = useRef(new Map());
  const latestSnapshot = useRef(0);
  const generation = useRef(0);
  const selection = useRef(0);
  useEffect(() => () => connection.current?.abort(), []);
  useEffect(() => {
    if (!bots.some(b => b.id === botId)) setBot(bots[0]?.id || "");
  }, [bots, botId]);
  async function list(next = null) {
    if (!botId || busy) return;
    const token = generation.current;
    setBusy(true); setError("");
    try {
      const data = await api(`/sessions?bot=${encodeURIComponent(botId)}${next ? `&cursor=${encodeURIComponent(next)}` : ""}`);
      if (token !== generation.current) return;
      setSessions(items => next ? [...items, ...data.sessions] : data.sessions);
      setCursor(data.nextCursor);
    } catch (e) { if (token === generation.current) setError(e.message); }
    finally { if (token === generation.current) setBusy(false); }
  }
  useEffect(() => {
    generation.current++; selection.current++; connection.current?.abort(); setTurn(null); setSending(false);
    setSelected(null); setMessages([]); setPage(null); setSessions([]); setCursor(null); setError("");
    // Do not carry a prior bot's in-flight busy flag into this scope.
    setBusy(false);
    const token = generation.current;
    if (botId) {
      setBusy(true);
      api(`/sessions?bot=${encodeURIComponent(botId)}`).then(data => {
        if (token === generation.current) { setSessions(data.sessions); setCursor(data.nextCursor); }
      }).catch(e => { if (token === generation.current) setError(e.message); })
        .finally(() => { if (token === generation.current) setBusy(false); });
    }
    return () => { generation.current++; selection.current++; };
  }, [botId]);
  async function open(session, next = null) {
    const token = ++selection.current;
    connection.current?.abort(); setSending(false); setTurn(null); setPrompts([]);
    setExecutionId(""); setDraft(drafts.current.get(session.id) || "");
    setSelected(session); setError("");
    if (!next) { setMessages([]); setPage(null); latestSnapshot.current = 0; }
    if (!session.historyAvailable) { setBusy(false); return; }
    setBusy(true);
    try {
      const path = `/sessions/${encodeURIComponent(session.id)}/messages?bot=${encodeURIComponent(session.botId)}&conversation=${encodeURIComponent(session.conversationId)}`;
      const data = await api(path + (next ? `&after=${next.nextMessageId}&snapshot=${next.snapshotMessageId}` : ""));
      if (token !== selection.current) return;
      setMessages(items => next ? mergeMessages(items, data.messages) : data.messages); setPage(data);
      latestSnapshot.current = Math.max(latestSnapshot.current, data.snapshotMessageId);
      if (!next) {
        const state = await api(sessionPath(session, "state"));
        if (token !== selection.current) return;
        setExecutionId(state.conversationId || ""); setPrompts(state.pending || []);
        if (state.live?.length) follow(session, undefined);
      }
    } catch (e) { if (token === selection.current) setError(e.message); }
    finally { if (token === selection.current) setBusy(false); }
  }
  function sessionPath(session, action) {
    return `/sessions/${encodeURIComponent(session.id)}/${action}?bot=${encodeURIComponent(session.botId)}&conversation=${encodeURIComponent(session.conversationId)}`;
  }
  function mergeMessages(previous, incoming) {
    return [...new Map([...previous, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
  }
  async function refreshTail(session, token) {
    let after = latestSnapshot.current;
    for (;;) {
      const data = await api(sessionPath(session, "messages") + `&after=${after}&limit=100`);
      if (token !== selection.current) return;
      setMessages(items => mergeMessages(items, data.messages));
      latestSnapshot.current = data.snapshotMessageId;
      if (!data.nextMessageId) break;
      after = data.nextMessageId;
    }
    const state = await api(sessionPath(session, "state"));
    if (token === selection.current) { setExecutionId(state.conversationId || ""); setPrompts(state.pending || []); }
  }
  async function follow(session, text, token = selection.current, requestId = undefined) {
    if (token !== selection.current) return;
    connection.current?.abort();
    const ac = new AbortController(); connection.current = ac;
    setSending(true); setError("");
    if (text !== undefined) setTurn({ userText: text, text: "", interim: [], files: [] });
    let failed = false;
    let completed = false;
    const current = fn => data => { if (token === selection.current) fn(data); };
    try {
      await streamWork(sessionPath(session, text === undefined ? "live" : "stream"), text, {
        snapshot: current(data => setTurn(data)),
        text: current(data => setTurn(value => ({ ...value, text: data.text }))),
        interim: current(data => setTurn(value => ({ ...value, interim: [...(value?.interim || []), data.text] }))),
        file: current(data => setTurn(value => ({ ...value, files: [...(value?.files || []), data] }))),
        prompt: current(data => setPrompts(values => [...values.filter(row => row.id !== data.requestId), { id: data.requestId, prompt: data.prompt }])),
        done: current(() => { completed = true; }),
        error: current(data => { failed = true; setError((data.message || "The original work could not continue. Its history was kept.") + " Edit the message to start a new attempt; sending it unchanged reconnects to this outcome."); }),
      }, ac.signal, requestId);
      if (!ac.signal.aborted && token === selection.current) {
        await refreshTail(session, token);
        if (!failed && !completed && text !== undefined) setError("The connection ended before completion was confirmed. Your draft is kept. Send again to reconnect to the same submission, without sending duplicate model input.");
        if (!failed && completed && text !== undefined) { drafts.current.delete(session.id); submissions.current.delete(session.id); setDraft(""); }
      }
    } catch (e) { if (!ac.signal.aborted && token === selection.current) setError(e.message); }
    finally {
      if (token === selection.current && !ac.signal.aborted) { setSending(false); setTurn(null); }
    }
  }
  async function send(event) {
    event.preventDefault();
    const session = selected;
    const text = draft.trim();
    const token = selection.current;
    if (!session || !text || flights.current.has(session.id)) return;
    flights.current.add(session.id);
    setSending(true); setError("");
    let submission = submissions.current.get(session.id);
    if (!submission || submission.text !== text) {
      submission = { text, requestId: crypto.randomUUID() };
      submissions.current.set(session.id, submission);
    }
    try {
      const result = await api(sessionPath(session, "prepare"), { method: "POST", body: {} });
      if (token !== selection.current || (drafts.current.get(session.id) || "").trim() !== text) return;
      setExecutionId(result.conversationId);
      await follow(session, text, token, submission.requestId);
    } catch (e) { if (token === selection.current) setError(e.message); }
    finally {
      flights.current.delete(session.id);
      if (token === selection.current) setSending(false);
    }
  }
  return html`<section class="sessions-screen" style="height:100%;overflow:auto;padding:24px 24px calc(128px + env(safe-area-inset-bottom));box-sizing:border-box">
    <header style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:24px">
      <h1>Sessions</h1>
      <select aria-label="Session agent" value=${botId} onChange=${e => setBot(e.target.value)}>
        ${bots.map(bot => html`<option key=${bot.id} value=${bot.id}>${bot.name}</option>`)}
      </select>
      ${selected && html`<button type="button" class="btn" onClick=${() => { selection.current++; connection.current?.abort(); setSelected(null); setBusy(false); setError(""); }}>All sessions</button>`}
    </header>
    ${error && html`<${Notice} tone="red">${error}<//>`}
    ${!bots.length && html`<p>No agents are available.</p>`}
    ${!selected ? html`<div aria-label="Saved sessions" style="display:grid;gap:12px;max-width:900px;margin:auto">
      ${sessions.map(session => html`<button type="button" key=${session.id} class="btn"
        style="display:flex;flex-direction:column;align-items:flex-start;justify-content:center;text-align:start;padding:16px;white-space:normal;height:auto;min-height:110px;gap:8px;line-height:1.4"
        onClick=${() => open(session)}>
        <strong>${session.title || "Untitled session"}</strong>
        <span>${session.channel} · ${session.current ? "Current work" : "Saved work"}</span>
        <small title=${session.id}>Session ${session.id.slice(-8)}</small>
      </button>`)}
      ${!busy && !error && botId && !sessions.length && html`<p>No saved sessions yet.</p>`}
      ${cursor && html`<button type="button" class="btn" disabled=${busy} onClick=${() => list(cursor)}>Load more sessions</button>`}
    </div>` : html`<article style="max-width:800px;margin:auto">
      <h2>${selected.title || "Untitled session"}</h2>
      ${!selected.historyAvailable && html`<p>${selected.historyUnavailableReason === "group-timeline" ? "Scoped group history is not available yet." : "This older session needs exact history recovery before it can be opened safely."}</p>`}
      ${messages.filter(message => !turn?.afterMessageId || message.id <= turn.afterMessageId).map(message => html`<section key=${message.id} style="padding:16px 0;border-bottom:1px solid var(--border)">
        <strong>${message.role === "user" ? "You" : "Assistant"}</strong>
        <${Markdown} text=${message.content} conv=${message.conversationId} />
        ${message.files?.length > 0 && html`<${DeliveredFiles} files=${message.files} conv=${message.conversationId} />`}
      </section>`)}
      ${page?.nextMessageId && html`<button type="button" class="btn" disabled=${busy} onClick=${() => open(selected, page)}>Load more history</button>`}
      ${page && !messages.length && html`<p>No messages in this session yet.</p>`}
      ${turn && html`<section aria-live="polite" style="padding:16px 0">
        ${turn.userText && html`<strong>You</strong><p>${turn.userText}</p>`}
        <strong>Assistant</strong>
        ${(turn.interim || []).map(text => html`<${Markdown} text=${text} conv=${executionId} />`)}
        <${Markdown} text=${turn.text || "Continuing original work..."} conv=${executionId} />
        ${turn.files?.length > 0 && html`<${DeliveredFiles} files=${turn.files} conv=${executionId} />`}
      </section>`}
      ${prompts.filter(row => row.id).map(row => html`<${PromptCard} key=${row.id} requestId=${row.id} fallback=${row.prompt} chatBot=${selected.botId} />`)}
      ${selected.historyAvailable && html`<form onSubmit=${send} style="display:grid;gap:12px;padding:24px 0">
        <label for="saved-work-message">Continue this session</label>
        <textarea id="saved-work-message" rows="3" disabled=${sending} value=${draft} onInput=${event => { setDraft(event.target.value); drafts.current.set(selected.id, event.target.value); }}
          placeholder="Continue the original work. If its runtime is unavailable, no replacement context will be started." />
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button type="submit" class="btn" disabled=${sending || busy || !draft.trim()}>${sending ? "Working..." : "Send"}</button>
          ${sending && executionId && html`<button type="button" class="btn" onClick=${() => api(`/conversations/${encodeURIComponent(executionId)}/stop`, { method: "POST", body: {} }).catch(e => setError(e.message))}>Stop</button>`}
          ${executionId && html`<button type="button" class="btn" onClick=${() => { location.hash = `/board/${encodeURIComponent(selected.botId)}/${encodeURIComponent(executionId)}`; }}>Open session Board</button>`}
        </div>
        <small>New/reset stays in the main chat. Sessions with unresolved legacy or background bindings remain protected.</small>
      </form>`}
    </article>`}
    ${busy && html`<p role="status">Loading sessions...</p>`}
  </section>`;
}


// Native Dotg Synapse editor: Preact + htm, no second React runtime or graph store.
// The server owns validation and TaskService owns every executable task/run.
import { useEffect, useRef, useState } from "preact/hooks";
import { html, Icon } from "../components/ui.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";

const panel = { background: "var(--color-primary-900, #171717)", border: "1px solid rgba(145,145,145,.18)", borderRadius: 16 };
const button = { border: "1px solid rgba(145,145,145,.28)", borderRadius: 9, padding: "8px 12px", background: "transparent", color: "inherit", cursor: "pointer" };
const field = { width: "100%", border: "1px solid rgba(145,145,145,.28)", color: "inherit", background: "rgba(120,120,120,.09)", borderRadius: 9, padding: 10 };
const surface = { position: "relative", width: 1800, height: 1100, backgroundImage: "radial-gradient(rgba(150,150,150,.22) 1px, transparent 1px)", backgroundSize: "22px 22px" };
const chip = (status) => ({
  background: status === "succeeded" ? "rgba(52,164,107,.18)" : status === "failed" || status === "missing" ? "rgba(216,65,65,.17)" :
    status === "running" ? "rgba(70,130,230,.2)" : "rgba(140,140,140,.12)",
  border: "1px solid rgba(145,145,145,.14)", color: "inherit", padding: "3px 7px", borderRadius: 20, fontSize: 11
});
const key = () => "n_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const label = { fontSize: 12, opacity: .68 };

export function SynapsePage({ bots = [] }) {
  const [flows, setFlows] = useState([]);
  const [flow, setFlow] = useState(null);
  const [botId, setBotId] = useState("");
  const [title, setTitle] = useState("New workflow");
  const [selected, setSelected] = useState("");
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const dragging = useRef(false);
  const choose = (graph) => { setFlow(graph); setDirty(false); setSelected(""); setFrom(""); };
  const reload = async (id) => {
    const list = await api("/synapse");
    setFlows(list.workflows);
    const next = list.workflows.find(x => x.id === id) || list.workflows[0] || null;
    if (next) choose(next);
    else choose(null);
  };
  useEffect(() => {
    if (frontendOnly) return;
    void reload().catch(e => setError(e.message));
  }, []);
  useEffect(() => { if (!botId && bots.length) setBotId(bots[0].id); }, [bots, botId]);
  const mutate = (change) => { setFlow(f => f ? change(f) : f); setDirty(true); setError(""); setNote(""); };
  const create = async () => {
    if (!botId || busy) return;
    setBusy(true); setError("");
    try {
      const result = await api("/synapse", { method: "POST", body: { botId, title: title.trim() || "New workflow" } });
      await reload(result.workflow.id);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const persist = async (graph) => {
    const result = await api("/synapse/" + encodeURIComponent(graph.id), {
      method: "PUT", body: { title: graph.title, revision: graph.revision, nodes: graph.nodes, edges: graph.edges }
    });
    choose(result.workflow);
    await reload(result.workflow.id);
    return result.workflow;
  };
  const save = async () => {
    if (!flow || busy) return;
    setBusy(true); setError("");
    try { await persist(flow); setNote("Workflow saved"); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const advance = async () => {
    if (!flow || busy) return;
    setBusy(true); setError("");
    try {
      const graph = dirty ? await persist(flow) : flow;
      const r = await api("/synapse/" + encodeURIComponent(graph.id) + "/advance", { method: "POST", body: {} });
      await reload(graph.id);
      setNote(r.error ? r.error : r.started.length ? r.started.length + " step(s) submitted to Dotg Tasks" : "No unblocked steps to start");
      if (r.error) setError(r.error);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!flow || busy || !window.confirm("Delete this workflow definition? Existing Dotg tasks will remain untouched.")) return;
    setBusy(true); setError("");
    try {
      await api("/synapse/" + encodeURIComponent(flow.id), { method: "DELETE" });
      await reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const addNode = () => {
    if (!flow) return;
    const i = flow.nodes.length;
    const node = { id: key(), title: "Production step " + (i + 1), brief: "Describe what the Dotg bot should produce", x: 80 + i % 5 * 280, y: 90 + Math.floor(i / 5) * 180 };
    mutate(f => ({ ...f, nodes: [...f.nodes, node] }));
    setSelected(node.id);
  };
  const updateNode = (id, patch) => mutate(f => ({ ...f, nodes: f.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }));
  const deleteNode = (node) => {
    if (node.taskId) return setError("Started steps belong to Dotg Tasks and cannot be removed from this workflow");
    mutate(f => ({ ...f, nodes: f.nodes.filter(n => n.id !== node.id), edges: f.edges.filter(e => e.from !== node.id && e.to !== node.id) }));
    setSelected("");
  };
  const connect = (id) => {
    if (!from || from === id) return;
    if (flow.edges.some(e => e.from === from && e.to === id)) return setFrom("");
    mutate(f => ({ ...f, edges: [...f.edges, { from, to: id }] }));
    setFrom(""); setSelected(id);
  };
  const drag = (e, node) => {
    if (e.button !== 0 || e.target.closest("button,input,textarea")) return;
    e.preventDefault(); dragging.current = true;
    const x = e.clientX, y = e.clientY, ox = node.x, oy = node.y;
    const move = ev => updateNode(node.id, { x: Math.round(ox + ev.clientX - x), y: Math.round(oy + ev.clientY - y) });
    const stop = () => { dragging.current = false; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop, { once: true });
  };
  const pick = flow?.nodes.find(n => n.id === selected);
  const color = { color: "var(--color-primary-0, #eee)" };
  if (frontendOnly) return html`<section style=${{ padding: 28, ...color }}><h2>Synapse</h2><p>Workflow editing and execution require the Dotg backend. No mock tasks or renders will be shown.</p></section>`;
  return html`<section data-synapse="" style=${{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", gap: 13, padding: 18, ...color }}>
    <header style=${{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
      <div><h2 style=${{ fontSize: 22, fontWeight: 600, margin: 0 }}>Synapse</h2><span style=${label}>Workflow graphs · executed by existing Dotg Tasks</span></div>
      <div style=${{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <select aria-label="Bot for new workflow" value=${botId} onChange=${e => setBotId(e.target.value)} style=${button}>
          ${bots.map(b => html`<option key=${b.id} value=${b.id}>${b.name}</option>`)}
        </select>
        <input style=${{ ...field, width: 170 }} aria-label="New workflow title" value=${title} onInput=${e => setTitle(e.target.value)} />
        <button style=${button} disabled=${busy || !botId} onClick=${create}>New workflow</button>
      </div>
    </header>
    ${error && html`<div role="alert" style=${{ color: "#ff8585" }}>${error}</div>`}
    ${note && html`<div role="status" style=${{ fontSize: 12, opacity: .82 }}>${note}</div>`}
    <div style=${{ display: "flex", flex: 1, minHeight: 0, gap: 12 }}>
      <nav aria-label="Workflows" style=${{ ...panel, width: 186, padding: 10, flexShrink: 0, overflowY: "auto" }}>
        <span style=${label}>Workflows</span>
        ${flows.map(f => html`<button key=${f.id} aria-current=${flow?.id === f.id ? "page" : undefined}
          onClick=${() => dirty && !window.confirm("Discard unsaved changes?") ? undefined : choose(f)}
          style=${{ ...button, display: "block", textAlign: "left", width: "100%", marginTop: 7, background: flow?.id === f.id ? "rgba(175,175,175,.18)" : "transparent" }}>
          <b style=${{ display: "block", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis" }}>${f.title}</b>
          <small style=${label}>${f.nodes.length} steps</small>
        </button>`)}
        ${!flows.length && html`<p style=${label}>Create a workflow to begin.</p>`}
      </nav>
      ${flow && html`<div style=${{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 10 }}>
        <div style=${{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input aria-label="Workflow name" value=${flow.title} onInput=${e => mutate(f => ({ ...f, title: e.target.value }))}
             style=${{ ...field, maxWidth: 270 }} />
          <button style=${button} onClick=${addNode} disabled=${busy}>+ Step</button>
          <button style=${button} onClick=${save} disabled=${busy || !dirty}>Save graph</button>
          <button style=${{ ...button, background: "rgba(230,230,230,.85)", color: "#111" }} onClick=${advance} disabled=${busy}>Start ready steps</button>
          <button style=${button} onClick=${() => { if (dirty && !window.confirm("Discard unsaved changes?")) return; void reload(flow.id).catch(e => setError(e.message)); }} disabled=${busy}>Refresh states</button>
          <button style=${{ ...button, color: "#ff9494" }} onClick=${remove} disabled=${busy}>Delete graph</button>
          <span style=${label}>Revision ${flow.revision}${dirty ? " · Unsaved" : ""}</span>
        </div>
        <div style=${{ display: "flex", flex: 1, minHeight: 0, gap: 12 }}>
          <div style=${{ ...panel, overflow: "auto", flex: 1, minWidth: 200 }}>
            <div style=${surface}>
              <svg viewBox="0 0 1800 1100" style=${{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
                ${flow.edges.map((e,i) => {
                  const a = flow.nodes.find(n => n.id === e.from), b = flow.nodes.find(n => n.id === e.to);
                  if (!a || !b) return null;
                  const ax = a.x + 242, ay = a.y + 58, bx = b.x, by = b.y + 58;
                  const bend = Math.max(48, Math.abs(bx - ax) / 2);
                  return html`<path key=${i} d=${`M ${ax} ${ay} C ${ax+bend} ${ay}, ${bx-bend} ${by}, ${bx} ${by}`}
                    stroke="#8c8c9b" strokeWidth="2" fill="none" />`;
                })}
              </svg>
              ${flow.nodes.map(n => html`<article key=${n.id} aria-label=${n.title} onPointerDown=${e => drag(e,n)}
                style=${{ ...panel, position: "absolute", left: n.x, top: n.y, width: 242, minHeight: 116, padding: 11,
                  userSelect: "none", cursor: "grab", border: selected === n.id ? "1px solid rgba(240,240,240,.75)" : panel.border }}>
                <div style=${{ display: "flex", justifyContent: "space-between", gap: 4, alignItems: "center" }}>
                  <button onClick=${() => setSelected(n.id)} style=${{ ...button, border: 0, padding: "2px 0", textAlign: "left", fontWeight: 600, fontSize: 13 }}>
                    ${n.title}</button><span style=${chip(n.status)}>${n.status}</span>
                </div>
                <div style=${{ fontSize: 12, opacity: .63, marginTop: 9, minHeight: 33, overflow: "hidden" }}>${n.latest || n.brief.slice(0, 95)}</div>
                <div style=${{ display: "flex", alignItems: "center", gap: 7, marginTop: 7 }}>
                  <button style=${{ ...button, fontSize: 11, padding: "4px 7px" }} onClick=${() => { setSelected(n.id); setFrom(from === n.id ? "" : n.id); }}>${from === n.id ? "Cancel link" : "Connect from"}</button>
                  ${from && from !== n.id && html`<button style=${{ ...button, fontSize: 11, padding: "4px 7px" }} onClick=${() => connect(n.id)}>Connect here</button>`}
                  ${n.taskId && html`<span style=${label} title=${n.taskId}>${n.taskId.slice(0, 8)}</span>`}
                </div>
              </article>`)}
            </div>
          </div>
          <aside style=${{ ...panel, width: 255, flexShrink: 0, overflowY: "auto", padding: 12 }}>
            ${pick ? html`<div style=${{ display: "grid", gap: 10 }}>
              <b>Step inspector</b>
              <label style=${label}>Title<input style=${{ ...field, marginTop: 5 }} value=${pick.title} disabled=${!!pick.taskId}
                onInput=${e => updateNode(pick.id,{title:e.target.value})} /></label>
              <label style=${label}>Task brief<textarea style=${{ ...field, marginTop: 5, minHeight: 140, resize: "vertical" }} value=${pick.brief}
                disabled=${!!pick.taskId} onInput=${e => updateNode(pick.id,{brief:e.target.value})} /></label>
              <span style=${label}>Owner: ${(bots.find(b => b.id === flow.botId)?.name) || flow.botId}</span>
              <span style=${label}>Execution: ${pick.status}</span>
              ${pick.taskId && html`<p style=${{ ...label, overflowWrap: "anywhere" }}>Dotg task: ${pick.taskId}<br/>Workspace: ${pick.task?.folder || "n/a"}</p>`}
              <span style=${label}>Prerequisites</span>
              ${flow.edges.filter(e => e.to === pick.id).map(e => html`<div key=${e.from} style=${{ display: "flex", gap: 5, alignItems: "center", fontSize: 12 }}>
                <span style=${{ flex: 1 }}>${flow.nodes.find(n => n.id === e.from)?.title}</span>
                <button aria-label="Remove connection" disabled=${!!pick.taskId} onClick=${() => mutate(f => ({ ...f, edges: f.edges.filter(q => q !== e) }))} style=${button}>×</button>
              </div>`)}
              <button style=${button} disabled=${!!pick.taskId} onClick=${() => deleteNode(pick)}>Remove step</button>
              ${pick.taskId && html`<p style=${label}>Retry, approve, cancel and inspect runs through Dotg's existing Tasks interface.</p>`}
            </div>` : html`<div style=${label}>Select a node to edit it. Drag a node to move it, or use Connect from / Connect here to set dependencies.</div>`}
          </aside>
        </div>
      </div>`}
    </div>
  </section>`;
}

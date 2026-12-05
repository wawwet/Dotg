import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BoardSurface } from "../components/board/surface";
import { positionOf, toWorld, type Board, type BoardClient, type BoardEdit, type BoardSummary, type Camera,
  type Element, type Mention, type Point, type Resource } from "../components/board/types";
import { Button } from "../modules/button";

const origin: Camera = { x: 0, y: 0, zoom: 1 };
type Draft = { element?: Element; point: Point; text: string; mentions: Mention[] };
const explain = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

function useOptions(options: BoardClient["options"], query: string | null) {
  const [result, setResult] = useState<{ query: string; items: Resource[]; error?: string } | null>(null);
  useEffect(() => {
    if (!options || query === null) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void options(query).then(
        items => { if (active) setResult({ query, items }); },
        cause => { if (active) setResult({ query, items: [], error: explain(cause) }); },
      );
    }, 140);
    return () => { active = false; window.clearTimeout(timer); };
  }, [options, query]);
  return result?.query === query ? result : null;
}

export function BoardPage({ client }: { client: BoardClient }) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<Board | null>(null);
  const [camera, setCamera] = useState<Camera>(origin);
  const [size, setSize] = useState<Point>({ x: 0, y: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const [createName, setCreateName] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState(0);
  const [picker, setPicker] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const inFlight = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const inline = useRef<HTMLDivElement>(null);
  const measure = useCallback((p: Point) => setSize(p), []);
  const mentionMatch = draft?.text.slice(0, cursor).match(/(?:^|\s)(@[^\s@]*)$/);
  const mentionToken = mentionMatch?.[1];
  const library = useOptions(client.options, picker);
  const suggestions = useOptions(client.options, mentionToken === undefined ? null : mentionToken.slice(1));

  function setCurrent(next: Board | null) {
    setBoard(next);
    setCamera(origin);
    setSelected(null);
    setDraft(null);
    setPicker(null);
  }
  useEffect(() => {
    let live = true;
    inFlight.current = true;
    setBusy(true);
    void (async () => {
      try {
        const list = await client.list();
        const first = list[0] ? await client.read(list[0].id) : null;
        if (live) { setBoards(list); setCurrent(first); }
      } catch (cause) { if (live) setError(explain(cause)); }
      finally { if (live) { inFlight.current = false; setBusy(false); } }
    })();
    return () => { live = false; };
  }, [client]);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft?.text, camera.zoom, size.x, size.y]);

  async function task(fn: () => Promise<void>) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try { await fn(); return true; }
    catch (cause) { setError(explain(cause)); return false; }
    finally { inFlight.current = false; setBusy(false); }
  }
  const apply = async (action: BoardEdit) => board ? task(async () => setBoard(await client.edit(board, action))) : false;
  const spawn = () => {
    const p = toWorld({ x: Math.max(24, (size.x - 260) / 2), y: Math.max(24, size.y / 3) }, camera);
    // Offset a new entry if another one already starts at this point.
    for (let i = 0; board && i < board.elements.length; i++) {
      if (!board.elements.some(e => {
        const at = positionOf(board, e.id);
        return Math.abs(at.x - p.x) < 24 && Math.abs(at.y - p.y) < 24;
      })) break;
      p.x += 26;
      p.y += 26;
    }
    return p;
  };
  const insertText = (point: Point) => {
    if (!board || inFlight.current || draft || picker !== null) return;
    // Mount and focus inside the trusted double-tap so mobile browsers can open the keyboard.
    openDraft({ point: { x: point.x - 8, y: point.y - 5 }, text: "", mentions: [] });
  };
  function openDraft(next: Draft) {
    flushSync(() => { setCursor(0); setDraft(next); });
    input.current?.focus({ preventScroll: true });
    input.current?.setSelectionRange(0, 0);
  }
  const edit = (element: Element) => {
    if (!board || element.asset?.mimeText === undefined) return;
    openDraft({ element, point: positionOf(board, element.id), text: element.asset.mimeText, mentions: element.asset.mentions ?? [] });
  };
  const chooseMention = (option: Resource) => {
    if (!draft || mentionToken === undefined) return;
    const start = cursor - mentionToken.length;
    const text = draft.text.slice(0, start) + option.label + " " + draft.text.slice(cursor);
    const next = start + option.label.length + 1;
    setDraft({ ...draft, text, mentions: [...draft.mentions.filter(m => m.label !== option.label), option] });
    setCursor(next);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next, next); });
  };
  const saveNote = async () => {
    if (!draft || inFlight.current) return;
    if (!draft.text.trim()) { setDraft(null); return; }
    const tokens = new Set(draft.text.match(/@[A-Za-z0-9][A-Za-z0-9._:-]*/g) ?? []);
    const ok = await apply({ kind: "text", elementId: draft.element?.id, assetRevision: draft.element?.asset?.revision,
      position: draft.element ? undefined : draft.point, text: draft.text,
      mentions: draft.mentions.filter(m => tokens.has(m.label)).map(({ unitId, label }) => ({ unitId, label })) });
    if (ok) setDraft(null);
  };
  const zoom = (factor: number) => {
    const next = Math.min(2.5, Math.max(.35, camera.zoom * factor));
    const anchor = { x: size.x / 2, y: size.y / 2 };
    const point = toWorld(anchor, camera);
    setCamera({ x: anchor.x - point.x * next, y: anchor.y - point.y * next, zoom: next });
  };
  const editorLeft = draft ? camera.x + draft.point.x * camera.zoom : 0;
  const editorTop = draft ? camera.y + draft.point.y * camera.zoom : 0;
  const overlay = draft ? {
    left: editorLeft,
    top: editorTop,
    width: Math.min(260 * camera.zoom, Math.max(64, size.x - editorLeft)),
    fontSize: Math.max(16, 16 * camera.zoom),
    lineHeight: `${Math.max(21, 21 * camera.zoom)}px`,
    maxHeight: Math.max(28, size.y - editorTop - 8),
  } : undefined;
  const editing = draft !== null;

  return <section className="board-workspace" data-screen="board" aria-label="Board workspace"
    onPointerDownCapture={e => {
      if (!draft || !(e.target instanceof HTMLCanvasElement)) return;
      e.preventDefault();
      e.stopPropagation();
      void saveNote();
    }}>
    <div className="board-toolbar">
      <h1>Board</h1>
      {boards.length > 0 && <select aria-label="Current board" disabled={busy || editing} value={board?.id ?? ""}
        onChange={e => { const id = e.currentTarget.value; void task(async () => setCurrent(await client.read(id))); }}>
        {boards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
      <Button size="sm" disabled={busy || editing} onClick={() => { setDraft(null); setPicker(null); setCreateName(""); }}>New board</Button>
      {board && <>
        {client.options && <Button size="sm" disabled={busy || editing} onClick={() => { setDraft(null); setPicker(value => value === null ? "" : null); }}>Library</Button>}
        <div className="board-view-controls">
          <Button variant="ghost" size="sm" disabled={editing} aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}>−</Button>
          <Button variant="ghost" size="sm" disabled={editing} aria-label="Reset view" onClick={() => setCamera(origin)}>{Math.round(camera.zoom * 100)}%</Button>
          <Button variant="ghost" size="sm" disabled={editing} aria-label="Zoom in" onClick={() => zoom(1.25)}>+</Button>
        </div>
      </>}
    </div>
    {client.local && <p className="board-note">Local preview. Notes and positions are saved in this browser.</p>}
    {error && <p className="board-note" role="alert">{error}</p>}
    {createName !== null && <form className="board-toolbar" onSubmit={e => {
      e.preventDefault();
      const name = createName.trim();
      if (name) void task(async () => {
        const next = await client.create(name);
        setBoards(list => [next, ...list]);
        setCurrent(next);
        setCreateName(null);
      });
    }}>
      <input aria-label="Board name" placeholder="Board name" autoFocus maxLength={100} value={createName}
        onChange={e => setCreateName(e.target.value)} />
      <Button size="sm" variant="primary" type="submit" disabled={busy || !createName.trim()}>Create</Button>
      <Button size="sm" variant="ghost" onClick={() => setCreateName(null)}>Cancel</Button>
    </form>}
    {board ? <BoardSurface key={board.id} board={board} camera={camera} selected={editing ? null : selected} editingId={draft?.element?.id} locked={busy || !!draft || picker !== null}
      onSize={measure} onCamera={setCamera} onSelect={setSelected} onEdit={edit} onInsertText={insertText}
      onMove={(elementId, position) => apply({ kind: "position", elementId, position })}>
      {picker !== null && <div className="board-picker">
        <input aria-label="Find a Library item" placeholder="Search shared resources" autoFocus value={picker} onChange={e => setPicker(e.target.value)} />
        <div className="board-options" aria-label="Library items">
          {library?.items.map(item => <Button key={item.unitId} size="sm" variant="ghost" disabled={busy}
            onClick={() => { void apply({ kind: "elements", unitId: item.unitId, position: spawn() }).then(ok => { if (ok) setPicker(null); }); }}>
            {item.name}
          </Button>)}
        </div>
        <p className="board-note">{library?.error ?? (!library ? "Loading…" : library.items.length ? "" : "No shared resources found.")}</p>
        <Button size="sm" variant="ghost" onClick={() => setPicker(null)}>Close</Button>
      </div>}
      {draft && <div ref={inline} className="board-inline-text" style={overlay}
        onBlur={e => { if (!inline.current?.contains(e.relatedTarget)) void saveNote(); }}>
        <textarea ref={input} aria-label="Board text" aria-keyshortcuts="Control+Enter Meta+Enter Escape"
          dir={draft.text ? "auto" : "ltr"} placeholder="Lorem ipsum" rows={1} value={draft.text} maxLength={12000} readOnly={busy}
          style={{ padding: `${5 * camera.zoom}px ${8 * camera.zoom}px` }}
          onSelect={e => setCursor(e.currentTarget.selectionStart)}
          onChange={e => { setCursor(e.target.selectionStart); setDraft({ ...draft, text: e.target.value }); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || busy) return;
            if (e.key === "Escape") { e.stopPropagation(); setDraft(null); }
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void saveNote(); }
          }} />
        {!!suggestions?.items.length && <div className="board-options board-inline-suggestions" aria-label="Mention suggestions">
          {suggestions.items.slice(0, 8).map(item => <Button size="sm" variant="ghost" key={item.unitId}
            onMouseDown={e => e.preventDefault()} onClick={() => chooseMention(item)}>{item.name}</Button>)}
        </div>}
        {suggestions?.error && <p className="board-note" role="alert">{suggestions.error}</p>}
      </div>}
      {!board.elements.length && !draft && picker === null && <p className="board-surface-hint">Double-tap or double-click to type.</p>}
    </BoardSurface> : <p className="board-note">{busy ? "Loading boards…" : "Create a board to start."}</p>}
  </section>;
}

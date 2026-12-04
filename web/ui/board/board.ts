/** The Board surface has a separate spatial view over shared Library identities. */
type Point = { x: number; y: number };
type Bounds = Point & { width: number; height: number };
type Mention = { unitId: string; label: string; name?: string; kind?: string };
type ElementView = Bounds & { id: string; unitId: string; asset: null | {
  id: string; name: string; kind: string; storage: string; mimeText?: string; mentions?: Mention[]; revision?: number;
} };
type Work = { botId: string; conversationId: string; workId: string };
type Board = { id: string; name: string; revision: number; elements: ElementView[]; work?: Work };
type Bot = { id: string; name: string };
type BoardListItem = { id: string; name: string };
type Drag = { mode: "move" | "pan" | "marquee"; start: Point; screen: Point; shift: boolean;
  positions: ElementView[]; moved: boolean; capture: HTMLElement };
type Draft = { bounds: Bounds; elementId?: string; assetRevision?: number; text: string; mentions: Mention[] };

async function api<T>(route: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const res = await fetch("/amb/api" + route, { method, headers: {
    "x-amb-lang": document.documentElement.lang || "en",
    ...(body === undefined ? {} : { "content-type": "application/json" }),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(result.error || "Connect to the DotG server to use Boards.");
  return result as T;
}

const html = `
<section class="dg-board" aria-label="Spatial board">
  <header class="dg-board-header">
    <a class="dg-board-brand" href="#/home" aria-label="DotG home"><span>◈</span></a>
    <a class="dg-board-crumb" href="#/boards">Boards</a><span class="dg-board-separator">/</span>
    <strong data-field="title">Workspace</strong>
    <span class="dg-board-status" data-field="status" role="status"></span>
    <div class="dg-board-header-actions"><button type="button" data-action="new">+ New board</button></div>
  </header>
  <section class="dg-board-start" data-role="start" hidden>
    <div class="dg-board-start-inner"><span class="dg-board-kicker">DOTG WORKSPACE</span><h1>Your boards</h1>
    <p>Put thoughts, references, and results in one space.</p>
    <form data-role="create"><input name="name" aria-label="Board name" placeholder="Name your board" maxlength="100" required><button>Create board</button></form>
    <ul data-role="list"></ul></div>
  </section>
  <section class="dg-board-body" data-role="body" hidden>
    <div class="dg-board-viewport" data-role="viewport" tabindex="0" aria-label="Free canvas">
      <div class="dg-board-layer" data-role="layer"></div>
      <div class="dg-board-marquee" data-role="marquee" hidden></div>
    </div>
    <div class="dg-board-caption"><span></span> SPATIAL BOARD</div>
    <div class="dg-board-foot">
      <div class="dg-board-tools" role="toolbar" aria-label="Canvas tools">
        <button type="button" data-action="select" title="Select (V)" aria-pressed="true"><span>⊹</span> Select</button>
        <button type="button" data-action="pan" title="Pan (H)" aria-pressed="false"><span>✥</span> Pan</button>
        <button type="button" data-action="note" title="Text (T)" aria-pressed="false"><span>T</span> Text</button>
        <button type="button" data-action="image" title="Upload an image"><span>▧</span> Image</button>
        <button type="button" data-action="library" title="Place from Library"><span>▤</span> Library</button>
      </div>
      <div class="dg-board-scale"><button type="button" data-action="zoom-out" aria-label="Zoom out">−</button><button type="button" data-action="reset" title="Reset view" data-field="scale">100%</button><button type="button" data-action="zoom-in" aria-label="Zoom in">+</button></div>
    </div>
    <section class="dg-board-library" data-role="library" hidden aria-label="Library"><header><b>Place from Library</b><button type="button" data-action="library" aria-label="Close Library">×</button></header><div data-role="library-items"></div></section>
    <form class="dg-board-run" data-role="run">
      <div class="dg-board-run-top"><span data-field="selection">Select elements to work with</span><a data-role="thread" hidden>Open chat</a></div>
      <div class="dg-board-run-row"><select name="bot" aria-label="Choose bot"></select><input name="prompt" aria-label="Ask the bot" placeholder="Ask about the selection…" maxlength="4000" required><button type="submit">Send</button></div>
    </form>
    <input type="file" data-role="upload" accept="image/avif,image/jpeg,image/png,image/webp,image/gif" hidden>
  </section>
</section>`;

class BoardSurface extends HTMLElement {
  private board: Board | undefined;
  private bots: Bot[] = [];
  private selected = new Set<string>();
  private mode: "select" | "pan" | "note" = "select";
  private camera = { x: 0, y: 0, scale: 1 };
  private drag: Drag | undefined;
  private draft: Draft | undefined;
  private busy = false;
  private picking = 0;
  private mounted = false;

  private field<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.querySelector<T>(`[data-field="${name}"]`)!;
  }
  private node<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.querySelector<T>(`[data-role="${name}"]`)!;
  }
  private get layer() { return this.node("layer"); }
  private get viewport() { return this.node("viewport"); }
  private get bot() { return this.node<HTMLFormElement>("run").querySelector<HTMLSelectElement>("select")!; }

  connectedCallback() {
    if (this.mounted) return;
    this.mounted = true;
    this.innerHTML = html;
    this.addEventListener("click", e => void this.clicked(e));
    this.addEventListener("keydown", e => this.key(e));
    this.node<HTMLFormElement>("create").addEventListener("submit", e => {
      e.preventDefault();
      const name = String(new FormData(e.currentTarget as HTMLFormElement).get("name") ?? "").trim();
      if (name && !this.busy) void this.create(name);
    });
    this.node<HTMLFormElement>("run").addEventListener("submit", e => { e.preventDefault(); void this.run(); });
    const upload = this.node<HTMLInputElement>("upload");
    upload.addEventListener("change", () => { if (upload.files?.[0]) void this.upload(upload.files[0]); upload.value = ""; });
    this.viewport.addEventListener("pointerdown", e => this.down(e));
    this.viewport.addEventListener("pointermove", e => this.move(e));
    this.viewport.addEventListener("pointerup", e => this.up(e));
    this.viewport.addEventListener("pointercancel", () => { this.drag = undefined; this.node("marquee").hidden = true; this.render(); });
    this.viewport.addEventListener("dblclick", e => this.edit(e));
    this.viewport.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    this.viewport.addEventListener("drop", e => {
      const file = e.dataTransfer?.files[0];
      if (file?.type.startsWith("image/")) { e.preventDefault(); void this.upload(file); }
    });
    this.viewport.addEventListener("wheel", e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, this.relative(e));
    }, { passive: false });
    void this.load();
  }

  private async load() {
    try {
      const [agents, data] = await Promise.all([api<{ bots: Bot[] }>("/bots"), api<{ boards: BoardListItem[] }>("/boards")]);
      this.bots = agents.bots;
      this.bot.replaceChildren(...this.bots.map(b => new Option("@" + b.name, b.id)));
      const id = this.getAttribute("board-id");
      if (id) this.board = (await api<{ board: Board }>("/boards/" + encodeURIComponent(id))).board;
      else this.node("list").replaceChildren(...data.boards.map(b => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "#/boards/" + encodeURIComponent(b.id);
        a.textContent = b.name;
        li.append(a);
        return li;
      }));
      this.render();
      if (this.board && this.board.elements.length) this.fit();
    } catch (e) { this.status(e); }
  }

  private status(value: unknown) {
    this.field("status").textContent = value instanceof Error ? value.message : String(value);
    this.field("status").dataset.error = value instanceof Error ? "true" : "false";
  }

  private async create(name: string) {
    this.busy = true;
    try {
      const { board } = await api<{ board: Board }>("/boards", { name, botId: this.bot.value });
      location.hash = "#/boards/" + encodeURIComponent(board.id);
    } catch (e) { this.status(e); }
    finally { this.busy = false; }
  }

  private relative(e: MouseEvent): Point {
    const rect = this.viewport.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  private world(screen: Point): Point {
    return { x: (screen.x - this.camera.x) / this.camera.scale, y: (screen.y - this.camera.y) / this.camera.scale };
  }

  private transform() {
    const { x, y, scale } = this.camera;
    this.layer.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.viewport.style.setProperty("--board-grid-x", x + "px");
    this.viewport.style.setProperty("--board-grid-y", y + "px");
    this.viewport.style.setProperty("--board-grid-step", (22 * scale) + "px");
    this.field("scale").textContent = Math.round(scale * 100) + "%";
  }

  private zoom(factor: number, screen: Point) {
    const p = this.world(screen);
    this.camera.scale = Math.min(2.5, Math.max(.25, this.camera.scale * factor));
    this.camera.x = screen.x - p.x * this.camera.scale;
    this.camera.y = screen.y - p.y * this.camera.scale;
    this.transform();
  }

  private fit() {
    if (!this.board?.elements.length) {
      this.camera = { x: 0, y: 0, scale: 1 };
    } else {
      const minX = Math.min(...this.board.elements.map(e => e.x));
      const minY = Math.min(...this.board.elements.map(e => e.y));
      const maxX = Math.max(...this.board.elements.map(e => e.x + e.width));
      const maxY = Math.max(...this.board.elements.map(e => e.y + e.height));
      const scale = Math.max(.25, Math.min(1, (this.viewport.clientWidth - 110) / (maxX - minX),
        (this.viewport.clientHeight - 175) / (maxY - minY)));
      this.camera = { x: 55 - minX * scale, y: 85 - minY * scale, scale };
    }
    this.transform();
  }

  private setMode(mode: typeof this.mode) {
    this.mode = mode;
    this.viewport.dataset.mode = mode;
    for (const b of this.querySelectorAll<HTMLButtonElement>('[data-action="select"],[data-action="pan"],[data-action="note"]'))
      b.setAttribute("aria-pressed", String(b.dataset.action === mode));
  }

  private selection() {
    for (const node of this.layer.querySelectorAll<HTMLElement>("[data-element]")) {
      const selected = this.selected.has(node.dataset.element!);
      node.dataset.selected = String(selected);
      node.setAttribute("aria-pressed", String(selected));
    }
    this.field("selection").textContent = this.selected.size ? `${this.selected.size} selected` : "Select elements to work with";
    this.node("run").querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = !this.selected.size || this.busy;
  }

  private render() {
    this.node("start").hidden = !!this.board;
    this.node("body").hidden = !this.board;
    this.field("title").textContent = this.board?.name ?? "Workspace";
    if (!this.board) return;
    if (this.board.work) this.bot.value = this.board.work.botId;
    this.bot.disabled = !!this.board.work;
    const thread = this.node<HTMLAnchorElement>("thread");
    thread.hidden = !this.board.work;
    if (this.board.work) {
      thread.href = "#/session/" + encodeURIComponent(this.board.work.botId) + "/" +
        encodeURIComponent(this.board.work.workId) + "?conversation=" + encodeURIComponent(this.board.work.conversationId);
    }
    this.layer.replaceChildren(...this.board.elements.map(p => this.element(p)));
    this.viewport.querySelector(".dg-board-empty")?.remove();
    if (!this.board.elements.length) {
      const empty = document.createElement("p");
      empty.className = "dg-board-empty";
      empty.textContent = "Double-click anywhere to write, or drop an image here.";
      this.viewport.append(empty);
    }
    this.transform();
    this.selection();
  }

  private element(p: ElementView): HTMLElement {
    const el = document.createElement("div");
    el.className = "dg-board-element";
    el.dataset.element = p.id;
    el.dataset.kind = p.asset?.kind || "missing";
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", p.asset?.name ?? "Unavailable resource");
    Object.assign(el.style, { left: p.x + "px", top: p.y + "px", width: p.width + "px", minHeight: p.height + "px" });
    if (p.asset?.kind === "image" && p.asset.storage === "file") {
      const image = document.createElement("img");
      image.alt = p.asset.name;
      image.draggable = false;
      image.src = "/amb/api/library/" + encodeURIComponent(p.asset.id) + "/file";
      image.style.height = p.height + "px";
      const label = document.createElement("small");
      label.textContent = p.asset.name;
      el.append(image, label);
    } else if (p.asset?.mimeText !== undefined) {
      const split = p.asset.mimeText.split(/(@[A-Za-z0-9][A-Za-z0-9._:-]*)/g);
      for (const part of split) {
        if (p.asset.mentions?.some(m => m.label === part)) {
          const tag = document.createElement("span");
          tag.className = "dg-board-mention";
          tag.textContent = part;
          el.append(tag);
        } else el.append(document.createTextNode(part));
      }
    } else {
      const kind = document.createElement("small");
      kind.textContent = (p.asset?.kind || "missing").toUpperCase();
      const name = document.createElement("strong");
      name.textContent = p.asset?.name ?? "Unavailable resource";
      el.append(kind, name);
    }
    return el;
  }

  private down(e: PointerEvent) {
    if (this.draft || (e.button !== 0 && e.button !== 1) || !this.board) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-element]");
    const screen = this.relative(e), at = this.world(screen);
    if (e.button === 0 && this.mode === "note") {
      e.preventDefault();
      this.begin({ bounds: { ...at, width: 320, height: 116 }, text: "", mentions: [] });
      return;
    }
    let mode: Drag["mode"] = "marquee";
    if (this.mode === "pan" || e.button === 1) mode = "pan";
    else if (target) {
      mode = "move";
      const id = target.dataset.element!;
      if (e.shiftKey && this.selected.has(id)) {
        this.selected.delete(id); this.selection(); return;
      }
      if (!this.selected.has(id)) {
        if (!e.shiftKey) this.selected.clear();
        this.selected.add(id);
      }
    } else if (!e.shiftKey) this.selected.clear();
    const capture = mode === "move" && target ? target : this.viewport;
    this.drag = { mode, start: mode === "pan" ? { ...this.camera } : at, screen, shift: e.shiftKey, moved: false,
      positions: this.board.elements.filter(p => this.selected.has(p.id)), capture };
    capture.setPointerCapture(e.pointerId);
    if (!target) this.viewport.focus({ preventScroll: true });
    this.selection();
  }

  private move(e: PointerEvent) {
    if (!this.drag) return;
    const d = this.drag, screen = this.relative(e);
    const dx = screen.x - d.screen.x, dy = screen.y - d.screen.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.mode === "pan") {
      this.camera.x = d.start.x + dx; this.camera.y = d.start.y + dy; this.transform();
    } else if (d.mode === "move") {
      for (const p of d.positions) {
        const el = this.layer.querySelector<HTMLElement>(`[data-element="${p.id}"]`);
        if (el) el.style.transform = `translate(${dx / this.camera.scale}px, ${dy / this.camera.scale}px)`;
      }
    } else {
      const box = this.node("marquee");
      box.hidden = false;
      Object.assign(box.style, { left: Math.min(screen.x, d.screen.x) + "px", top: Math.min(screen.y, d.screen.y) + "px",
        width: Math.abs(dx) + "px", height: Math.abs(dy) + "px" });
    }
  }

  private up(e: PointerEvent) {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = undefined;
    if (d.capture.hasPointerCapture(e.pointerId)) d.capture.releasePointerCapture(e.pointerId);
    this.node("marquee").hidden = true;
    if (!d.moved) return;
    const at = this.world(this.relative(e));
    if (d.mode === "move") {
      const changes = d.positions.map(p => ({ id: p.id, x: p.x + at.x - d.start.x, y: p.y + at.y - d.start.y }));
      if (!this.busy) void this.mutate("move", { elements: changes });
      else this.render();
    } else if (d.mode === "marquee") {
      if (!d.shift) this.selected.clear();
      const rect = { l: Math.min(at.x, d.start.x), t: Math.min(at.y, d.start.y),
        r: Math.max(at.x, d.start.x), b: Math.max(at.y, d.start.y) };
      for (const p of this.board?.elements ?? []) if (p.x < rect.r && p.y < rect.b && p.x + p.width > rect.l && p.y + p.height > rect.t)
        this.selected.add(p.id);
      this.selection();
    }
  }

  private edit(e: MouseEvent) {
    if (!this.board || this.mode !== "select" || this.draft) return;
    const node = (e.target as HTMLElement).closest<HTMLElement>("[data-element]");
    const p = this.board.elements.find(el => el.id === node?.dataset.element);
    if (!p) this.begin({ bounds: { ...this.world(this.relative(e)), width: 320, height: 116 }, text: "", mentions: [] });
    else if (p.asset?.mimeText !== undefined) this.begin({ bounds: p, elementId: p.id, assetRevision: p.asset.revision, text: p.asset.mimeText, mentions: p.asset.mentions ?? [] });
  }

  private begin(draft: Draft) {
    if (this.draft || this.busy) return;
    this.draft = draft;
    const sheet = document.createElement("form");
    sheet.className = "dg-board-editor";
    Object.assign(sheet.style, { left: draft.bounds.x + "px", top: draft.bounds.y + "px", width: draft.bounds.width + "px" });
    sheet.innerHTML = '<textarea aria-label="Board text" placeholder="Write on the board…  @ to reference"></textarea><div class="dg-board-editor-actions"><button type="button" data-action="cancel-note">Cancel</button><button type="submit">Save text</button></div><div class="dg-board-mentions" hidden></div>';
    this.layer.append(sheet);
    const textarea = sheet.querySelector("textarea")!;
    textarea.value = draft.text;
    const suggestions = sheet.querySelector<HTMLElement>(".dg-board-mentions")!;
    textarea.addEventListener("input", () => void this.suggest(textarea, suggestions));
    textarea.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopPropagation(); this.cancelNote(); }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sheet.requestSubmit();
    });
    sheet.addEventListener("submit", e => {
      e.preventDefault();
      const text = textarea.value;
      if (!text.trim()) return;
      const mentions = draft.mentions.filter(m => text.includes(m.label)).map(({ unitId, label }) => ({ unitId, label }));
      void this.mutate("text", { text, mentions, botId: this.bot.value,
        ...(draft.elementId ? { elementId: draft.elementId, assetRevision: draft.assetRevision } : { bounds: draft.bounds }) },
      () => { this.draft = undefined; this.setMode("select"); });
    });
    textarea.focus();
  }

  private cancelNote() {
    this.draft = undefined;
    this.picking++;
    this.layer.querySelector(".dg-board-editor")?.remove();
    this.setMode("select");
  }

  private async suggest(textarea: HTMLTextAreaElement, menu: HTMLElement) {
    const seq = ++this.picking, before = textarea.value.slice(0, textarea.selectionStart);
    const match = before.match(/(?:^|\s)@([\p{L}\p{N}_.:-]*)$/u);
    if (!match || !this.bot.value) { menu.hidden = true; return; }
    try {
      const { items } = await api<{ items: Mention[] }>("/boards/mentions?bot=" + encodeURIComponent(this.bot.value) + "&q=" + encodeURIComponent(match[1]));
      if (seq !== this.picking || !this.draft) return;
      menu.replaceChildren(...items.slice(0, 8).map(item => {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = `@ ${item.name} · ${item.kind}`;
        b.addEventListener("pointerdown", e => e.preventDefault());
        b.addEventListener("click", () => {
          textarea.setRangeText(item.label + " ", before.length - match[1].length - 1, before.length, "end");
          this.draft!.mentions = [...this.draft!.mentions.filter(m => m.label !== item.label), item];
          menu.hidden = true; textarea.focus();
        });
        return b;
      }));
      menu.hidden = !menu.childElementCount;
    } catch { menu.hidden = true; }
  }

  private async mutate(action: string, body: object, then?: () => void) {
    if (!this.board || this.busy) return;
    this.busy = true;
    this.selection();
    this.status(action === "run" ? "Bot is working…" : "Saving…");
    try {
      const { board } = await api<{ board: Board }>("/boards/" + encodeURIComponent(this.board.id) + "/" + action,
        { revision: this.board.revision, ...body });
      this.board = board;
      then?.();
      this.render();
      this.status(action === "run" ? "Result placed on board" : "Saved");
    } catch (e) {
      this.status(e);
      if (!this.draft) this.render();
    } finally { this.busy = false; this.selection(); }
  }

  private dropBounds(width = 320, height = 205): Bounds {
    const offset = (this.board?.elements.length ?? 0) * 28 % 180;
    return { ...this.world({ x: 72 + offset, y: 112 + offset }), width, height };
  }

  private async upload(file: File) {
    if (!this.board || this.busy) return;
    this.status("Uploading image…");
    try {
      const response = await fetch("/amb/api/library/upload?name=" + encodeURIComponent(file.name),
        { method: "POST", headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) }, body: file });
      const body = await response.json() as { error?: string; item?: { unitId: string } };
      if (!response.ok || !body.item) throw Error(body.error || "Image upload failed");
      await this.mutate("place", { unitId: body.item.unitId, bounds: this.dropBounds() });
    } catch (e) { this.status(e); }
  }

  private async library() {
    const panel = this.node("library");
    panel.hidden = !panel.hidden;
    if (panel.hidden) return;
    try {
      const { items } = await api<{ items: { unitId: string; name: string; kind: string }[] }>("/library?limit=48");
      this.node("library-items").replaceChildren(...items.filter(item => item.kind !== "board").map(item => {
        const row = document.createElement("button");
        row.type = "button"; row.textContent = item.name + " · " + item.kind;
        row.addEventListener("click", () => {
          panel.hidden = true;
          void this.mutate("place", { unitId: item.unitId, bounds: this.dropBounds(300, item.kind === "image" ? 200 : 94) });
        });
        return row;
      }));
    } catch (e) { this.status(e); }
  }

  private async run() {
    const prompt = this.node<HTMLFormElement>("run").querySelector<HTMLInputElement>("input")!;
    if (!prompt.value.trim() || !this.selected.size || this.draft) return;
    await this.mutate("run", { selected: [...this.selected], botId: this.bot.value, prompt: prompt.value },
      () => { prompt.value = ""; });
  }

  private async clicked(e: Event) {
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "new") location.hash = "#/boards";
    else if (action === "select" || action === "pan" || action === "note") this.setMode(action);
    else if (action === "cancel-note") this.cancelNote();
    else if (action === "image") this.node<HTMLInputElement>("upload").click();
    else if (action === "library") await this.library();
    else if (action === "reset") this.fit();
    else if (action === "zoom-in" || action === "zoom-out")
      this.zoom(action === "zoom-in" ? 1.2 : 1 / 1.2, { x: this.viewport.clientWidth / 2, y: this.viewport.clientHeight / 2 });
  }

  private key(e: KeyboardEvent) {
    if (!this.board || (e.target as HTMLElement).matches("textarea,input,select,button")) return;
    const key = e.key.toLowerCase();
    if (key === "escape") { this.selected.clear(); this.selection(); }
    else if (key === "v") this.setMode("select");
    else if (key === "t") this.setMode("note");
    else if (key === "h") this.setMode("pan");
    else if (key === "enter" || key === " ") {
      const node = (e.target as HTMLElement).closest<HTMLElement>("[data-element]");
      if (!node) return;
      e.preventDefault();
      if (!e.shiftKey) this.selected.clear();
      this.selected.add(node.dataset.element!); this.selection();
    }
  }
}

customElements.define("dotg-board", BoardSurface);

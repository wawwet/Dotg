/** Board owns spatial placement; Library and Synapse own the referenced resources. */
import { randomUUID } from "node:crypto";
import { jsonValue } from "../meta/Contract.js";
import type { Asset } from "../library/Asset.js";
import type { Library } from "../library/Library.js";

export type Position = { x: number; y: number; width: number; height: number };
export type Placement = Position & { id: string; unitId: string };
export type BoardMention = { unitId: string; label: string };
export const BOARD_MAX_ITEMS = 128;
export const boardLabel = (name: string) => name.replace(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/i, "");
const limit = 100000;
const uid = /^r:[0-9a-f]{40}$/;

export class BoardError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function position(value: unknown): Position {
  const p = value as Position | undefined;
  if (!p || ![p.x, p.y, p.width, p.height].every(n => Number.isFinite(n) && Math.abs(n) <= limit) ||
      p.width < 48 || p.height < 24 || p.width > 2400 || p.height > 2400)
    throw new BoardError(400, "Invalid element bounds");
  return { x: p.x, y: p.y, width: p.width, height: p.height };
}

function placements(value: unknown): Placement[] {
  if (!Array.isArray(value) || value.length > BOARD_MAX_ITEMS) throw new BoardError(400, "Invalid board layout");
  const ids = new Set<string>();
  return value.map(raw => {
    if (!raw || typeof raw.id !== "string" || !/^[0-9a-f-]{36}$/.test(raw.id) ||
        ids.has(raw.id) || typeof raw.unitId !== "string" || !uid.test(raw.unitId))
      throw new BoardError(400, "Invalid placement");
    ids.add(raw.id);
    return { ...position(raw), id: raw.id, unitId: raw.unitId };
  });
}

export class Boards {
  constructor(private readonly library: Library) {}

  list() {
    return this.library.listAssets({ kind: "board", limit: 100 }).items.map(b => ({
      id: b.unitId, name: b.name, revision: b.revision, modifiedAt: b.modifiedAt,
    }));
  }

  shared(unitId: string): Asset | undefined {
    if (typeof unitId !== "string" || !uid.test(unitId)) return undefined;
    const asset = this.library.assetForUnit(unitId);
    return asset?.botId === "user" && asset.kind !== "board" ? asset : undefined;
  }

  private board(id: string): Asset {
    const item = this.library.getAsset(id);
    if (!item || item.kind !== "board" || item.storage !== "meta")
      throw new BoardError(404, "Board not found");
    return item;
  }

  read(id: string) {
    const board = this.board(id);
    const work = board.properties.work;
    return {
      id: board.unitId, name: board.name, revision: board.revision!,
      ...(work && typeof work === "object" && !Array.isArray(work) ? { work } : {}),
      elements: placements(board.properties.layout).map(p => {
        const a = this.shared(p.unitId);
        return { ...p, asset: a ? { id: a.id, kind: a.kind, name: boardLabel(a.name), storage: a.storage, revision: a.revision,
          mimeText: a.kind === "text" && typeof a.properties.text === "string" ? a.properties.text : undefined,
          mentions: a.kind === "text" && Array.isArray(a.properties.mentions) ? a.properties.mentions : undefined,
        } : null };
      }),
    };
  }

  create(botId: string, name: string) {
    const asset = this.library.createAsset(botId, { kind: "board", name, properties: { layout: [] } });
    return this.read(asset.unitId);
  }

  check(id: string, revision: unknown): Asset {
    const board = this.board(id);
    if (!Number.isSafeInteger(revision) || revision !== board.revision)
      throw new BoardError(409, "Board changed. Reload before editing.");
    return board;
  }

  private replace(board: Asset, layout: Placement[]) {
    if (layout.length > BOARD_MAX_ITEMS) throw new BoardError(400, "Board is full");
    this.library.updateAsset(board.id, { properties: { ...board.properties, layout: jsonValue(layout) } }, board.revision!);
    return this.read(board.id);
  }

  place(id: string, revision: unknown, unitId: string, bounds: unknown) {
    const board = this.check(id, revision);
    if (!this.shared(unitId)) throw new BoardError(404, "Shared Library element not found");
    return this.replace(board, [...placements(board.properties.layout), { ...position(bounds), id: randomUUID(), unitId }]);
  }

  createText(id: string, revision: unknown, botId: string, bounds: unknown, text: string, mentions: readonly BoardMention[]) {
    const board = this.check(id, revision);
    const at = position(bounds);
    if (placements(board.properties.layout).length >= BOARD_MAX_ITEMS) throw new BoardError(400, "Board is full");
    const unitId = this.textAsset(botId, text, mentions).unitId;
    return this.place(id, revision, unitId, at);
  }

  private textAsset(botId: string, text: string, mentions: readonly BoardMention[]) {
    if (typeof text !== "string" || !text.trim() || text.length > 12000 || text.includes("\0"))
      throw new BoardError(400, "Enter up to 12,000 characters");
    const label = text.trim().replace(/\s+/g, " ").slice(0, 64);
    return this.library.createAsset(botId, {
      kind: "text", name: label, properties: { text, mentions: jsonValue(mentions) },
    });
  }

  updateText(id: string, revision: unknown, placementId: string, assetRevision: unknown, text: string, mentions: readonly BoardMention[]) {
    const board = this.check(id, revision);
    const p = placements(board.properties.layout).find(e => e.id === placementId);
    const asset = p && this.shared(p.unitId);
    if (!asset || asset.kind !== "text" || asset.storage !== "meta" || !Object.hasOwn(asset.properties, "text"))
      throw new BoardError(404, "Text element not found");
    if (!Number.isSafeInteger(assetRevision) || assetRevision !== asset.revision)
      throw new BoardError(409, "Text changed in another view. Reload before editing.");
    if (typeof text !== "string" || !text.trim() || text.length > 12000 || text.includes("\0"))
      throw new BoardError(400, "Enter up to 12,000 characters");
    this.library.updateAsset(asset.id, {
      name: text.trim().replace(/\s+/g, " ").slice(0, 64),
      properties: { ...asset.properties, text, mentions: jsonValue(mentions) },
    }, asset.revision!);
    return this.replace(board, placements(board.properties.layout));
  }

  move(id: string, revision: unknown, changes: unknown) {
    const board = this.check(id, revision);
    const layout = placements(board.properties.layout);
    if (!Array.isArray(changes) || !changes.length || changes.length > layout.length)
      throw new BoardError(400, "Invalid movement");
    const positions = new Map<string, Position>();
    for (const update of changes) {
      const p = update && layout.find(el => el.id === update.id);
      if (!p || positions.has(p.id)) throw new BoardError(400, "Unknown or duplicate placement");
      positions.set(p.id, position({ ...p, x: update.x, y: update.y }));
    }
    return this.replace(board, layout.map(p => ({ ...p, ...positions.get(p.id) })));
  }

  appendReply(id: string, botId: string, text: string, selected: readonly Placement[],
    work: { botId: string; conversationId: string; workId: string }, outputIds: readonly string[] = []) {
    const board = this.board(id);
    const layout = placements(board.properties.layout);
    const current = selected.map(s => layout.find(p => p.id === s.id) ?? s);
    const x = Math.min(limit - 420, current.length ? Math.max(...current.map(p => p.x + p.width)) + 32 : 56);
    const y = current.length ? Math.min(...current.map(p => p.y)) : 115;
    const units = [...(text.trim() ? [this.textAsset(botId, text.slice(0, 12000), []).unitId] : []),
      ...outputIds.filter(id => !!this.shared(id))];
    if (layout.length + units.length > BOARD_MAX_ITEMS) throw new BoardError(409, "Board is full; result is in the chat");
    const added = units.map((unitId, i) => ({
      id: randomUUID(), unitId, x, y: Math.min(limit - 250, y + i * 260), width: 350, height: 220,
    }));
    this.library.updateAsset(board.id, { properties: {
      ...board.properties, layout: jsonValue([...layout, ...added]), work,
    } }, board.revision!);
    return { board: this.read(id), added };
  }
}

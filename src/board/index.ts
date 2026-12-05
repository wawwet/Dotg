/** Board is a workspace for ordered references. Library and Synapse own the resources. */
import { randomUUID } from "node:crypto";
import { jsonValue } from "../meta/Contract.js";
import type { Asset } from "../library/Asset.js";
import type { Library } from "../library/Library.js";

export type BoardPoint = { x: number; y: number };
const coordinateLimit = 1_000_000_000;

function boardPoint(value: unknown): BoardPoint {
  const p = value as Partial<BoardPoint> | null;
  if (!p || typeof p.x !== "number" || typeof p.y !== "number" ||
      !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
      Math.abs(p.x) > coordinateLimit || Math.abs(p.y) > coordinateLimit)
    throw new BoardError(400, "Invalid board position");
  return { x: p.x, y: p.y };
}

function layoutOf(board: Asset): Record<string, BoardPoint> {
  const value = board.properties.positions;
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const points: Record<string, BoardPoint> = {};
  for (const element of elementsOf(board)) {
    const point = (value as Record<string, unknown>)[element.id];
    if (point == null) continue;
    try { points[element.id] = boardPoint(point); } catch (error) {
      if (!(error instanceof BoardError)) throw error;
    }
  }
  return points;
}

export type BoardElement = { id: string; unitId: string };
export type BoardMention = { unitId: string; label: string };
export const BOARD_MAX_ITEMS = 128;
export const boardLabel = (name: string) => name.replace(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/i, "");
const uid = /^r:[0-9a-f]{40}$/;

export class BoardError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function elementsOf(board: Asset): BoardElement[] {
  // Legacy boards used 'layout' with canvas bounds. Keep membership and the
  // stored order, leaving the original metadata untouched for existing boards.
  const value = board.properties.elements ?? board.properties.layout;
  if (!Array.isArray(value) || value.length > BOARD_MAX_ITEMS) throw new BoardError(400, "Invalid board elements");
  const ids = new Set<string>();
  return value.map(raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        typeof raw.id !== "string" || !/^[0-9a-f-]{36}$/.test(raw.id) || ids.has(raw.id) ||
        typeof raw.unitId !== "string" || !uid.test(raw.unitId))
      throw new BoardError(400, "Invalid board element");
    ids.add(raw.id);
    return { id: raw.id, unitId: raw.unitId };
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
      positions: layoutOf(board),
      elements: elementsOf(board).map(p => {
        const a = this.shared(p.unitId);
        return { ...p, asset: a ? { id: a.id, kind: a.kind, name: boardLabel(a.name), storage: a.storage, revision: a.revision,
          mimeText: a.kind === "text" && typeof a.properties.text === "string" ? a.properties.text : undefined,
          mentions: a.kind === "text" && Array.isArray(a.properties.mentions) ? a.properties.mentions : undefined,
        } : null };
      }),
    };
  }

  create(botId: string, name: string) {
    const asset = this.library.createAsset(botId, { kind: "board", name, properties: { elements: [] } });
    return this.read(asset.unitId);
  }

  check(id: string, revision: unknown): Asset {
    const board = this.board(id);
    if (!Number.isSafeInteger(revision) || revision !== board.revision)
      throw new BoardError(409, "Board changed. Reload before editing.");
    return board;
  }

  private replace(board: Asset, elements: BoardElement[], positions?: Record<string, BoardPoint>) {
    if (elements.length > BOARD_MAX_ITEMS) throw new BoardError(400, "Board is full");
    this.library.updateAsset(board.id, { properties: { ...board.properties, elements: jsonValue(elements),
      ...(positions ? { positions: jsonValue(positions) } : {}),
    } }, board.revision!);
    return this.read(board.id);
  }

  add(id: string, revision: unknown, unitId: string, position?: unknown) {
    const board = this.check(id, revision);
    if (!this.shared(unitId)) throw new BoardError(404, "Shared Library element not found");
    return this.insert(board, elementsOf(board), unitId, position === undefined ? undefined : boardPoint(position));
  }

  private insert(board: Asset, elements: BoardElement[], unitId: string, position?: BoardPoint) {
    const entry = { id: randomUUID(), unitId };
    return this.replace(board, [...elements, entry], position ? { ...layoutOf(board), [entry.id]: position } : undefined);
  }

  move(id: string, revision: unknown, elementId: string, position: unknown) {
    const board = this.check(id, revision);
    const elements = elementsOf(board);
    if (!elements.some(element => element.id === elementId)) throw new BoardError(404, "Board element not found");
    return this.replace(board, elements, { ...layoutOf(board), [elementId]: boardPoint(position) });
  }

  createText(id: string, revision: unknown, botId: string, text: string, mentions: readonly BoardMention[], position?: unknown) {
    const board = this.check(id, revision);
    const elements = elementsOf(board);
    if (elements.length >= BOARD_MAX_ITEMS) throw new BoardError(400, "Board is full");
    const point = position === undefined ? undefined : boardPoint(position);
    const unitId = this.textAsset(botId, text, mentions).unitId;
    return this.insert(board, elements, unitId, point);
  }

  private textAsset(botId: string, text: string, mentions: readonly BoardMention[]) {
    if (typeof text !== "string" || !text.trim() || text.length > 12000 || text.includes("\0"))
      throw new BoardError(400, "Enter up to 12,000 characters");
    const label = text.trim().replace(/\s+/g, " ").slice(0, 64);
    return this.library.createAsset(botId, {
      kind: "text", name: label, properties: { text, mentions: jsonValue(mentions) },
    });
  }

  updateText(id: string, revision: unknown, elementId: string, assetRevision: unknown, text: string, mentions: readonly BoardMention[]) {
    const board = this.check(id, revision);
    const p = elementsOf(board).find(e => e.id === elementId);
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
    return this.replace(board, elementsOf(board));
  }

  reorder(id: string, revision: unknown, order: unknown) {
    const board = this.check(id, revision);
    const elements = elementsOf(board);
    if (!Array.isArray(order) || order.length !== elements.length || new Set(order).size !== elements.length)
      throw new BoardError(400, "Provide every board element once");
    const byId = new Map(elements.map(element => [element.id, element]));
    return this.replace(board, order.map(key => {
      const element = typeof key === "string" ? byId.get(key) : undefined;
      if (!element) throw new BoardError(400, "Unknown board element");
      return element;
    }));
  }

  appendReply(id: string, botId: string, text: string,
    work: { botId: string; conversationId: string; workId: string }, outputIds: readonly string[] = []) {
    const board = this.board(id);
    const elements = elementsOf(board);
    const files = outputIds.filter(unitId => !!this.shared(unitId));
    const reply = text.trim() ? text.slice(0, 12000) : "";
    if (elements.length + files.length + Number(!!reply) > BOARD_MAX_ITEMS)
      throw new BoardError(409, "Board is full; result is in the chat");
    const units = [...(reply ? [this.textAsset(botId, reply, []).unitId] : []), ...files];
    const added = units.map(unitId => ({ id: randomUUID(), unitId }));
    this.library.updateAsset(board.id, { properties: {
      ...board.properties, elements: jsonValue([...elements, ...added]), work,
    } }, board.revision!);
    return { board: this.read(id), added };
  }
}

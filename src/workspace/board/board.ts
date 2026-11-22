/**
 * Persistent infinite board for a Dotg work session.
 *
 * - Meta owns Board/Placement Units, Facets and Links in its existing Store.
 * - Synapse verifies the true owner of every Library asset before placement
 *   and on each read; a Graph link is never treated as an access grant.
 * - A placement is spatial state, never a copy of image/video/2D/3D content.
 * - Pointer/selection and viewport state are intentionally NOT persisted here.
 */
import { createHash, randomUUID } from "node:crypto";
import type { Store } from "../../meta/Store.js";
import { createFacet } from "../../meta/Facet.js";
import { createLink } from "../../meta/Link.js";
import { createResourceUnit, resourceOf } from "../../meta/Resource.js";
import { changeFacet, createUnit, type Unit } from "../../meta/Unit.js";
import type { Synapse } from "../../synapse/Synapse.js";
import { resourceNodeId, synapseActor } from "../../synapse/Integration.js";
import type { Session } from "../../session/session.js";
import type { Library } from "../../library/Library.js";
import type { Rect } from "./viewport.js";
import type { FormationOwner, FormationIntent } from "../../formation/contracts.js";
import type { AccessContext } from "../../meta/Policy.js";

const BOARD_FACET = "workspace-board";
const PLACEMENT_FACET = "board-placement";
const MAX_PAGE = 200;

export interface BoardScope {
  readonly id: string;
  readonly botId: string;
  readonly conversationId: string;
  readonly sessionId: string;
}

export interface PlacementRect extends Rect {
  readonly zIndex: number;
}
export interface PlacementPatch {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly zIndex?: number;
}
export interface BoardPlacement extends PlacementRect {
  /** Distinct placement ID; the same source Unit can have many placements. */
  readonly id: string;
  readonly boardId: string;
  /** Original Meta resource Unit, including assets from Library. */
  readonly resourceUnitId: string;
  readonly revision: number;
}

function rect(input: PlacementPatch & { x: number; y: number; width: number; height: number }): PlacementRect {
  const { x, y, width, height } = input;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
      !Number.isSafeInteger(input.zIndex ?? 0)) throw new Error("Board: invalid placement geometry");
  return Object.freeze({ x, y, width, height, zIndex: input.zIndex ?? 0 });
}

function dataOf(unit: Unit | undefined, facet: string): Record<string, unknown> | undefined {
  const value = unit?.facets[facet];
  return value?.version === 1 && value.data && typeof value.data === "object" &&
    !Array.isArray(value.data) ? value.data as Record<string, unknown> : undefined;
}

function relationId(from: string, to: string, relation: string): string {
  return "l:" + createHash("sha256").update(from).update("\0").update(relation)
    .update("\0").update(to).digest("hex").slice(0, 40);
}

/** Owner adapter and spatial operations; no independent persistence engine. */
export class Board {
  constructor(
    private readonly store: Store,
    private readonly synapse: Synapse,
    private readonly session: Session,
    private readonly library: Library,
  ) {
    if (synapse.meta.store !== store || session.store !== store || session.synapse !== synapse)
      throw new Error("Board: expected the canonical Meta Store and Synapse");
    synapse.registerProvider({
      owner: "workspace",
      exists: entityId => !!this.ownedBoard(entityId),
      canRead: (actorId, entityId) => this.owns(actorId, entityId),
      canWrite: (actorId, entityId) => this.owns(actorId, entityId),
    });
  }

  private owns(actorId: string, entityId: string): boolean {
    const cut = entityId.indexOf(":");
    return cut > 0 && actorId === "bot:" + entityId.slice(0, cut) &&
      !!this.ownedBoard(entityId);
  }

  private ownedBoard(entityId: string): Unit | undefined {
    const cut = entityId.indexOf(":");
    if (cut <= 0) return;
    const botId = entityId.slice(0, cut);
    const sessionId = entityId.slice(cut + 1);
    if (!/^s:[0-9a-f]{40}$/.test(sessionId) || !this.store.getBot(botId)) return;
    const id = resourceNodeId("workspace", entityId);
    const actor = synapseActor(botId);
    const unit = this.store.graph.unit(id, actor);
    const ref = unit && resourceOf(unit);
    const data = dataOf(unit, BOARD_FACET);
    const conv = data && this.store.getConversation(String(data.conversationId));
    return unit && ref?.owner === "workspace" && ref.entityId === entityId &&
      ref.kind === "board" && unit.scope === "bot:" + botId &&
      data?.sessionId === sessionId && conv?.botId === botId ? unit : undefined;
  }

  private scope(botId: string, conversationId: string): BoardScope {
    const current = this.session.current(botId, conversationId);
    return Object.freeze({
      id: resourceNodeId("workspace", botId + ":" + current.id),
      botId, conversationId, sessionId: current.id,
    });
  }

  /** A read never creates a new board or an implicit session. */
  current(botId: string, conversationId: string): BoardScope | undefined {
    const board = this.scope(botId, conversationId);
    return this.ownedBoard(botId + ":" + board.sessionId) ? board : undefined;
  }

  /** Exactly one idempotent board per active work scope, attached to its Session. */
  ensure(botId: string, conversationId: string): BoardScope {
    const board = this.scope(botId, conversationId);
    const actor = synapseActor(botId);
    this.session.ensure(botId, conversationId);
    if (!this.ownedBoard(botId + ":" + board.sessionId)) {
      this.store.transaction(() => {
        const found = this.store.graph.unit(board.id, actor);
        if (found) throw new Error("Board: resource ID collision");
        const resource = createResourceUnit(board.id, actor.scopes[0], {
          owner: "workspace", entityId: botId + ":" + board.sessionId, kind: "board",
        });
        this.store.graph.createUnit(createUnit(board.id, actor.scopes[0], {
          ...resource.facets,
          [BOARD_FACET]: createFacet(1, { conversationId, sessionId: board.sessionId }),
        }), actor);
      });
    }
    // Use the existing Session resource relation, never a parallel attachment table.
    this.session.attach(botId, conversationId, { unitId: board.id, label: "board" });
    return board;
  }

  private contains(board: BoardScope, placementId: string): boolean {
    return !!this.store.db.prepare(
      "SELECT 1 FROM meta_links WHERE from_id = ? AND to_id = ? AND relation = 'contains'",
    ).get(board.id, placementId);
  }

  private placement(board: BoardScope, placementId: string): BoardPlacement | undefined {
    if (!this.contains(board, placementId)) return;
    const actor = synapseActor(board.botId);
    const unit = this.store.graph.unit(placementId, actor);
    const shape = dataOf(unit, PLACEMENT_FACET);
    if (!unit || !shape || unit.scope !== "bot:" + board.botId) return;
    let geometry: PlacementRect;
    try { geometry = rect(shape as unknown as PlacementRect); }
    catch { return; }
    const links = this.store.db.prepare(
      "SELECT to_id FROM meta_links WHERE from_id = ? AND relation = 'references' LIMIT 2",
    ).all(placementId) as Array<{ to_id: string }>;
    if (links.length !== 1) return;
    // A revoked/deleted asset is hidden even when its durable Meta Link remains.
    try { this.synapse.resolve({ unitId: links[0].to_id, label: "asset" }, actor); }
    catch { return; }
    return Object.freeze({
      ...geometry, id: placementId, boardId: board.id,
      resourceUnitId: links[0].to_id, revision: unit.revision,
    });
  }

  /** Read one verified placement without paging or creating an implicit board. */
  get(botId: string, conversationId: string, placementId: string): BoardPlacement | undefined {
    const scope = this.current(botId, conversationId);
    return scope ? this.placement(scope, placementId) : undefined;
  }

  /** Place an existing Library asset; files and interactive frames use one path. */
  add(botId: string, conversationId: string, assetId: string, geometry: PlacementRect): BoardPlacement {
    const bounds = rect(geometry);
    const asset = this.library.getAsset(assetId, botId);
    if (!asset) throw new Error("Board: unavailable asset");
    const actor = synapseActor(botId);
    this.synapse.resolve({ unitId: asset.unitId, label: "asset" }, actor);

    const board = this.ensure(botId, conversationId);
    const placementId = "p:" + randomUUID();
    this.store.transaction(() => {
      this.store.graph.createUnit(createUnit(placementId, actor.scopes[0], {
        [PLACEMENT_FACET]: createFacet(1, bounds),
      }), actor);
      this.store.graph.createLink(createLink(
        relationId(board.id, placementId, "contains"), board.id, placementId, "contains",
      ), actor);
      this.store.graph.createLink(createLink(
        relationId(placementId, asset.unitId, "references"),
        placementId, asset.unitId, "references",
      ), actor);
    });
    return this.placement(board, placementId)!;
  }

  /** All group drags commit as ONE canonical Meta transaction, or none do. */
  updateMany(
    botId: string, conversationId: string,
    edits: readonly { id: string; patch: PlacementPatch; expectedRevision: number }[],
  ): readonly BoardPlacement[] {
    if (edits.length < 1 || edits.length > 200 ||
        new Set(edits.map(edit => edit.id)).size !== edits.length)
      throw new Error("Board: invalid group update");
    const board = this.current(botId, conversationId);
    if (!board) throw new Error("Board: unavailable board");
    const actor = synapseActor(botId);
    this.store.transaction(() => {
      const planned = edits.map(edit => {
        if (!this.contains(board, edit.id)) throw new Error("Board: unavailable placement");
        if (!this.placement(board, edit.id)) throw new Error("Board: unavailable asset");
        const unit = this.store.graph.unit(edit.id, actor);
        const original = dataOf(unit, PLACEMENT_FACET);
        if (!unit || !original) throw new Error("Board: unavailable placement");
        if (!Number.isSafeInteger(edit.expectedRevision) ||
            edit.expectedRevision !== unit.revision)
          throw new Error("Board: stale placement revision");
        const next = rect({ ...(original as unknown as PlacementRect), ...edit.patch });
        return { unit, next, revision: edit.expectedRevision };
      });
      for (const { unit, next, revision } of planned)
        this.store.graph.updateUnit(
          changeFacet(unit, PLACEMENT_FACET, createFacet(1, next)), revision, actor);
    });
    return Object.freeze(edits.map(edit => this.placement(board, edit.id)!));
  }

  /** One-element edits use the same atomic path as multi-selection edits. */
  update(
    botId: string, conversationId: string, placementId: string,
    patch: PlacementPatch, expectedRevision: number,
  ): BoardPlacement {
    return this.updateMany(botId, conversationId,
      [{ id: placementId, patch, expectedRevision }])[0];
  }

  /** Remove a selection atomically; no referenced Library Unit is deleted. */
  removeMany(
    botId: string, conversationId: string,
    removals: readonly { id: string; expectedRevision: number }[],
  ): void {
    if (removals.length < 1 || removals.length > 200 ||
        new Set(removals.map(item => item.id)).size !== removals.length)
      throw new Error("Board: invalid group removal");
    const board = this.current(botId, conversationId);
    if (!board) throw new Error("Board: unavailable board");
    const actor = synapseActor(botId);
    this.store.transaction(() => {
      const planned = removals.map(item => {
        if (!this.contains(board, item.id)) throw new Error("Board: unavailable placement");
        const unit = this.store.graph.unit(item.id, actor);
        if (!unit || !dataOf(unit, PLACEMENT_FACET)) throw new Error("Board: unavailable placement");
        if (!Number.isSafeInteger(item.expectedRevision) ||
            unit.revision !== item.expectedRevision)
          throw new Error("Board: stale placement revision");
        return item;
      });
      for (const item of planned) {
        const links = this.store.db.prepare(
          "SELECT id FROM meta_links WHERE from_id = ? OR to_id = ?",
        ).all(item.id, item.id) as Array<{ id: string }>;
        for (const link of links) this.store.graph.deleteLink(link.id, actor);
        this.store.graph.deleteUnit(item.id, item.expectedRevision, actor);
      }
    });
  }

  remove(botId: string, conversationId: string, placementId: string, expectedRevision: number): void {
    this.removeMany(botId, conversationId, [{ id: placementId, expectedRevision }]);
  }

  /** Indexed page over Meta Links; no full board snapshot and no in-memory graph. */
  list(botId: string, conversationId: string, limit = 100, offset = 0): readonly BoardPlacement[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE ||
        !Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000)
      throw new Error("Board: invalid pagination");
    const board = this.current(botId, conversationId);
    if (!board) return Object.freeze([]);
    const rows = this.store.db.prepare(
      `SELECT l.to_id FROM meta_links l
       JOIN meta_units u ON u.id = l.to_id
       WHERE l.from_id = ? AND l.relation = 'contains'
       ORDER BY CAST(json_extract(u.facets, '$."board-placement".data.zIndex') AS INTEGER) ASC,
         l.to_id ASC LIMIT ? OFFSET ?`,
    ).all(board.id, limit, offset) as Array<{ to_id: string }>;
    return Object.freeze(rows.map(row => this.placement(board, row.to_id))
      .filter((item): item is BoardPlacement => !!item));
  }
}


/** Board remains owner of spatial edits; Formation only coordinates them. */
export function boardFormationOwner(board: Board): FormationOwner {
  function request(intent: FormationIntent, actor: AccessContext) {
    if (intent.kind !== "placement.update" || !actor.actorId.startsWith("bot:") ||
        !actor.scopes.includes(actor.actorId))
      throw new Error("Board: unauthorized Formation operation");
    const botId = actor.actorId.slice(4), input = intent.input;
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        !("conversationId" in input) || !("placementId" in input) ||
        !("patch" in input) ||
        Object.keys(input).some(key =>
          !["conversationId", "placementId", "patch"].includes(key)))
      throw new Error("Board: invalid Formation input");
    if (typeof input.conversationId !== "string" ||
        typeof input.placementId !== "string" ||
        !input.patch || typeof input.patch !== "object" || Array.isArray(input.patch))
      throw new Error("Board: invalid Formation placement");
    const conversationId = input.conversationId, placementId = input.placementId;
    const scope = board.current(botId, conversationId);
    if (!scope || scope.id !== intent.targetUnitId)
      throw new Error("Board: Formation target differs from owning board");
    const placement = board.get(botId, conversationId, placementId);
    if (!placement) throw new Error("Board: unavailable Formation placement");
    const patch = input.patch as unknown as PlacementPatch;
    if (!Object.keys(patch).length ||
        Object.keys(patch).some(key =>
          !["x", "y", "width", "height", "zIndex"].includes(key)))
      throw new Error("Board: invalid Formation geometry");
    // Same geometry validation as the canonical Board update path, without writes.
    rect({ ...placement, ...patch });
    return { botId, conversationId, placementId, patch, placement };
  }
  return Object.freeze({
    owner: "workspace",
    preview(intent, actor) {
      const { placement } = request(intent, actor);
      return { revision: placement.revision };
    },
    commit(intent, actor) {
      const { botId, conversationId, placementId, patch } = request(intent, actor);
      const placement = board.update(botId, conversationId,
        placementId, patch, intent.expectedRevision);
      return {
        revision: placement.revision,
        output: { placementId: placement.id, x: placement.x, y: placement.y,
          width: placement.width, height: placement.height, zIndex: placement.zIndex },
      };
    },
  });
}

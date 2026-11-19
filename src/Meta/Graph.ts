import type { DatabaseSync } from "node:sqlite";
import { assertToken } from "./Contract.js";
import { validateUnit, type Unit } from "./Unit.js";
import { validateLink, type Link } from "./Link.js";
import { assertAccess, type AccessContext, type MetaPolicy } from "./Policy.js";

type Row = Record<string, unknown>;
export type GraphDirection = "outgoing" | "incoming" | "both";
export interface GraphQuery {
  direction?: GraphDirection;
  relation?: string;
  maxDepth?: number;
  maxResults?: number;
}
export interface GraphMatch {
  unit: Unit;
  depth: number;
  via?: Link;
}
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS meta_units (id TEXT PRIMARY KEY, scope TEXT NOT NULL, revision INTEGER NOT NULL, facets TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS meta_units_scope ON meta_units(scope, id)",
  "CREATE TABLE IF NOT EXISTS meta_links (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, relation TEXT NOT NULL, order_key TEXT NOT NULL DEFAULT '', source_handle TEXT NOT NULL DEFAULT '', target_handle TEXT NOT NULL DEFAULT '', UNIQUE(from_id, to_id, relation, source_handle, target_handle))",
  "CREATE INDEX IF NOT EXISTS meta_links_from ON meta_links(from_id, relation, to_id)",
  "CREATE INDEX IF NOT EXISTS meta_links_to ON meta_links(to_id, relation, from_id)",
].join(";") + ";";

function unitOf(r: Row): Unit {
  return validateUnit({ id: String(r.id), scope: String(r.scope), revision: Number(r.revision), facets: JSON.parse(String(r.facets)) });
}
function linkOf(r: Row): Link {
  const sourceHandle = String(r.source_handle || "");
  const targetHandle = String(r.target_handle || "");
  return validateLink({
    id: String(r.id), from: String(r.from_id), to: String(r.to_id),
    relation: String(r.relation),
    ...(r.order_key ? { order: String(r.order_key) } : {}),
    ...(sourceHandle ? { sourceHandle, targetHandle } : {}),
  });
}
/** SQLite is the canonical graph authority; no extra graph copy or full-snapshot scans. */
export class Graph {
  constructor(readonly db: DatabaseSync, private readonly policy?: MetaPolicy) {
    db.exec(SCHEMA);
  }

  private permitted(unit: Unit, context: AccessContext, action: "read" | "write"): boolean {
    try { assertAccess(context, action, unit.scope, this.policy); return true; }
    catch { return false; }
  }

  unit(id: string, context: AccessContext): Unit | undefined {
    assertToken(id, "Unit ID");
    const row = this.db.prepare("SELECT * FROM meta_units WHERE id = ?").get(id) as Row | undefined;
    if (!row) return undefined;
    const unit = unitOf(row);
    return this.permitted(unit, context, "read") ? unit : undefined;
  }

  private writable(id: string, context: AccessContext): Unit {
    const row = this.db.prepare("SELECT * FROM meta_units WHERE id = ?").get(id) as Row | undefined;
    if (!row) throw new Error("Meta: unknown or inaccessible Unit");
    const unit = unitOf(row);
    if (!this.permitted(unit, context, "write")) throw new Error("Meta: unknown or inaccessible Unit");
    return unit;
  }

  createUnit(input: Unit, context: AccessContext): Unit {
    const unit = validateUnit(input);
    assertAccess(context, "write", unit.scope, this.policy);
    if (unit.revision !== 0) throw new Error("Meta: new Unit must start at revision zero");
    this.db.prepare("INSERT INTO meta_units(id, scope, revision, facets) VALUES(?, ?, ?, ?)").run(
      unit.id, unit.scope, unit.revision, JSON.stringify(unit.facets));
    return unit;
  }

  updateUnit(input: Unit, expectedRevision: number, context: AccessContext): Unit {
    const unit = validateUnit(input);
    const old = this.writable(unit.id, context);
    if (old.scope !== unit.scope || old.revision !== expectedRevision ||
        unit.revision !== expectedRevision + 1) throw new Error("Meta: stale Unit revision or scope change");
    const result = this.db.prepare("UPDATE meta_units SET revision = ?, facets = ? WHERE id = ? AND revision = ?").run(
      unit.revision, JSON.stringify(unit.facets), unit.id, expectedRevision);
    if (!result.changes) throw new Error("Meta: concurrent Unit change");
    return unit;
  }

  deleteUnit(id: string, expectedRevision: number, context: AccessContext): void {
    const unit = this.writable(id, context);
    if (unit.revision !== expectedRevision) throw new Error("Meta: stale Unit revision");
    const attached = this.db.prepare("SELECT id FROM meta_links WHERE from_id = ? OR to_id = ? LIMIT 1").get(id, id);
    if (attached) throw new Error("Meta: remove attached Links before Unit deletion");
    const r = this.db.prepare("DELETE FROM meta_units WHERE id = ? AND revision = ?").run(id, expectedRevision);
    if (!r.changes) throw new Error("Meta: concurrent Unit change");
  }

  link(id: string, context: AccessContext): Link | undefined {
    assertToken(id, "Link ID");
    const row = this.db.prepare("SELECT * FROM meta_links WHERE id = ?").get(id) as Row | undefined;
    if (!row) return undefined;
    const link = linkOf(row);
    if (!this.unit(link.from, context) || !this.unit(link.to, context)) return undefined;
    return link;
  }

  private containsPath(start: string, target: string): boolean {
    const result = this.db.prepare(
      "WITH RECURSIVE reach(id) AS (SELECT ? UNION SELECT to_id FROM meta_links JOIN reach ON from_id = reach.id WHERE relation = 'contains') SELECT 1 AS found FROM reach WHERE id = ? LIMIT 1",
    ).get(start, target) as Row | undefined;
    return !!result;
  }

  createLink(input: Link, context: AccessContext): Link {
    const link = validateLink(input);
    const from = this.writable(link.from, context);
    const to = this.writable(link.to, context);
    if (link.relation === "contains") {
      if (from.scope !== to.scope || this.containsPath(link.to, link.from)) throw new Error("Meta: containment cycle or cross-scope parent");
      if (this.db.prepare("SELECT id FROM meta_links WHERE to_id = ? AND relation = 'contains' LIMIT 1").get(link.to)) throw new Error("Meta: multiple containment parents");
    }
    // Type-specific port handles must agree with the versioned Facet at both ends.
    if (link.sourceHandle) {
      const ports = (unit: Unit) => {
        const value = unit.facets["graph-ports"]?.data as unknown;
        return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
      };
      const out = ports(from).outputs as Record<string, { type?: string }> | undefined;
      const ins = ports(to).inputs as Record<string, { type?: string; multiple?: boolean }> | undefined;
      const source = out?.[link.sourceHandle], target = ins?.[link.targetHandle!];
      if (!source?.type || source.type !== target?.type) throw new Error("Meta: incompatible graph ports");
      if (!target.multiple && this.db.prepare("SELECT id FROM meta_links WHERE to_id = ? AND target_handle = ? LIMIT 1").get(link.to, link.targetHandle!)) throw new Error("Meta: input port already connected");
    }
    this.db.prepare("INSERT INTO meta_links(id, from_id, to_id, relation, order_key, source_handle, target_handle) VALUES(?, ?, ?, ?, ?, ?, ?)").run(
      link.id, link.from, link.to, link.relation, link.order ?? "", link.sourceHandle ?? "", link.targetHandle ?? "");
    return link;
  }

  deleteLink(id: string, context: AccessContext): void {
    const link = this.link(id, context);
    if (!link || !this.permitted(this.writable(link.from, context), context, "write") ||
        !this.permitted(this.writable(link.to, context), context, "write")) throw new Error("Meta: unknown or inaccessible Link");
    this.db.prepare("DELETE FROM meta_links WHERE id = ?").run(id);
  }

  /** Index-backed, bounded traversal; rejected vertices cannot become hidden bridges. */
  traverse(rootId: string, context: AccessContext, query: GraphQuery = {}, visible: (unit: Unit) => boolean = () => true): readonly GraphMatch[] {
    const maxDepth = query.maxDepth ?? 2, maxResults = query.maxResults ?? 128, dir = query.direction ?? "both";
    if (!Number.isSafeInteger(maxDepth) || maxDepth < 0 || maxDepth > 8 ||
        !Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > 1024 ||
        !["outgoing", "incoming", "both"].includes(dir)) throw new Error("Meta: invalid traversal limits");
    if (query.relation !== undefined) assertToken(query.relation, "relation");
    const root = this.unit(rootId, context);
    if (!root || !visible(root)) throw new Error("Meta: inaccessible graph root");
    const found: GraphMatch[] = [{ unit: root, depth: 0 }];
    const seen = new Set([root.id]);
    for (let offset = 0; offset < found.length; offset++) {
      const cur = found[offset];
      if (cur.depth >= maxDepth) continue;
      const rows: Row[] = [];
      const relation = query.relation;
      if (dir !== "incoming") rows.push(...this.db.prepare(
        "SELECT * FROM meta_links WHERE from_id = ?" + (relation ? " AND relation = ?" : "") + " ORDER BY id LIMIT 4096",
      ).all(...(relation ? [cur.unit.id, relation] : [cur.unit.id])) as Row[]);
      if (dir !== "outgoing") rows.push(...this.db.prepare(
        "SELECT * FROM meta_links WHERE to_id = ?" + (relation ? " AND relation = ?" : "") + " ORDER BY id LIMIT 4096",
      ).all(...(relation ? [cur.unit.id, relation] : [cur.unit.id])) as Row[]);
      rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      for (const row of rows) {
        const edge = linkOf(row);
        const nextId = edge.from === cur.unit.id ? edge.to : edge.from;
        if (seen.has(nextId)) continue;
        const next = this.unit(nextId, context);
        if (!next || !visible(next)) continue;
        seen.add(next.id);
        found.push({ unit: next, depth: cur.depth + 1, via: edge });
        if (found.length >= maxResults) return Object.freeze(found);
      }
    }
    return Object.freeze(found);
  }
}

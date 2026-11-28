import type { DatabaseSync } from "node:sqlite";
import { assertToken } from "./Contract.js";
import { validateUnit, type Unit } from "./Unit.js";
import { validateLink, type Link } from "./Link.js";
import { resourceOf, RESOURCE_FACET } from "./Resource.js";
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
  "CREATE UNIQUE INDEX IF NOT EXISTS meta_resource_identity ON meta_units(json_extract(facets, '$.\"dotg-resource\".data.owner'), json_extract(facets, '$.\"dotg-resource\".data.entityId')) WHERE json_extract(facets, '$.\"dotg-resource\".data.owner') IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS meta_links (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, relation TEXT NOT NULL, order_key TEXT NOT NULL DEFAULT '', source_handle TEXT NOT NULL DEFAULT '', target_handle TEXT NOT NULL DEFAULT '', UNIQUE(from_id, to_id, relation, source_handle, target_handle))",
  "CREATE INDEX IF NOT EXISTS meta_links_from ON meta_links(from_id, relation, to_id)",
  "CREATE INDEX IF NOT EXISTS meta_links_to ON meta_links(to_id, relation, from_id)",
  "CREATE TABLE IF NOT EXISTS meta_aliases (scope TEXT NOT NULL, alias TEXT NOT NULL COLLATE NOCASE, unit_id TEXT NOT NULL, PRIMARY KEY (scope, alias, unit_id))",
  "CREATE INDEX IF NOT EXISTS meta_alias_unit ON meta_aliases(unit_id)",
  "CREATE TABLE IF NOT EXISTS meta_mentions (message_id INTEGER NOT NULL, unit_id TEXT NOT NULL, PRIMARY KEY(message_id, unit_id))",
  "CREATE INDEX IF NOT EXISTS meta_mentions_unit ON meta_mentions(unit_id, message_id)",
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
    if (unit.facets[RESOURCE_FACET] && !resourceOf(unit)) throw new Error("Meta: invalid resource identity");
    assertAccess(context, "write", unit.scope, this.policy);
    if (unit.revision !== 0) throw new Error("Meta: new Unit must start at revision zero");
    this.db.prepare("INSERT INTO meta_units(id, scope, revision, facets) VALUES(?, ?, ?, ?)").run(
      unit.id, unit.scope, unit.revision, JSON.stringify(unit.facets));
    return unit;
  }

  updateUnit(input: Unit, expectedRevision: number, context: AccessContext): Unit {
    const unit = validateUnit(input);
    const old = this.writable(unit.id, context);
    if (JSON.stringify(resourceOf(old)) !== JSON.stringify(resourceOf(unit))) throw new Error("Meta: resource identity cannot change");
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
    this.db.prepare("DELETE FROM meta_aliases WHERE unit_id = ?").run(id);
    this.db.prepare("DELETE FROM meta_mentions WHERE unit_id = ?").run(id);
  }

  link(id: string, context: AccessContext): Link | undefined {
    assertToken(id, "Link ID");
    const row = this.db.prepare("SELECT * FROM meta_links WHERE id = ?").get(id) as Row | undefined;
    if (!row) return undefined;
    const link = linkOf(row);
    if (!this.unit(link.from, context) || !this.unit(link.to, context)) return undefined;
    return link;
  }

  /**
   * Return every link between a bounded set of authorized Units.
   * Traverse() intentionally returns one discovery link per Unit; a Board
   * projection needs the complete induced subgraph without exposing outsiders.
   */
  linksAmong(ids: readonly string[], context: AccessContext, maxResults = 1024): readonly Link[] {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 256 ||
        new Set(ids).size !== ids.length || !Number.isSafeInteger(maxResults) ||
        maxResults < 1 || maxResults > 2048)
      throw new Error("Meta: invalid graph selection");
    for (const id of ids) {
      assertToken(id, "Unit ID");
      if (!this.unit(id, context)) throw new Error("Meta: unavailable graph selection");
    }
    const slots = ids.map(() => "?").join(",");
    const rows = this.db.prepare(
      `SELECT * FROM meta_links WHERE from_id IN (${slots}) AND to_id IN (${slots}) ORDER BY id LIMIT ?`,
    ).all(...ids, ...ids, maxResults + 1) as Row[];
    if (rows.length > maxResults) throw new Error("Meta: graph selection limit exceeded");
    return Object.freeze(rows.map(linkOf));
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
    const to = this.unit(link.to, context);
    if (!to) throw new Error("Meta: inaccessible Link target");
    if (link.relation === "contains") this.writable(link.to, context);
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
    if (!link) throw new Error("Meta: unknown or inaccessible Link");
    this.writable(link.from, context);
    if (link.relation === "contains") this.writable(link.to, context);
    this.db.prepare("DELETE FROM meta_links WHERE id = ?").run(id);
  }


  /** Durable, indexed message-to-resource references, written with the message transaction. */
  attachMessageRefs(messageId: number, ids: readonly string[]): void {
    if (!Number.isSafeInteger(messageId) || messageId <= 0 || ids.length > 16) throw new Error("Meta: invalid message reference list");
    if (!this.db.prepare("SELECT 1 FROM messages WHERE id = ?").get(messageId)) throw new Error("Meta: missing message");
    const insert = this.db.prepare("INSERT OR IGNORE INTO meta_mentions(message_id, unit_id) VALUES(?, ?)");
    for (const id of ids) {
      assertToken(id, "reference unit ID");
      if (!this.db.prepare("SELECT 1 FROM meta_units WHERE id = ?").get(id)) throw new Error("Meta: missing reference Unit");
      insert.run(messageId, id);
    }
  }

  messageRefs(messageId: number): readonly string[] {
    const rows = this.db.prepare("SELECT unit_id FROM meta_mentions WHERE message_id = ? ORDER BY unit_id").all(messageId) as Array<{ unit_id: string }>;
    return Object.freeze(rows.map(x => x.unit_id));
  }

  /** Scoped display labels may be ambiguous; Synapse must not guess. */
  bindAlias(scope: string, alias: string, id: string, context: AccessContext): void {
    assertToken(scope, "alias scope");
    assertToken(alias, "alias");
    if (!context.scopes.includes(scope) || !this.unit(id, context)) throw new Error("Meta: alias not authorized");
    this.db.prepare("INSERT OR IGNORE INTO meta_aliases(scope, alias, unit_id) VALUES(?, ?, ?)").run(scope, alias.toLowerCase(), id);
  }

  /** Read an existing local alias without modifying the resource or its name. */
  aliasForUnit(scope: string, id: string, context: AccessContext): string | undefined {
    assertToken(scope, "alias scope");
    assertToken(id, "alias Unit ID");
    if (!context.scopes.includes(scope) || !this.unit(id, context)) return undefined;
    const row = this.db.prepare(
      "SELECT alias FROM meta_aliases WHERE scope = ? AND unit_id = ? ORDER BY alias LIMIT 1"
    ).get(scope, id) as { alias: string } | undefined;
    return row?.alias;
  }

  /** Called within the Session attachment transaction. Existing names never shift. */
  numberedAlias(scope: string, prefix: string, id: string, context: AccessContext): string {
    if (!/^[a-z][a-z-]{0,24}$/.test(prefix)) throw new Error("Meta: invalid alias prefix");
    const prior = this.aliasForUnit(scope, id, context);
    if (prior) return prior;
    if (!context.scopes.includes(scope) || !this.unit(id, context))
      throw new Error("Meta: alias not authorized");
    const row = this.db.prepare(
      "SELECT MAX(CAST(substr(alias, ?) AS INTEGER)) AS n FROM meta_aliases " +
      "WHERE scope = ? AND alias GLOB ?"
    ).get(prefix.length + 2, scope, prefix + "-[0-9]*") as { n: number | null };
    const next = (row.n ?? 0) + 1;
    if (!Number.isSafeInteger(next)) throw new Error("Meta: alias limit reached");
    const alias = prefix + "-" + next;
    this.bindAlias(scope, alias, id, context);
    return alias;
  }

  aliasCandidates(scope: string, alias: string, context: AccessContext): readonly Unit[] {
    assertToken(scope, "alias scope");
    assertToken(alias, "alias");
    if (!context.scopes.includes(scope)) return [];
    const rows = this.db.prepare("SELECT unit_id FROM meta_aliases WHERE scope = ? AND alias = ? ORDER BY unit_id LIMIT 128").all(scope, alias.toLowerCase()) as Row[];
    return Object.freeze(rows.map(row => this.unit(String(row.unit_id), context)).filter((u): u is Unit => !!u));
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

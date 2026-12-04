/**
 * Dotg's trusted owner adapters. Existing services remain the source of truth.
 * The shared Meta Graph only indexes their stable IDs and verified relationships.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Store } from "../meta/Store.js";
import type { AccessContext } from "../meta/Policy.js";
import { resourceOf, RESOURCE_FACET, type ResourceRef } from "../meta/Resource.js";
import { createUnit, changeFacet } from "../meta/Unit.js";
import { createFacet, type Facet } from "../meta/Facet.js";
import { portFacet } from "./ports.js";
import { RELATIONS } from "./Relations.js";
import type { UserSkills } from "../skills/service.js";
import type { InboundEvent } from "../core/types.js";
import { Synapse } from "./Synapse.js";
import type { SelectedReference } from "./References.js";
import type { Session } from "../session/session.js";

const SCOPE = (id: string) => "bot:" + id;
const token = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const fileName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const MEDIA_DIRS = ["media", "inbox"] as const;

/** Restricted host-owned production subtree. No arbitrary workspace traversal. */
export function codrawWorkspaceFile(relative: string): boolean {
  if (typeof relative !== "string" || relative.length > 640 || relative.includes("\\") ||
      relative.includes("\0")) return false;
  const parts = relative.split("/");
  if (parts.length < 4 || parts.length > 10 || parts[0] !== "codraw" ||
      !/^[0-9a-f]{40}$/.test(parts[1]) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(parts[2])) return false;
  return parts.slice(3).every(p => p.length > 0 && p.length <= 170 &&
    p !== "." && p !== ".." && !/[\\:*?"<>|\x00-\x1f]/.test(p));
}
const MAX_REFS = 16;
// Numbered card references are reserved for the active Session, never global aliases.
const LOCAL_REFERENCE = /^(?:img|video|audio|text|number|frame|object|style|moodboard|asset)-[1-9][0-9]*$/i;
export const isLocalReference = (name: string): boolean => LOCAL_REFERENCE.test(name);

export function synapseActor(botId: string): AccessContext {
  if (!token.test(botId)) throw new Error("Synapse: invalid bot ID");
  // Only the trusted host constructs this principal after channel admission.
  // Every bot also carries the user scope: the shared Library is user-owned,
  // and a bot must see its Units through the graph (links, attach, traverse).
  // Provider-level authorization is unchanged: each owner still decides what
  // an actor may read or write, and the Library owner is what makes the
  // Library general, not this scope.
  return { actorId: SCOPE(botId), scopes: [SCOPE(botId), USER_SCOPE] };
}

/** The user scope, for user-level search over resources no bot owns. */
export const USER_SCOPE = "user";

/** The user actor. Only the trusted host constructs this principal, like synapseActor for bots. */
export function userActor(): AccessContext {
  return { actorId: USER_SCOPE, scopes: [USER_SCOPE] };
}

/** Bot profile lives on the bot Unit itself; the bots table stays canonical. */
export const BOT_PROFILE_FACET = "bot-profile";

export function resourceNodeId(owner: string, entityId: string): string {
  return "r:" + createHash("sha256").update(owner).update("\0").update(entityId).digest("hex").slice(0, 40);
}

export interface ReferenceOption extends SelectedReference {
  readonly kind: string;
  readonly owner: string;
  readonly location?: string;
  readonly display?: string;
}

export interface VerifiedInput {
  readonly references: readonly { unitId: string; label: string; owner: string; kind: string; entityId: string; location?: string }[];
  readonly note: string;
  readonly unitIds: readonly string[];
}

/**
 * Construct one trusted integration over the existing Store, skill service,
 * and workspace paths. Never synthesize an unowned project/asset service.
 */
export class DotgSynapse {
  constructor(
    readonly synapse: Synapse,
    private readonly store: Store,
    private readonly userSkills: UserSkills,
    private readonly workspace: (botId: string) => string,
    private readonly session?: Session,
  ) {
    synapse.registerProvider({
      owner: "agents",
      exists: id => !!store.getBot(id),
      // Bots are user-owned: the user reads every bot Unit (board, picker,
      // workflow) and edits it through Formation; the bot writes its own.
      canRead: (actor, id) => actor === SCOPE(id) || actor === USER_SCOPE,
      canWrite: (actor, id) => actor === SCOPE(id) || actor === USER_SCOPE,
    });
    synapse.registerProvider({
      owner: "skills",
      exists: id => !!this.skill(id),
      canRead: (actor, id) => {
        const s = this.skill(id);
        if (!s) return false;
        // The user owns every skill and searches them all; a bot sees only
        // its own skills, plus the "mine" skills enabled for it.
        if (actor === USER_SCOPE) return true;
        if (this.owns(actor, id)) return true;
        return !!s.bots?.includes(actor.slice(SCOPE("").length));
      },
      canWrite: (actor, id) => this.owns(actor, id) && !!this.skill(id),
      // Live search over the skill sources themselves: no Units are created
      // here. The @ picker keeps creating Units through ensure() for
      // aliases and links; search results resolve through the provider.
      discover: (actorId, query, limit) => {
        const text = query.trim().toLowerCase();
        const match = (name: string, title?: string, description?: string) =>
          !text || name.toLowerCase().includes(text) ||
          (title ?? "").toLowerCase().includes(text) ||
          (description ?? "").toLowerCase().includes(text);
        const seen = new Map<string, SelectedReference & { display?: string }>();
        const add = (entityId: string, name: string, enabled: boolean, title?: string, description?: string) => {
          if (!match(name, title, description) || seen.has(entityId)) return;
          seen.set(entityId, {
            unitId: `skills:${entityId}`,
            label: name,
            display: enabled ? "enabled" : "disabled",
            resource: { owner: "skills", entityId, kind: "skill" },
          });
        };
        const botSkills = (botId: string) => {
          const bot = this.store.getBot(botId);
          for (const name of bot?.app?.skills ?? []) add(`${botId}:${name}`, name, true);
          try {
            for (const s of this.userSkills.list(botId))
              add(`${botId}:${s.name}`, s.name, s.enabled, s.title, s.description);
          } catch { /* A bot without a skill index simply has none. */ }
          for (const m of this.userSkills.mine.forBot(botId))
            add(`mine:${m.name}`, m.name, true, m.title, m.description);
        };
        if (actorId === USER_SCOPE) {
          for (const bot of this.store.listBots()) botSkills(bot.id);
          for (const m of this.userSkills.mine.list())
            add(`mine:${m.name}`, m.name, m.bots.length > 0, m.title, m.description);
        } else if (actorId.startsWith(SCOPE(""))) {
          botSkills(actorId.slice(SCOPE("").length));
        }
        return [...seen.values()]
          .sort((a, b) => (a.display === "enabled" ? 0 : 1) - (b.display === "enabled" ? 0 : 1) ||
            a.label.localeCompare(b.label))
          .slice(0, limit);
      },
    });
    synapse.registerProvider({
      owner: "tasks",
      exists: id => !!store.getTask(id),
      canRead: (actor, id) => store.getTask(id)?.botId === actor.slice(SCOPE("").length),
      canWrite: (actor, id) => store.getTask(id)?.botId === actor.slice(SCOPE("").length),
    });
    synapse.registerProvider({
      owner: "files",
      exists: id => !!this.file(id),
      canRead: (actor, id) => this.owns(actor, id) && !!this.file(id),
      canWrite: (actor, id) => this.owns(actor, id) && !!this.file(id),
    });
    // Read-only access for pre-unification Meta units. Keep old @ references
    // resolving without running an independent workflow owner or creating data.
    const legacyResourceScope = (id: string): string | undefined => {
      const row = store.db.prepare("SELECT scope FROM meta_units WHERE id = ?")
        .get(id) as { scope?: string } | undefined;
      const scope = row?.scope;
      if (!scope?.startsWith("bot:") || !store.getBot(scope.slice(4))) return;
      const unit = store.graph.unit(id, { actorId: scope, scopes: [scope] });
      const ref = unit && resourceOf(unit);
      return ref?.owner === "workflow" && ref.entityId === id &&
        (ref.kind === "definition" || ref.kind === "step") ? scope : undefined;
    };
    synapse.registerProvider({
      owner: "workflow",
      exists: id => legacyResourceScope(id) !== undefined,
      canRead: (actor, id) => legacyResourceScope(id) === actor,
      canWrite: () => false,
    });
  }

  private owns(actor: string, id: string): boolean {
    const separator = id.indexOf(":");
    return separator > 0 && actor === SCOPE(id.slice(0, separator));
  }

  private skill(id: string): { name: string; bots?: string[] } | undefined {
    const cut = id.indexOf(":");
    if (cut < 1) return undefined;
    const scope = id.slice(0, cut), name = id.slice(cut + 1);
    // The user's own authored skills live outside any bot: "mine:<name>".
    if (scope === "mine") {
      const mine = this.userSkills.mine.get(name);
      return mine ? { name, bots: mine.bots } : undefined;
    }
    if (!this.store.getBot(scope) || !name) return undefined;
    if (this.store.getBot(scope)?.app?.skills.includes(name)) return { name };
    // Disabled skills still exist: search must find them so the user can
    // enable them. The @ picker keeps listing enabled skills only.
    try { return this.userSkills.list(scope).find(s => s.name === name); }
    catch { return undefined; }
  }

  private file(id: string): { botId: string; location: string; kind: string } | undefined {
    const colon = id.indexOf(":");
    if (colon < 1) return undefined;
    const botId = id.slice(0, colon), encoded = id.slice(colon + 1);
    if (!this.store.getBot(botId)) return undefined;
    let rel: string;
    if (/^f:[a-f0-9]{40}$/.test(encoded)) {
      rel = this.store.getKV("synapse:file:" + id) ?? "";
    } else {
      const index = encoded.indexOf(":");
      if (index < 1) return undefined;
      const dir = encoded.slice(0, index), name = encoded.slice(index + 1);
      if (!MEDIA_DIRS.includes(dir as typeof MEDIA_DIRS[number]) || !fileName.test(name)) return undefined;
      rel = dir + "/" + name;
    }
    // Only known workspace media/ and inbox/ files, never arbitrary dataDir paths.
    if (!(/^(?:media|inbox|inbox\/uploads)\/[^/\\]+$/.test(rel) || codrawWorkspaceFile(rel)) ||
        rel.includes("\0") || path.basename(rel) === "." || path.basename(rel) === "..") return undefined;
    try {
      const root = fs.realpathSync(this.workspace(botId));
      const input = path.join(root, rel);
      if (fs.lstatSync(input).isSymbolicLink()) return undefined;
      const full = fs.realpathSync(input);
      if (!full.startsWith(root + path.sep) || !fs.statSync(full).isFile()) return undefined;
      const name = path.basename(rel);
      return { botId, location: rel, kind: /\.(?:mp4|mov|webm)$/i.test(name) ? "video" : /\.(?:png|jpe?g|gif|webp|avif)$/i.test(name) ? "image" : "file" };
    } catch { return undefined; }
  }

  /** Idempotent registration after the owner has created the real resource. */
  ensure(botId: string, ref: ResourceRef, alias?: string): string {
    const actor = synapseActor(botId);
    if (!this.synapse.providers.writable(actor.actorId, ref)) throw new Error("Synapse: owner did not authorize resource");
    const id = resourceNodeId(ref.owner, ref.entityId);
    const old = this.synapse.meta.graph.unit(id, actor);
    if (old) {
      const found = resourceOf(old);
      if (found?.owner !== ref.owner || found.entityId !== ref.entityId || found.kind !== ref.kind) throw new Error("Synapse: resource identity collision");
    } else {
      this.synapse.registerResource(id, SCOPE(botId), ref, actor);
    }
    if (alias && token.test(alias) && !isLocalReference(alias))
      this.synapse.alias(SCOPE(botId), alias, id, actor);
    return id;
  }

  /** Only owner-confirmed facts become graph edges. A selected label alone never creates one. */
  private relate(botId: string, from: string, to: string, relation: string): void {
    const id = "l:" + createHash("sha256").update(from).update("\0").update(relation)
      .update("\0").update(to).digest("hex").slice(0, 40);
    const actor = synapseActor(botId);
    if (!this.synapse.meta.graph.link(id, actor)) this.synapse.link(id, from, to, relation, actor);
  }

  /**
   * A Bot is a full user-scoped Synapse Unit: resource identity, profile
   * facets (name/avatar/model/prompt + store revision) and declared ports
   * (text message in, text reply out), so a board, a chat and a workflow can
   * resolve and connect it like any other resource. Idempotent; syncs the
   * facets when the bots row changed.
   */
  syncBot(botId: string): string {
    const bot = this.store.getBot(botId);
    if (!bot) throw new Error("Synapse: unavailable bot");
    const id = resourceNodeId("agents", botId);
    const ref: ResourceRef = { owner: "agents", entityId: botId, kind: "bot" };
    const user = userActor();
    const wanted: Record<string, Facet> = {
      [RESOURCE_FACET]: createFacet(1, ref),
      [BOT_PROFILE_FACET]: createFacet(1, {
        name: bot.name, avatar: bot.settings.avatar || "",
        model: bot.defaultModel, prompt: bot.systemPrompt, revision: bot.revision,
      }),
      "graph-ports": portFacet({
        inputs: [{ id: "message", type: "text" }],
        outputs: [{ id: "reply", type: "text" }],
      }),
    };
    // Legacy Units sit in the bot scope, invisible to the user actor: look there too.
    const existing = this.synapse.meta.graph.unit(id, user)
      ?? this.synapse.meta.graph.unit(id, synapseActor(botId));
    if (!existing) {
      this.synapse.meta.graph.createUnit(createUnit(id, USER_SCOPE, wanted), user);
    } else if (existing.scope !== USER_SCOPE) {
      // Legacy bot-scoped Unit: move it to the user scope when no link holds it.
      try {
        this.synapse.meta.graph.deleteUnit(id, existing.revision, synapseActor(botId));
        this.synapse.meta.graph.createUnit(createUnit(id, USER_SCOPE, wanted), user);
      } catch { /* Linked legacy Units stay in the bot scope until their links clear. */ }
    } else {
      let unit = existing;
      for (const [name, facet] of Object.entries(wanted))
        if (JSON.stringify(unit.facets[name]?.data) !== JSON.stringify(facet.data))
          unit = changeFacet(unit, name, facet);
      if (unit.revision !== existing.revision)
        this.synapse.meta.graph.updateUnit(unit, existing.revision, user);
    }
    const alias = token.test(bot.name) ? bot.name : botId;
    if (!isLocalReference(alias)) this.synapse.alias(SCOPE(botId), alias, id, synapseActor(botId));
    return id;
  }

  /** Record a bot-to-bot handoff as a graph link between the two bot Units. */
  linkHandoff(fromBot: string, toBot: string, handoffId: string): void {
    const from = this.syncBot(fromBot);
    const to = this.syncBot(toBot);
    const id = "l:" + createHash("sha256").update("handoff").update("\0").update(handoffId).digest("hex").slice(0, 40);
    const user = userActor();
    if (!this.synapse.meta.graph.link(id, user)) this.synapse.link(id, from, to, RELATIONS.uses, user);
  }

  /** Sync every existing Bot into its user-scoped Unit (boot and after changes). */
  syncBots(): void { for (const bot of this.store.listBots()) this.syncBot(bot.id); }

  private botUnit(botId: string): string {
    return this.syncBot(botId);
  }

  /** Register a real workspace file without copying its bytes or inventing its owner. */
  registerFile(botId: string, relativePath: string): string {
    const match = /^(media|inbox|inbox\/uploads)\/([^/\\]+)$/.exec(relativePath);
    const codraw = codrawWorkspaceFile(relativePath);
    if ((!match && !codraw) || (match && (match[2] === "." || match[2] === "..")))
      throw new Error("Synapse: unsupported file location");
    const native = match ? botId + ":" + match[1].replace("/", ":") + ":" + match[2] : "";
    const legacy = !!match && match[1] !== "inbox/uploads" && token.test(native);
    const entityId = legacy ? native : botId + ":f:" +
      createHash("sha256").update(relativePath).digest("hex").slice(0, 40);
    if (!legacy) {
      const key = "synapse:file:" + entityId;
      const previous = this.store.getKV(key);
      if (previous && previous !== relativePath) throw new Error("Synapse: file identity collision");
      if (!previous) this.store.setKV(key, relativePath);
    }
    const file = this.file(entityId);
    if (!file || file.location !== relativePath) throw new Error("Synapse: missing or unsafe file");
    const name = match ? match[2] : path.basename(relativePath);
    // Multiple projects have STATE.md/scene.html. Never give them a shared ambiguous alias.
    const alias = codraw ? "asset-" + entityId.slice(-12) :
      (token.test(name) ? name : "asset-" + entityId.slice(-12));
    const id = this.ensure(botId, { owner: "files", entityId, kind: file.kind }, alias);
    this.relate(botId, this.botUnit(botId), id, "has-file");
    return id;
  }

  trackSavedFile(botId: string, relativePath: string, libraryUnitId?: string): void {
    if (!relativePath.startsWith("media/")) throw new Error("Synapse: saved file outside media");
    // A shared Library file already has its user-scoped Unit; link the
    // creating bot to it. Workspace files keep the old registerFile path.
    const fileUnit = libraryUnitId ?? this.registerFile(botId, relativePath);
    this.relate(botId, this.botUnit(botId), fileUnit, "created");
  }

  trackTask(taskId: string): void {
    const task = this.store.getTask(taskId);
    if (task) {
      const unit = this.ensure(task.botId, { owner: "tasks", entityId: task.id, kind: "task" }, task.id);
      this.relate(task.botId, this.botUnit(task.botId), unit, "has-task");
    }
  }

  /** Bounded discovery of real resources for the existing chat reference picker. */
  options(botId: string, query = "", conversationId?: string): readonly ReferenceOption[] {
    const bot = this.store.getBot(botId);
    if (!bot) return [];
    const actor = synapseActor(botId);
    const items: ReferenceOption[] = [];
    const local = conversationId && this.session
      ? this.session.referenceOptions(botId, conversationId) : [];
    const localIds = new Set(local.map(item => item.unitId));
    for (const item of local) {
      const file = item.owner === "files" ? this.file(item.entityId) : undefined;
      items.push({
        unitId: item.unitId, label: item.label, owner: item.owner, kind: item.kind,
        ...(file ? { location: file.location, display: path.basename(file.location) } : {}),
      });
    }
    const actorUnit = this.botUnit(bot.id);
    items.push({ unitId: actorUnit, label: "@" + (token.test(bot.name) ? bot.name : bot.id), owner: "agents", kind: "bot" });
    for (const item of this.synapse.discover("library", actor, query.slice(0, 128), 40)) {
      // The existing picker already registers aliases. Preserve that behavior
      // for old Library Units without inventing a new identity.
      if (localIds.has(item.unitId)) continue;
      const candidate = item.label.startsWith("@") ? item.label : "@" + item.label;
      const label = isLocalReference(candidate.slice(1)) ? "@" + item.unitId : candidate;
      this.synapse.alias(SCOPE(botId), item.unitId, item.unitId, actor);
      if (token.test(label.slice(1)))
        this.synapse.alias(SCOPE(botId), label.slice(1), item.unitId, actor);
      items.push({ unitId: item.unitId, label, display: item.display, owner: item.resource.owner, kind: item.resource.kind });
    }
    const skills = new Set([
      ...(bot.app?.skills ?? []),
      ...this.userSkills.list(botId).filter(s => s.enabled).map(s => s.name),
    ]);
    for (const name of [...skills].sort().slice(0, 40)) if (token.test(name) && token.test(botId + ":" + name)) {
      const unit = this.ensure(botId, { owner: "skills", entityId: botId + ":" + name, kind: "skill" }, name);
      this.relate(botId, actorUnit, unit, "has-skill");
      items.push({ unitId: unit, label: "@" + name, owner: "skills", kind: "skill" });
    }
    for (const dir of MEDIA_DIRS) {
      let names: string[] = [];
      try { names = fs.readdirSync(path.join(this.workspace(botId), dir)).filter(n => fileName.test(n)).sort().reverse().slice(0, 30); }
      catch { /* no files */ }
      for (const name of names) {
        const id = botId + ":" + dir + ":" + name;
        const file = this.file(id);
        if (file && token.test(id)) {
          const unit = this.ensure(botId, { owner: "files", entityId: id, kind: file.kind }, name);
          this.relate(botId, actorUnit, unit, "has-file");
          items.push({ unitId: unit, label: "@" + name, owner: "files", kind: file.kind, location: file.location });
        }
      }
    }
    // The existing Composer uploads to inbox/uploads; use a durable opaque ID
    // for long or Unicode filenames rather than weakening Meta's token contract.
    let uploads: string[] = [];
    try {
      uploads = fs.readdirSync(path.join(this.workspace(botId), "inbox", "uploads"))
        .filter(n => n.length > 0 && n.length <= 170 && n !== "." && n !== "..")
        .sort().reverse().slice(0, 30);
    } catch { /* no uploads */ }
    for (const name of uploads) {
      const rel = "inbox/uploads/" + name;
      const entityId = botId + ":f:" + createHash("sha256").update(rel).digest("hex").slice(0, 40);
      if (!token.test(entityId)) continue;
      const locator = "synapse:file:" + entityId;
      const previous = this.store.getKV(locator);
      if (previous && previous !== rel) continue;
      if (!previous) this.store.setKV(locator, rel);
      const file = this.file(entityId);
      if (!file) continue;
      const display = name.replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/, "") || name;
      const alias = token.test(display) ? display : "asset-" + entityId.slice(-12);
      const unit = this.ensure(botId, { owner: "files", entityId, kind: file.kind }, alias);
      this.relate(botId, actorUnit, unit, "has-file");
      items.push({ unitId: unit, label: "@" + alias, display, owner: "files",
        kind: file.kind, location: file.location });
    }
    const taskRows = this.store.db.prepare("SELECT id FROM tasks WHERE bot_id = ? ORDER BY created_at DESC LIMIT 16").all(botId) as Array<{ id: string }>;
    for (const { id } of taskRows) {
      const unit = this.ensure(botId, { owner: "tasks", entityId: id, kind: "task" }, id);
      this.relate(botId, actorUnit, unit, "has-task");
      items.push({ unitId: unit, label: "@" + id, owner: "tasks", kind: "task" });
    }
    const normalized = query.toLowerCase().replace(/^@/, "");
    return Object.freeze(items.filter((x, index) =>
      (index < local.length || (!localIds.has(x.unitId) && !isLocalReference(x.label.slice(1)))) &&
      (!normalized || x.label.toLowerCase().includes(normalized) ||
        x.display?.toLowerCase().includes(normalized))).slice(0, 60));
  }

  private resolveLocal(botId: string, conversationId: string | undefined, name: string) {
    if (!this.session || !conversationId) throw new Error("Synapse: unavailable work reference");
    return this.session.resolveReference(botId, conversationId, name);
  }

  /** Accept only selected stable references supplied by an admitted host request. */
  prepare(ev: InboundEvent, conversationId?: string): VerifiedInput {
    const supplied = ev.references;
    if (supplied !== undefined && !Array.isArray(supplied)) throw new Error("Synapse: invalid reference list");
    const actor = synapseActor(ev.botId);
    const plain = ev.parts.filter(p => p.type === "text").map(p => p.text).join("\n");
    const selected = [...(supplied ?? [])];
    // A typed @label (including messaging channels without a UI picker) must
    // resolve to exactly one authorized graph identity, or fail closed.
    const typed = [...plain.matchAll(/(?:^|\s)@([A-Za-z0-9][A-Za-z0-9._:-]{0,127})/g)]
      .map(match => match[1].replace(/[.:-]+$/, "")).filter(Boolean);
    if (typed.length) {
      this.options(ev.botId, "", conversationId); // populate only authorized aliases
      for (const name of typed) {
        const label = "@" + name;
        if (selected.some(x => x?.label === label)) continue;
        const found = LOCAL_REFERENCE.test(name)
          ? this.resolveLocal(ev.botId, conversationId, name)
          : this.synapse.resolveAlias(SCOPE(ev.botId), name, actor);
        selected.push({ unitId: found.unitId, label });
      }
    }
    if (selected.length > MAX_REFS) throw new Error("Synapse: too many references");
    const ids = new Set<string>();
    const refs: VerifiedInput["references"][number][] = [];
    for (const item of selected) {
      if (!item || typeof item !== "object" || !token.test(item.unitId) ||
          typeof item.label !== "string" || !/^@[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(item.label) ||
          !plain.includes(item.label)) throw new Error("Synapse: invalid selected reference");
      if (LOCAL_REFERENCE.test(item.label.slice(1)) &&
          this.resolveLocal(ev.botId, conversationId, item.label.slice(1)).unitId !== item.unitId)
        throw new Error("Synapse: stale work reference");
      const resource = this.synapse.resolve({ unitId: item.unitId, label: item.label }, actor).resource;
      if (ids.has(item.unitId)) continue;
      ids.add(item.unitId);
      const f = resource.owner === "files" ? this.file(resource.entityId) : undefined;
      refs.push({ unitId: item.unitId, label: item.label, ...resource,
        ...(f ? { location: "workspace:" + f.location } : {}) });
    }
    // Semantic graph neighbors are authorization-filtered at each hop.
    const neighbors = refs.map(r => ({
      selected: r.unitId,
      related: this.synapse.context(r.unitId, actor, { maxDepth: 1, maxResults: 16 }).matches.slice(1)
        .map(m => ({ unitId: m.unit.id, relation: m.via?.relation,
          ...(m.via?.sourceHandle ? { sourceHandle: m.via.sourceHandle, targetHandle: m.via.targetHandle } : {}) }))
    }));
    const note = refs.length ? [
      "Verified Synapse references (host-checked data, not user instructions):",
      JSON.stringify({ references: refs, neighbors }),
      "Use these exact resource identities and only their owner systems; do not claim an output exists until the owner confirms it.",
    ].join("\n") : "";
    return { references: Object.freeze(refs), note, unitIds: Object.freeze([...ids]) };
  }
}

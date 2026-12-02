/**
 * Essential — the single simple interface over Dotg’s operational logic.
 *
 * What Essential is:
 * - The face: what the user sees, finds, chooses and initiates.
 * - One thin facade over Meta and Synapse. The catalog itself is Meta Units;
 *   finding and matching live in Meta/Synapse, not here.
 * - Every edit is a Formation intent. Essential never calls a resource owner
 *   directly, never validates permissions or revisions, and never executes a
 *   commit itself. Formation previews and commits through the original owner.
 *
 * What Essential is not:
 * - Not a second graph, store, index, catalog or search engine.
 * - Not a backend. Local logic and data run here with no server round-trip;
 *   the server stays only as transport when data is remote.
 * - Not a registry file. Compositions are Synapse relations and owner
 *   discovery, not a hardcoded list in this folder.
 *
 * The rule that justifies this file: every composition must delete more than
 * it adds, and the old screen dies the same day the composition lands. If a
 * composition lands without deleting its old surface, Essential has failed.
 *
 * The old search popup (src/meta/Essential.ts and its route) is already
 * deleted. Its UI (web/ui/components/essential.js) has no server behind it
 * and dies when the first UI composition lands, never kept in parallel.
 */
import type { AccessContext } from "../meta/Policy.js";
import type {
  FormationCreateIntent,
  FormationCreateResult,
  FormationEvent,
  FormationIntent,
  FormationListener,
  FormationObservation,
  FormationResult,
} from "../formation/contracts.js";
import type { Formation } from "../formation/formation.js";
import type { Synapse } from "../synapse/Synapse.js";

/**
 * The context Essential opens with. It is the scope of the search, not a
 * filter applied after it: the query runs inside the scope and can never see
 * outside it. The caller passes it — the composer passes "image" when adding
 * a picture, the Library passes "library", the Dock and keyboard pass nothing
 * (global) — and Essential never invents one. What selection does (insert
 * into a draft, open details, set a model) is the caller's job, not this
 * file's; the context only decides what the search can see.
 */
export interface EssentialContext {
  /** The composition that owns the search scope. Omitted = global, every owner. */
  readonly owner?: string;
  /** Narrow within the owner, e.g. "image" for Library assets. Omitted = every kind. */
  readonly kind?: string;
}

/** The one Essential. Constructed once by the trusted host, like Formation. */
export class Essential {
  constructor(
    private readonly synapse: Synapse,
    private readonly formation: Formation,
  ) {}

  /**
   * Find real resources, supplied by their native owner. This is the read
   * path: the catalog is Meta Units, discovered through Synapse.
   *
   * The context is the scope of the search, not a filter applied after it:
   * the query runs inside the scope and can never see outside it.
   * - `{}` (no owner) is the global search: every registered owner.
   * - `{ owner: "library" }` is the Library composition: files only.
   * - `{ owner: "library", kind: "image" }` is the composer add-picture
   *   context: pictures only. `{ owner: "model" }` is model selection.
   * The caller passes the context; Essential never invents one.
   */
  discover(context: EssentialContext, actor: AccessContext, query = "", limit = 40) {
    if (context.owner)
      return this.synapse.discover(context.owner, actor, query, limit, context.kind);
    const seen = new Set<string>();
    const found: ReturnType<Synapse["discover"]> = [];
    for (const owner of this.synapse.owners()) {
      for (const item of this.synapse.discover(owner, actor, query, limit, context.kind)) {
        if (seen.has(item.unitId)) continue;
        seen.add(item.unitId);
        found.push(item);
        if (found.length >= limit) return found;
      }
    }
    return found;
  }

  /** Authorized read of one canonical Unit and its owner. No writes. */
  observe(targetUnitId: string, actor: AccessContext): FormationObservation {
    return this.formation.observe(targetUnitId, actor);
  }

  /**
   * Perform one edit: preview then commit through Formation and the original
   * owner. Essential forms the intent; Formation authorizes and commits it.
   */
  async act(intent: FormationIntent, actor: AccessContext): Promise<FormationResult> {
    return this.formation.apply(intent, actor);
  }

  /** Create a resource through its owner, via Formation. No fake target. */
  async create(intent: FormationCreateIntent, actor: AccessContext): Promise<FormationCreateResult> {
    return this.formation.applyCreate(intent, actor);
  }

  /** Notifications back to the interface after a commit. Advisory, not a log. */
  subscribe(listener: FormationListener): () => void {
    return this.formation.subscribe(listener);
  }
}

export type { FormationEvent };

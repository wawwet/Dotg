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
 * Until the first composition lands, the existing search popup
 * (src/meta/Essential.ts) stays as it is. It is deleted when replaced,
 * never kept in parallel.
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

/** The one Essential. Constructed once by the trusted host, like Formation. */
export class Essential {
  constructor(
    private readonly synapse: Synapse,
    private readonly formation: Formation,
  ) {}

  /**
   * Find real resources, supplied by their native owner. This is the read
   * path: the catalog is Meta Units, discovered through Synapse.
   */
  discover(owner: string, actor: AccessContext, query = "", limit = 40) {
    return this.synapse.discover(owner, actor, query, limit);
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

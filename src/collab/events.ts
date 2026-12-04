import type { CollabStore, WorkspaceEventRow } from "../meta/Collab.js";
import type { AccessContext } from "../meta/Policy.js";
import type { CollabWorkspaces } from "./workspace.js";

export const WORKSPACE_EVENT_PAGE = 100;

/** Replay durable invalidations; consumers re-read the authorized resource view.
 * Events never contain resource IDs, payloads, actor identities or private state. */
export class CollabEvents {
  constructor(private readonly store: CollabStore, private readonly workspaces: CollabWorkspaces) {}

  since(workspaceId: string, after: number, actor: AccessContext): readonly WorkspaceEventRow[] {
    if (!Number.isSafeInteger(after) || after < 0) throw new RangeError("Colab: invalid event cursor");
    this.workspaces.access(workspaceId, actor);
    return this.store.workspaceEvents(workspaceId, after, WORKSPACE_EVENT_PAGE);
  }
}

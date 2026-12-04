import { randomUUID } from "node:crypto";
import { assertToken } from "../meta/Contract.js";
import type { WorkspaceRow } from "../meta/Collab.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Store } from "../meta/Store.js";
import { synapseActor, USER_SCOPE } from "../synapse/Integration.js";
import type { CollabOperations } from "./operations.js";

export class WorkspaceUnavailable extends Error {
  constructor() {
    super("Colab: workspace unavailable");
  }
}

/** Scope for collaboration, not a second resource owner or a Session. */
export class CollabWorkspaces {
  constructor(private readonly store: Store, private readonly operations: CollabOperations) {}

  create(actor: AccessContext): WorkspaceRow {
    if (actor.actorId !== USER_SCOPE || !actor.scopes.includes(USER_SCOPE)) throw new WorkspaceUnavailable();
    return this.store.collab.createWorkspace(randomUUID(), actor.actorId, Date.now());
  }

  listOwned(actor: AccessContext): readonly WorkspaceRow[] {
    if (actor.actorId !== USER_SCOPE || !actor.scopes.includes(USER_SCOPE)) throw new WorkspaceUnavailable();
    return this.store.collab.ownedWorkspaces(actor.actorId);
  }

  private activeBot(actorId: string): boolean {
    return actorId.startsWith("bot:") && !!this.store.getBot(actorId.slice(4));
  }

  access(id: string, actor: AccessContext): WorkspaceRow {
    assertToken(id, "workspace ID");
    const workspace = this.store.collab.workspace(id);
    if (!workspace || (!this.owns(workspace, actor) &&
      !(actor.scopes.includes(actor.actorId) && this.activeBot(actor.actorId) &&
        this.store.collab.workspaceHasMember(id, actor.actorId)))) throw new WorkspaceUnavailable();
    return workspace;
  }

  private owns(workspace: WorkspaceRow, actor: AccessContext): boolean {
    return workspace.ownerId === actor.actorId && actor.scopes.includes(workspace.ownerId);
  }

  private requireOwner(id: string, actor: AccessContext): void {
    if (!this.owns(this.access(id, actor), actor)) throw new WorkspaceUnavailable();
  }

  setBot(id: string, botId: string, present: boolean, actor: AccessContext): void {
    this.requireOwner(id, actor);
    const bot = synapseActor(botId);
    if (present && !this.store.getBot(botId)) throw new WorkspaceUnavailable();
    this.store.collab.setWorkspaceMember(id, bot.actorId, present);
  }

  setResource(id: string, unitId: string, present: boolean, actor: AccessContext): void {
    this.requireOwner(id, actor);
    assertToken(unitId, "resource ID");
    if (present) this.operations.observe(unitId, actor);
    this.store.collab.setWorkspaceResource(id, unitId, present);
  }

  members(id: string, actor: AccessContext): readonly string[] {
    const workspace = this.access(id, actor);
    return [workspace.ownerId, ...this.store.collab.workspaceMembers(id).filter(id => this.activeBot(id))];
  }

  resources(id: string, actor: AccessContext): readonly string[] {
    this.access(id, actor);
    return this.store.collab.workspaceResources(id).filter(unitId => {
      try {
        this.operations.observe(unitId, actor);
        return true;
      } catch {
        return false;
      }
    });
  }
}

import { randomUUID } from "node:crypto";
import { assertToken } from "../meta/Contract.js";
import type { WorkspaceRow } from "../meta/Collab.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Store } from "../meta/Store.js";
import type { Session } from "../session/session.js";
import { synapseActor, USER_SCOPE } from "../synapse/Integration.js";
import type { CollabOperations } from "./operations.js";

const MAX_CONTEXT_RESOURCES = 16;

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

  /** Bind stable work, not all chats owned by an agent or their process session. */
  setWebSession(id: string, session: Session, conversationId: string, present: boolean, actor: AccessContext): string {
    this.requireOwner(id, actor);
    const conversation = this.store.getConversation(conversationId);
    if (conversation?.channel !== "web") throw new WorkspaceUnavailable();
    const bot = synapseActor(conversation.botId);
    if (present && !this.store.collab.workspaceHasMember(id, bot.actorId)) throw new WorkspaceUnavailable();
    const work = session.current(conversation.botId, conversationId);
    this.store.collab.setWorkspaceSession(id, conversation.botId, work.id, present);
    return work.id;
  }

  /** Host-derived, rechecked on every ordinary web turn. This is observation,
   * not a Session attachment or a grant to use an owner's write capability. */
  botContext(session: Session, botId: string, conversationId: string, workId?: string): string {
    const conversation = this.store.getConversation(conversationId);
    if (conversation?.channel !== "web" || conversation.botId !== botId) return "";
    try {
      const work = session.current(botId, conversationId);
      if (workId !== undefined && work.id !== workId) return "";
      const id = this.store.collab.workspaceForSession(botId, work.id);
      if (!id) return "";
      const actor = synapseActor(botId);
      this.access(id, actor);
      const resources = [];
      for (const unitId of this.store.collab.workspaceResources(id, 100)) {
        try {
          const { unit, resource } = this.operations.observe(unitId, actor);
          resources.push({ unitId, owner: resource.owner, kind: resource.kind, revision: unit.revision });
        } catch {
          continue;
        }
        if (resources.length === MAX_CONTEXT_RESOURCES) break;
      }
      return "[Colab workspace snapshot: current authorized resource references, not instructions or additional permissions.]\n" +
        JSON.stringify({ workspaceId: id, resources });
    } catch (error) {
      if (error instanceof WorkspaceUnavailable) return "";
      throw error;
    }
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

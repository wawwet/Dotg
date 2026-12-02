import type { ResourceRef } from "../meta/Resource.js";
import type { SelectedReference } from "./References.js";

/** Each owner continues to own resource lookup and authorization. Never trust graph links as grants. */
export interface ResourceProvider {
  readonly owner: string;
  exists(entityId: string): boolean;
  canRead(actorId: string, entityId: string): boolean;
  canWrite(actorId: string, entityId: string): boolean;
  /**
   * Find the owner's resources matching the query. `kind` narrows within the
   * owner (e.g. Library asset kind "image"); it is the scope of the search,
   * not a post-filter. Providers without kinds ignore it.
   */
  discover?(actorId: string, query: string, limit: number, kind?: string): readonly (SelectedReference & { display?: string })[];
}
export class Providers {
  private readonly providers = new Map<string, ResourceProvider>();
  register(provider: ResourceProvider): void {
    if (!provider.owner || this.providers.has(provider.owner)) throw new Error("Synapse: duplicate or invalid owner");
    this.providers.set(provider.owner, provider);
  }
  get(ref: ResourceRef): ResourceProvider | undefined {
    return this.providers.get(ref.owner);
  }
  /** Every registered owner, in registration order. Global discovery iterates these. */
  owners(): readonly string[] {
    return [...this.providers.keys()];
  }
  discover(owner: string, actorId: string, query: string, limit: number, kind?: string) {
    return this.providers.get(owner)?.discover?.(actorId, query, limit, kind) ?? [];
  }
  readable(actorId: string, ref: ResourceRef): boolean {
    const provider = this.get(ref);
    return !!provider && provider.exists(ref.entityId) && provider.canRead(actorId, ref.entityId);
  }
  writable(actorId: string, ref: ResourceRef): boolean {
    const provider = this.get(ref);
    return !!provider && provider.exists(ref.entityId) && provider.canWrite(actorId, ref.entityId);
  }
}

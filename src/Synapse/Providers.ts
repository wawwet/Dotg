import type { ResourceRef } from "../Meta/Resource.js";

/** Each owner continues to own resource lookup and authorization. Never trust graph links as grants. */
export interface ResourceProvider {
  readonly owner: string;
  exists(entityId: string): boolean;
  canRead(actorId: string, entityId: string): boolean;
  canWrite(actorId: string, entityId: string): boolean;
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
  readable(actorId: string, ref: ResourceRef): boolean {
    const provider = this.get(ref);
    return !!provider && provider.exists(ref.entityId) && provider.canRead(actorId, ref.entityId);
  }
  writable(actorId: string, ref: ResourceRef): boolean {
    const provider = this.get(ref);
    return !!provider && provider.exists(ref.entityId) && provider.canWrite(actorId, ref.entityId);
  }
}

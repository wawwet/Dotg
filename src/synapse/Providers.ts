import type { ResourceRef } from "../meta/Resource.js";
import type { SelectedReference } from "./References.js";

/** Each owner continues to own resource lookup and authorization. Never trust graph links as grants. */
export interface ResourceProvider {
  readonly owner: string;
  exists(entityId: string): boolean;
  canRead(actorId: string, entityId: string): boolean;
  canWrite(actorId: string, entityId: string): boolean;
  /** Optional display detail a provider may attach to a discovered item.
   * Backward-compatible: providers that have no such detail simply omit
   * it, and surfaces ignore fields they do not use. The Library provider
   * supplies size/modifiedAt/favorite/folderId so its rows can show
   * type · size · time without a second fetch. */
  discover?(actorId: string, query: string, limit: number): readonly (SelectedReference & {
    display?: string;
    size?: number;
    modifiedAt?: number;
    favorite?: boolean;
    folderId?: string | null;
    /** File id for the download/file endpoint (library_files row id,
     * "a:…"); meta assets carry no file, so they omit it. */
    fileId?: string | null;
  })[];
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
  discover(owner: string, actorId: string, query: string, limit: number) {
    return this.providers.get(owner)?.discover?.(actorId, query, limit) ?? [];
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

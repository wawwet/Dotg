/** A single Library asset contract for files, 2D/3D frames, scenes and future kinds.
 * Meta owns identity and relations; the owner retains the content and its runtime.
 * An asset is descriptive JSON, never executable source or a second object store. */
import type { Composition } from "../composition/index.js";
import { assertToken, jsonValue, type JsonValue } from "../meta/Contract.js";
import { createFacet } from "../meta/Facet.js";
import { resourceOf } from "../meta/Resource.js";
import type { Unit } from "../meta/Unit.js";
import type { ResourcePorts } from "../synapse/ports.js";

export const ASSET_FACET = "library-asset";

export interface AssetData {
  readonly name: string;
  readonly kind: string;
  /** Optional descriptive hints about this resource. Tools are discovered from
   * their owners, content compatibility, runtime support and authorization;
   * this list is neither an exhaustive tool allowlist nor an access grant. */
  readonly capabilities: readonly string[];
  readonly properties: Readonly<Record<string, JsonValue>>;
  readonly favorite: boolean;
  readonly folderId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Shared view returned for file-backed and Meta-backed assets. */
export interface Asset {
  readonly id: string;
  readonly unitId: string;
  readonly botId: string;
  readonly name: string;
  readonly kind: string;
  readonly storage: "file" | "meta";
  readonly path: string;
  readonly size: number;
  readonly favorite: boolean;
  readonly folderId: string | null;
  readonly createdAt: number;
  readonly modifiedAt: number;
  readonly revision?: number;
  readonly ports?: ResourcePorts;
  readonly capabilities: readonly string[];
  readonly properties: Readonly<Record<string, JsonValue>>;
  readonly sourceUnitId?: string;
  readonly composition?: Composition;
  /** Derived from authorized canonical depends_on Links; never a stored property list. */
  readonly dependencyUnitIds?: readonly string[];
}

export interface AssetInput {
  readonly name: string;
  readonly kind: string;
  readonly capabilities?: readonly string[];
  readonly properties?: Readonly<Record<string, JsonValue>>;
  /** An existing, owner-authorized Synapse resource (e.g. source code or media). */
  readonly sourceUnitId?: string;
  /** Explicit existing Library inputs to a reusable asset, stored only as Meta Links. */
  readonly dependencyUnitIds?: readonly string[];
  /** Owner-declared interface, stored only in the existing graph-ports Facet. */
  readonly ports?: unknown;
  /** Only the Library owner can validate and save this definition. */
  readonly composition?: unknown;
  readonly bindings?: readonly {
    readonly sourceUnitId: string;
    readonly sourceHandle: string;
    readonly targetHandle: string;
  }[];
}

export interface AssetPatch {
  readonly name?: string;
  readonly capabilities?: readonly string[];
  readonly properties?: Readonly<Record<string, JsonValue>>;
  readonly favorite?: boolean;
  readonly folderId?: string | null;
}

export function assetData(input: AssetInput | (AssetPatch & { name: string; kind: string }),
  createdAt: number, updatedAt = createdAt, favorite = false, folderId: string | null = null): AssetData {
  const name = input.name;
  if (typeof name !== "string" || !name.trim() || name.length > 160 ||
    [...name].some(ch => ch.charCodeAt(0) < 32)) throw new Error("Library: invalid asset name");
  assertToken(input.kind, "asset kind");
  const capabilities = input.capabilities ?? [];
  if (!Array.isArray(capabilities) || capabilities.length > 64) throw new Error("Library: invalid capabilities");
  for (const capability of capabilities) assertToken(capability, "capability");
  if (new Set(capabilities).size !== capabilities.length) throw new Error("Library: duplicate capability");
  const properties = jsonValue(input.properties ?? {});
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    throw new Error("Library: asset properties must be an object");
  }
  if (typeof favorite !== "boolean" || (folderId !== null && !/^f:[0-9a-f-]{36}$/.test(folderId))) {
    throw new Error("Library: invalid asset organization");
  }
  if (![createdAt, updatedAt].every(t => Number.isSafeInteger(t) && t >= 0) || updatedAt < createdAt) {
    throw new Error("Library: invalid asset timestamps");
  }
  return Object.freeze({
    name: name.trim(), kind: input.kind, capabilities: Object.freeze([...capabilities]),
    properties: properties as Readonly<Record<string, JsonValue>>,
    favorite, folderId, createdAt, updatedAt,
  });
}

export function assetFacet(data: AssetData) {
  return createFacet(1, data);
}

/** Only a genuine library-owned resource with matching immutable kind is an asset. */
export function assetOf(unit: Unit): AssetData | undefined {
  const facet = unit.facets[ASSET_FACET];
  const resource = resourceOf(unit);
  if (!facet || facet.version !== 1 || resource?.owner !== "library") return;
  try {
    const raw = facet.data as unknown as AssetData;
    const data = assetData({
      name: raw.name, kind: raw.kind, capabilities: raw.capabilities,
      properties: raw.properties,
    }, raw.createdAt, raw.updatedAt, raw.favorite, raw.folderId);
    return resource.kind === data.kind ? data : undefined;
  } catch { return; }
}

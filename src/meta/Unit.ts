import { assertToken, type FacetContract, type JsonValue } from "./Contract.js";
import { createFacet, validateFacets, type Facet } from "./Facet.js";

export interface Unit {
  readonly id: string;
  readonly revision: number;
  readonly scope: string;
  readonly facets: Readonly<Record<string, Facet>>;
}

export function validateUnit(input: unknown): Unit {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["id", "revision", "scope", "facets"].includes(key))) {
    throw new Error("Meta: invalid Unit envelope");
  }
  const value = input as Unit;
  assertToken(value.id, "Unit ID");
  assertToken(value.scope, "Unit scope");
  if (!Number.isSafeInteger(value.revision) || value.revision < 0) {
    throw new Error("Meta: invalid Unit revision");
  }
  return Object.freeze({
    id: value.id,
    scope: value.scope,
    revision: value.revision,
    facets: validateFacets(value.facets),
  });
}

export function createUnit(id: string, scope: string, facets: Readonly<Record<string, Facet>> = {}): Unit {
  return validateUnit({ id, scope, revision: 0, facets });
}

export function changeFacet(unit: Unit, name: string, facet?: Facet): Unit {
  assertToken(name, "facet name");
  const current: Record<string, Facet> = { ...unit.facets };
  if (facet === undefined) delete current[name];
  else current[name] = createFacet(facet.version, facet.data);
  return validateUnit({ ...unit, revision: unit.revision + 1, facets: current });
}

/** Session identity is a versioned Unit facet, not an independent store. */
export const SESSION_FACET = "session";

export type SessionStatus = "active" | "archived";

export interface SessionData {
  readonly name: string;
  readonly status: SessionStatus;
}

/** Register this contract with the host's Meta instance before creating sessions. */
export const sessionContract: FacetContract = Object.freeze({
  name: SESSION_FACET,
  version: 1,
  validate(value: JsonValue): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Meta: invalid session data");
    }
    const data = value as { readonly [key: string]: JsonValue };
    if (Object.keys(data).some(key => key !== "name" && key !== "status") ||
        typeof data.name !== "string" || !data.name.trim() || data.name.length > 160 ||
        (data.status !== "active" && data.status !== "archived")) {
      throw new Error("Meta: invalid session data");
    }
  },
});

export function createSession(
  id: string, scope: string, name: string, status: SessionStatus = "active",
): Unit {
  const data = { name, status };
  sessionContract.validate(data);
  return createUnit(id, scope, { [SESSION_FACET]: createFacet(1, data) });
}

export function isSession(unit: Unit): boolean {
  const facet = unit.facets[SESSION_FACET];
  return facet !== undefined && facet.version === sessionContract.version;
}

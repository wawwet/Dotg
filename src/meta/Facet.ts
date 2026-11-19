import { assertToken, jsonValue, type JsonValue } from "./Contract.js";

export interface Facet {
  readonly version: number;
  readonly data: JsonValue;
}

export function createFacet(version: number, data: unknown): Facet {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error("Meta: invalid facet version");
  }
  return Object.freeze({ version, data: jsonValue(data) });
}

export function validateFacets(input: unknown): Readonly<Record<string, Facet>> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(input))) {
    throw new Error("Meta: invalid facets");
  }
  const output: Record<string, Facet> = {};
  const entries = Object.entries(input);
  if (entries.length > 256) throw new Error("Meta: facet budget exceeded");
  for (const [name, value] of entries) {
    assertToken(name, "facet name");
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).some(key => key !== "version" && key !== "data") ||
        !("version" in value) || !("data" in value)) {
      throw new Error(`Meta: invalid facet ${name}`);
    }
    const candidate = value as { version: number; data: unknown };
    output[name] = createFacet(candidate.version, candidate.data);
  }
  return Object.freeze(output);
}

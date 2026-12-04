/** A portable definition, not a Session, view, runtime, or permission grant. */
import { assertToken, jsonValue, type JsonValue } from "../meta/Contract.js";
import { createFacet } from "../meta/Facet.js";
import type { Unit } from "../meta/Unit.js";

type Port = { readonly id: string; readonly type: string };
type Endpoint = { readonly element: string; readonly port: string };
type InterfacePort = Port & { readonly endpoint: Endpoint };

export type Element = {
  readonly id: string;
  readonly kind: string;
  readonly source:
    | { readonly type: "literal"; readonly value: JsonValue }
    | { readonly type: "resource" | "composition" | "capability"; readonly id: string };
  readonly inputs?: readonly Port[];
  readonly outputs?: readonly Port[];
};

export interface Composition {
  readonly version: 1;
  readonly elements: readonly Element[];
  readonly relations: readonly {
    readonly from: string;
    readonly to: string;
    readonly role: string;
  }[];
  /** Data bindings are distinct from semantic relations and from layout. */
  readonly bindings: readonly { readonly from: Endpoint; readonly to: Endpoint }[];
  readonly inputs: readonly InterfacePort[];
  readonly outputs: readonly InterfacePort[];
}

export const COMPOSITION_FACET = "composition";

function fail(reason: string): never {
  throw Error("Composition: " + reason);
}

function record(value: unknown, keys: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.split(" ").includes(k)))
    return fail("invalid fields");
  return value as Record<string, unknown>;
}

function list(value: unknown, limit = 64): readonly unknown[] {
  if (!Array.isArray(value) || value.length > limit) return fail("invalid list");
  return value;
}

function token(value: unknown, label: string): string {
  assertToken(value, label);
  return value;
}

function endpoint(value: unknown): Endpoint {
  const e = record(value, "element port");
  return { element: token(e.element, "element"), port: token(e.port, "port") };
}

function port(value: unknown): Port {
  const p = record(value, "id type");
  return { id: token(p.id, "port id"), type: token(p.type, "port type") };
}

function unique<T extends { readonly id: string }>(values: readonly T[]): Map<string, T> {
  const result = new Map(values.map(value => [value.id, value]));
  if (result.size !== values.length) fail("duplicate id");
  return result;
}

export function defineComposition(input: unknown): Composition {
  // Bound and freeze the envelope before looking at attacker-supplied fields.
  const r = record(jsonValue(input), "version elements relations bindings inputs outputs");
  if (r.version !== 1) fail("unsupported version");
  const elements = list(r.elements).map(value => {
    const e = record(value, "id kind source inputs outputs");
    const source = record(e.source, "type id value");
    if (source.type === "literal") {
      if (Object.hasOwn(source, "id") || !Object.hasOwn(source, "value")) fail("invalid literal");
    } else {
      if (!["resource", "composition", "capability"].includes(source.type as string) ||
          Object.hasOwn(source, "value")) fail("invalid element source");
      token(source.id, "source id");
    }
    token(e.id, "element id");
    token(e.kind, "element kind");
    for (const key of ["inputs", "outputs"] as const)
      if (e[key] !== undefined) unique(list(e[key]).map(port));
    return e as unknown as Element;
  });
  const members = unique(elements);
  const getPort = (e: Endpoint, direction: "inputs" | "outputs"): Port =>
    members.get(e.element)?.[direction]?.find(p => p.id === e.port) ?? fail("unknown endpoint");
  const seenRelations = new Set<string>();
  for (const raw of list(r.relations, 256)) {
    const rel = record(raw, "from to role");
    const from = token(rel.from, "relation source"), to = token(rel.to, "relation target");
    const role = token(rel.role, "relation role");
    const key = JSON.stringify([from, to, role]);
    if (!members.has(from) || !members.has(to) || seenRelations.has(key)) fail("invalid relation");
    seenRelations.add(key);
  }

  const bound = new Set<string>();
  const reserve = (e: Endpoint) => {
    const key = JSON.stringify([e.element, e.port]);
    if (bound.has(key)) fail("input has multiple bindings");
    bound.add(key);
  };
  const edges = new Map<string, string[]>();
  for (const raw of list(r.bindings, 256)) {
    const b = record(raw, "from to"), from = endpoint(b.from), to = endpoint(b.to);
    if (getPort(from, "outputs").type !== getPort(to, "inputs").type) fail("incompatible port types");
    reserve(to);
    edges.set(from.element, [...(edges.get(from.element) ?? []), to.element]);
  }
  // Only execution dataflow must be acyclic, not descriptive relationships.
  const active = new Set<string>(), done = new Set<string>();
  const visit = (id: string): void => {
    if (active.has(id)) fail("cyclic bindings");
    if (done.has(id)) return;
    active.add(id);
    for (const next of edges.get(id) ?? []) visit(next);
    active.delete(id);
    done.add(id);
  };
  for (const id of members.keys()) visit(id);

  for (const direction of ["inputs", "outputs"] as const) {
    unique(list(r[direction]).map(raw => {
      const p = record(raw, "id type endpoint");
      const id = token(p.id, "external port id"), type = token(p.type, "external port type");
      const target = endpoint(p.endpoint);
      if (getPort(target, direction).type !== type) fail("incompatible interface port");
      if (direction === "inputs") reserve(target);
      return { id };
    }));
  }
  return r as unknown as Composition;
}

export function compositionFacet(input: unknown) {
  return createFacet(1, defineComposition(input));
}

export function compositionOf(unit: Unit): Composition | undefined {
  const facet = unit.facets[COMPOSITION_FACET];
  return facet?.version === 1 ? defineComposition(facet.data) : undefined;
}

export function compositionDependencies(value: Composition): readonly string[] {
  return [...new Set(value.elements.flatMap(({ source }) =>
    source.type === "resource" || source.type === "composition" ? [source.id] : []))];
}

/** A nested element derives its interface from the saved composition. */
export function assertCompositionReference(element: Element, child: Composition): void {
  for (const direction of ["inputs", "outputs"] as const) {
    const expected = child[direction], actual = element[direction] ?? [];
    if (expected.length !== actual.length ||
        actual.some(port => !expected.some(p => p.id === port.id && p.type === port.type)))
      fail("nested composition interface does not match");
  }
}

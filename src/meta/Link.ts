import { assertToken } from "./Contract.js";

/** Edges are independent records; no Unit owns a parentId or shape type.
 * Optional handles identify the exact output/input ports on a typed graph link.
 * Untyped legacy relations retain their original envelope and behavior.
 */
export interface Link {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly relation: string;
  readonly order?: string;
  readonly sourceHandle?: string;
  readonly targetHandle?: string;
}

export function validateLink(input: unknown): Link {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["id", "from", "to", "relation", "order", "sourceHandle", "targetHandle"].includes(key))) {
    throw new Error("Meta: invalid Link envelope");
  }
  const value = input as Link;
  assertToken(value.id, "Link ID");
  assertToken(value.from, "Link source");
  assertToken(value.to, "Link target");
  assertToken(value.relation, "Link relation");
  if (value.from === value.to) throw new Error("Meta: self-links are forbidden");
  if (value.order !== undefined) assertToken(value.order, "Link order");
  const source = value.sourceHandle !== undefined, target = value.targetHandle !== undefined;
  if (source !== target) throw new Error("Meta: both port handles are required");
  if (source) {
    assertToken(value.sourceHandle, "source handle");
    assertToken(value.targetHandle, "target handle");
    if (value.relation === "contains") throw new Error("Meta: containment links cannot have ports");
  }
  return Object.freeze({
    id: value.id, from: value.from, to: value.to, relation: value.relation,
    ...(value.order === undefined ? {} : { order: value.order }),
    ...(source ? { sourceHandle: value.sourceHandle, targetHandle: value.targetHandle } : {}),
  });
}

export function createLink(id: string, from: string, to: string, relation: string, order?: string): Link {
  return validateLink({ id, from, to, relation, ...(order === undefined ? {} : { order }) });
}

/** A normal Meta Link, but with explicit, independently validated port identities. */
export function createPortLink(
  id: string, from: string, sourceHandle: string,
  to: string, targetHandle: string, relation: string,
): Link {
  return validateLink({ id, from, to, relation, sourceHandle, targetHandle });
}

/** Named session edges remain ordinary validated Links. */
export const SESSION_RELATIONS = Object.freeze({
  application: "uses",
  participant: "has-participant",
  resource: "references",
  session: "related-to",
} as const);
export type SessionRelation = keyof typeof SESSION_RELATIONS;

/** Links stay ordinary Meta Links; both endpoints must exist in the same scope. */
export function createSessionLink(
  id: string, sessionId: string, targetId: string, kind: SessionRelation,
): Link {
  const relation = SESSION_RELATIONS[kind];
  if (!relation) throw new Error("Meta: invalid session relation");
  return createLink(id, sessionId, targetId, relation);
}

import { assertToken, jsonValue } from "../meta/Contract.js";
import type { FormationIntent, FormationCreateIntent } from "./contracts.js";

/** Copy, bound and freeze the request; a caller cannot mutate it after preview. */
export function formationIntent(input: unknown): FormationIntent {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Formation: invalid intent");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key =>
      !["targetUnitId", "kind", "expectedRevision", "input"].includes(key)) ||
      !Object.hasOwn(value, "input"))
    throw new Error("Formation: invalid intent fields");
  assertToken(value.targetUnitId, "Formation target");
  assertToken(value.kind, "Formation kind");
  if (!Number.isSafeInteger(value.expectedRevision) ||
      (value.expectedRevision as number) < 0)
    throw new Error("Formation: invalid expected revision");
  return Object.freeze({
    targetUnitId: value.targetUnitId,
    kind: value.kind,
    expectedRevision: value.expectedRevision as number,
    input: jsonValue(value.input),
  });
}

/** Creation requests are strictly bounded and cannot impersonate an actor. */
export function formationCreateIntent(input: unknown): FormationCreateIntent {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Formation: invalid create intent");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !["owner", "kind", "input"].includes(key)) ||
      !Object.hasOwn(value, "input"))
    throw new Error("Formation: invalid create fields");
  assertToken(value.owner, "Formation create owner");
  assertToken(value.kind, "Formation create kind");
  return Object.freeze({
    owner: value.owner, kind: value.kind, input: jsonValue(value.input),
  });
}

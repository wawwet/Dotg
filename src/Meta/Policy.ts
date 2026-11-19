import { assertToken } from "./Contract.js";

/** Supplied by the trusted host, never constructed from untrusted user claims. */
export interface AccessContext {
  readonly actorId: string;
  readonly scopes: readonly string[];
}

export type AccessAction = "read" | "write";
export interface MetaPolicy {
  /** Additional host authorization. Returning false denies the operation. */
  allow(context: AccessContext, action: AccessAction, scope: string): boolean;
}

export function assertAccess(
  context: AccessContext, action: AccessAction, scope: string, policy?: MetaPolicy,
): void {
  if (!context || !Array.isArray(context.scopes)) throw new Error("Meta: missing access context");
  assertToken(context.actorId, "actor ID");
  assertToken(scope, "scope");
  if (!context.scopes.includes(scope)) throw new Error("Meta: access denied");
  if (policy && !policy.allow(context, action, scope)) throw new Error("Meta: policy denied");
}

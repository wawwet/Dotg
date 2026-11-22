import { createHash } from "node:crypto";

/** Canonical work identity. Runtime compaction must never change this ID. */
export const sessionWorkId = (conversationId: string, boundary: string): string =>
  "s:" + createHash("sha256").update(conversationId).update("\0").update(boundary).digest("hex").slice(0, 40);

import { assertToken } from "./Contract.js";

/** Content bytes live in an external asset host; Meta stores references only. */
export interface ArtifactRef {
  readonly assetId: string;
  readonly revision: string;
  readonly mediaType?: string;
  readonly digest?: string;
}

export function artifactRef(input: ArtifactRef): ArtifactRef {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["assetId", "revision", "mediaType", "digest"].includes(key))) {
    throw new Error("Meta: invalid artifact reference");
  }
  assertToken(input.assetId, "artifact ID");
  assertToken(input.revision, "artifact revision");
  if (input.mediaType !== undefined &&
      (typeof input.mediaType !== "string" || input.mediaType.length > 128 ||
       !/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(input.mediaType))) {
    throw new Error("Meta: invalid artifact media type");
  }
  if (input.digest !== undefined) assertToken(input.digest, "artifact digest");
  return Object.freeze({ ...input });
}

/**
 * Framer's creative tool contract, alongside media/image and media/video.
 * Codraw owns scene execution; Library/Meta/Synapse own resources and identity.
 * This file declares the interface, not installed runtimes or agent tools.
 */
import { artifactRef, type ArtifactRef } from "../../meta/ArtifactRef.js";
import { assertToken } from "../../meta/Contract.js";

export const FRAMER_SERVICE_CAPABILITIES = Object.freeze({
  kind: "framer" as const,
  operations: Object.freeze(["create", "inspect", "edit", "preview", "render", "export"] as const),
  authoring: Object.freeze(["draw", "paint", "compose", "model", "animate", "effects"] as const),
  content: Object.freeze(["2d", "3d", "shader", "media"] as const),
  // Candidate source runtimes, not a discovery result or installation guarantee.
  runtimes: Object.freeze(["canvas2d", "p5", "three", "shader"] as const),
  preview: Object.freeze(["still", "interactive"] as const),
  render: Object.freeze(["still", "sequence"] as const),
  formats: Object.freeze(["png", "jpeg", "webp", "mp4", "webm"] as const),
  source: "versioned-artifact" as const,
  execution: "codraw" as const,
  storage: "existing-library-and-synapse" as const,
});

export type FramerOperation = typeof FRAMER_SERVICE_CAPABILITIES.operations[number];
export type FramerContent = typeof FRAMER_SERVICE_CAPABILITIES.content[number];
export type FramerRuntime = typeof FRAMER_SERVICE_CAPABILITIES.runtimes[number];
export type FramerFormat = typeof FRAMER_SERVICE_CAPABILITIES.formats[number];

/** Intrinsic composition size; unrelated to a Board placement or viewer size. */
export interface FramerComposition {
  readonly width: number;
  readonly height: number;
  readonly contentKind: FramerContent;
  readonly timeline?: { readonly durationSeconds: number; readonly fps: number };
}

/** The owner resolves immutable source and dependency versions before execution.
 * A mutable workspace path alone is not a source revision.
 */
export interface FramerSource {
  readonly runtime: FramerRuntime;
  readonly format: "html" | "javascript" | "svg";
  readonly entry: ArtifactRef;
  readonly dependencies?: readonly ArtifactRef[];
}

interface FrameTarget {
  readonly frameUnitId: string;
}
interface SourceTarget extends FrameTarget {
  readonly sourceRevision: string;
}

export type FramerRequest =
  | { readonly operation: "create"; readonly title: string; readonly composition: FramerComposition; readonly source?: FramerSource }
  | (FrameTarget & { readonly operation: "inspect"; readonly sourceRevision?: string })
  | (FrameTarget & { readonly operation: "edit"; readonly expectedRevision: number; readonly composition?: FramerComposition; readonly source?: FramerSource })
  | (SourceTarget & { readonly operation: "preview"; readonly mode: "still" | "interactive"; readonly timeSeconds?: number })
  | (SourceTarget & { readonly operation: "render"; readonly mode: "still" | "sequence"; readonly timeSeconds?: number })
  | (SourceTarget & { readonly operation: "export"; readonly format: FramerFormat; readonly rendered?: ArtifactRef; readonly timeSeconds?: number });

/** A read view of the existing resource, not a second stored frame record. */
export interface FramerFrame extends FrameTarget {
  readonly revision: number;
  readonly title: string;
  readonly composition: FramerComposition;
  readonly source?: FramerSource;
  /** Assigned by the owner to the entire source snapshot, including dependencies. */
  readonly sourceRevision?: string;
}

export interface FramerOutput {
  readonly artifact: ArtifactRef;
  readonly sourceRevision: string;
  readonly kind: "image" | "video";
  readonly role: "preview" | "render" | "export";
}

export interface FramerResult extends FrameTarget {
  readonly text: string;
  readonly frame?: FramerFrame;
  readonly outputs?: readonly FramerOutput[];
}

/** A real runtime owner must report actual availability; declarations above
 * are not permissions and do not imply p5.js or interactive preview is installed.
 */
export interface FramerRuntimeCapabilities {
  readonly runtime: FramerRuntime;
  readonly operations: readonly FramerOperation[];
  readonly content: readonly FramerContent[];
  readonly available: boolean;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null))
    throw new Error("Framer: invalid " + label);
  return value as Record<string, unknown>;
}
function only(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some(key => !keys.includes(key)))
    throw new Error("Framer: unexpected field");
}
function member(value: unknown, values: readonly string[], label: string): void {
  if (typeof value !== "string" || !values.includes(value)) throw new Error("Framer: invalid " + label);
}
function positive(value: unknown, label: string, integer = false): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 ||
      (integer && !Number.isSafeInteger(value))) throw new Error("Framer: invalid " + label);
}
function nonnegative(value: unknown, label: string, integer = false): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
      (integer && !Number.isSafeInteger(value))) throw new Error("Framer: invalid " + label);
}

export function validateFramerComposition(input: unknown): asserts input is FramerComposition {
  const spec = record(input, "composition");
  only(spec, ["width", "height", "contentKind", "timeline"]);
  positive(spec.width, "width", true);
  positive(spec.height, "height", true);
  member(spec.contentKind, FRAMER_SERVICE_CAPABILITIES.content, "content kind");
  if (spec.timeline !== undefined) {
    const time = record(spec.timeline, "timeline");
    only(time, ["durationSeconds", "fps"]);
    positive(time.durationSeconds, "duration");
    positive(time.fps, "fps");
    const count = Number(time.durationSeconds) * Number(time.fps);
    if (!Number.isFinite(count) || count < 1 || count > Number.MAX_SAFE_INTEGER)
      throw new Error("Framer: invalid frame count");
  }
}

export function validateFramerSource(input: unknown): asserts input is FramerSource {
  const source = record(input, "source");
  only(source, ["runtime", "format", "entry", "dependencies"]);
  member(source.runtime, FRAMER_SERVICE_CAPABILITIES.runtimes, "runtime");
  member(source.format, ["html", "javascript", "svg"], "source format");
  artifactRef(record(source.entry, "source entry") as unknown as ArtifactRef);
  if (source.dependencies !== undefined) {
    if (!Array.isArray(source.dependencies)) throw new Error("Framer: invalid dependencies");
    for (const dep of source.dependencies) artifactRef(record(dep, "dependency") as unknown as ArtifactRef);
  }
}

/** Validate structure only. The real owner still authorizes references,
 * checks revision/time bounds, runtime support, execution budgets and isolation.
 * Reading or playing a saved output is not a Framer render request.
 */
export function validateFramerRequest(input: unknown): asserts input is FramerRequest {
  const request = record(input, "request");
  member(request.operation, FRAMER_SERVICE_CAPABILITIES.operations, "operation");
  if (request.operation === "create") {
    only(request, ["operation", "title", "composition", "source"]);
    if (typeof request.title !== "string" || !request.title.trim() || request.title.length > 160 ||
        [...request.title].some(c => c.charCodeAt(0) < 32)) throw new Error("Framer: invalid title");
    validateFramerComposition(request.composition);
    if (request.source !== undefined) validateFramerSource(request.source);
    return;
  }
  assertToken(request.frameUnitId, "frame unit ID");
  if (request.operation === "inspect") {
    only(request, ["operation", "frameUnitId", "sourceRevision"]);
    if (request.sourceRevision !== undefined) assertToken(request.sourceRevision, "source revision");
    return;
  }
  if (request.operation === "edit") {
    only(request, ["operation", "frameUnitId", "expectedRevision", "composition", "source"]);
    nonnegative(request.expectedRevision, "expected revision", true);
    if (request.composition === undefined && request.source === undefined) throw new Error("Framer: empty edit");
    if (request.composition !== undefined) validateFramerComposition(request.composition);
    if (request.source !== undefined) validateFramerSource(request.source);
    return;
  }
  assertToken(request.sourceRevision, "source revision");
  if (request.timeSeconds !== undefined) nonnegative(request.timeSeconds, "time");
  switch (request.operation) {
    case "preview":
      only(request, ["operation", "frameUnitId", "sourceRevision", "mode", "timeSeconds"]);
      member(request.mode, FRAMER_SERVICE_CAPABILITIES.preview, "preview mode");
      break;
    case "render":
      only(request, ["operation", "frameUnitId", "sourceRevision", "mode", "timeSeconds"]);
      member(request.mode, FRAMER_SERVICE_CAPABILITIES.render, "render mode");
      if (request.mode === "sequence" && request.timeSeconds !== undefined)
        throw new Error("Framer: sequence renders the timeline, not a single time");
      break;
    case "export":
      only(request, ["operation", "frameUnitId", "sourceRevision", "format", "rendered", "timeSeconds"]);
      member(request.format, FRAMER_SERVICE_CAPABILITIES.formats, "export format");
      if (request.rendered !== undefined) {
        artifactRef(record(request.rendered, "rendered artifact") as unknown as ArtifactRef);
        if (request.timeSeconds !== undefined) throw new Error("Framer: select an artifact or a time");
      }
      if ((request.format === "mp4" || request.format === "webm") && request.timeSeconds !== undefined)
        throw new Error("Framer: video export requires a timeline");
      break;
  }
}

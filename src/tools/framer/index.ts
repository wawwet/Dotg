/**
 * Framer: native source-first authoring tools, beside Image and Video.
 * Codraw owns production files and capture; the existing Library, Session and
 * Formation own identity, authorization and commits. No Board dependency.
 */
import type { CodrawProjects } from "../../codraw/project.js";
import type { Formation } from "../../formation/formation.js";
import { assertToken } from "../../meta/Contract.js";
import { FramerCapabilities, capabilityRequest } from "./caps.js";
export { isNetworkCapability, capabilityRequest, capabilityAccess } from "./caps.js";

export const FRAMER_SERVICE_CAPABILITIES = Object.freeze({
  kind: "framer" as const,
  operations: Object.freeze(["create", "inspect", "edit", "prepare", "publish"] as const),
  authoring: Object.freeze(["draw", "paint", "compose", "model", "animate", "effects"] as const),
  content: Object.freeze(["2d", "3d", "shader"] as const),
  // Source authoring targets, NOT installed/available renderers.
  runtimes: Object.freeze(["canvas2d", "p5", "three", "shader"] as const),
  production: Object.freeze({ still: "codraw-capture-via-authorized-shell", format: "png",
    interactive: "unavailable", video: "not-integrated" } as const),
  storage: "existing-library-and-synapse" as const,
});

export type FramerRuntime = typeof FRAMER_SERVICE_CAPABILITIES.runtimes[number];
export type FramerContent = typeof FRAMER_SERVICE_CAPABILITIES.content[number];
export interface FramerComposition {
  readonly width: number;
  readonly height: number;
  readonly contentKind: FramerContent;
  readonly timeline?: { readonly durationSeconds: number; readonly fps: number };
}
interface Target { readonly frameUnitId: string }
interface Version extends Target { readonly sourceRevision: string }
export type FramerRequest =
  | { readonly operation: "create"; readonly title: string; readonly composition: FramerComposition; readonly runtime: FramerRuntime; readonly sourceHtml: string }
  | (Target & { readonly operation: "inspect"; readonly sourceRevision?: string })
  | (Target & { readonly operation: "edit"; readonly expectedRevision: number; readonly composition?: FramerComposition; readonly runtime?: FramerRuntime; readonly sourceHtml?: string })
  | (Version & { readonly operation: "prepare"; readonly frame?: number })
  | (Version & { readonly operation: "publish"; readonly frame?: number });

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null))
    throw new Error("Framer: invalid object");
  return value as Record<string, unknown>;
}
function only(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error("Framer: unexpected field");
}
function member(value: unknown, values: readonly string[], label: string): void {
  if (typeof value !== "string" || !values.includes(value)) throw new Error("Framer: invalid " + label);
}
function integer(value: unknown, label: string, min: number, max: number): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error("Framer: invalid " + label);
}
function html(value: unknown): void {
  // Source is data, never evaluated by Framer or the privileged host.
  if (typeof value !== "string" || !value.trim() || value.includes("\0") ||
      Buffer.byteLength(value, "utf8") > 256 * 1024 || Buffer.from(value, "utf8").toString("utf8") !== value) throw new Error("Framer: invalid source HTML");
}
export function validateFramerComposition(input: unknown): asserts input is FramerComposition {
  const spec = record(input);
  only(spec, ["width", "height", "contentKind", "timeline"]);
  integer(spec.width, "width", 1, 8192);
  integer(spec.height, "height", 1, 8192);
  if (Number(spec.width) * Number(spec.height) > 33_554_432) throw new Error("Framer: pixel budget exceeded");
  member(spec.contentKind, FRAMER_SERVICE_CAPABILITIES.content, "content kind");
  if (spec.timeline !== undefined) {
    const time = record(spec.timeline);
    only(time, ["durationSeconds", "fps"]);
    if (typeof time.durationSeconds !== "number" || !Number.isFinite(time.durationSeconds) ||
        time.durationSeconds <= 0 || time.durationSeconds > 600) throw new Error("Framer: invalid duration");
    integer(time.fps, "fps", 1, 120);
    if (Math.round(time.durationSeconds * Number(time.fps)) < 1) throw new Error("Framer: empty timeline");
  }
}
export function validateFramerRequest(input: unknown): asserts input is FramerRequest {
  const r = record(input);
  member(r.operation, FRAMER_SERVICE_CAPABILITIES.operations, "operation");
  if (r.operation === "create") {
    only(r, ["operation", "title", "composition", "runtime", "sourceHtml"]);
    if (typeof r.title !== "string" || !r.title.trim() || r.title.length > 160 ||
        [...r.title].some(c => c.charCodeAt(0) < 32)) throw new Error("Framer: invalid title");
    validateFramerComposition(r.composition);
    member(r.runtime, FRAMER_SERVICE_CAPABILITIES.runtimes, "runtime");
    html(r.sourceHtml);
    return;
  }
  assertToken(r.frameUnitId, "frame Unit ID");
  if (r.operation === "edit") {
    only(r, ["operation", "frameUnitId", "expectedRevision", "composition", "runtime", "sourceHtml"]);
    integer(r.expectedRevision, "revision", 0, Number.MAX_SAFE_INTEGER);
    if (r.composition === undefined && r.runtime === undefined && r.sourceHtml === undefined)
      throw new Error("Framer: empty edit");
    if (r.composition !== undefined) validateFramerComposition(r.composition);
    if (r.runtime !== undefined) member(r.runtime, FRAMER_SERVICE_CAPABILITIES.runtimes, "runtime");
    if (r.sourceHtml !== undefined) html(r.sourceHtml);
    return;
  }
  only(r, r.operation === "inspect" ? ["operation", "frameUnitId", "sourceRevision"] :
    ["operation", "frameUnitId", "sourceRevision", "frame"]);
  if ((r.operation !== "inspect" || r.sourceRevision !== undefined) &&
      (typeof r.sourceRevision !== "string" || !/^[a-f0-9]{64}$/.test(r.sourceRevision)))
    throw new Error("Framer: invalid source revision");
  if (r.frame !== undefined) integer(r.frame, "frame", 0, 72_000);
}

/** Only the admitted host supplies the bot and conversation. */
export class Framer {
  constructor(private readonly codraw: CodrawProjects, private readonly formation: Formation,
    private readonly capabilities = new FramerCapabilities()) {}
  discover(group?: string) { return this.capabilities.discover(group); }
  async invoke(botId: string, conversationId: string, input: unknown) {
    const capability = capabilityRequest(input);
    if (capability) return this.capabilities.invoke(capability, { botId, conversationId, codraw: this.codraw });
    validateFramerRequest(input);
    return this.codraw.creative(botId, conversationId, input, this.formation, validateFramerRequest);
  }
}

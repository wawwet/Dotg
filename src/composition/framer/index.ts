/**
 * Framer: native source-first authoring tools, beside Image and Video.
 * Codraw owns production files and capture; the existing Library, Session and
 * CollabOperations own identity, authorization and commits. No Board dependency.
 */
import { CodrawRuntime, validateSourceInput, validateParameterPatch, type ParameterValues, type CodrawProjects, type SourceInput, type SearchFn } from "../../codraw/core/index.js";
import { validateOperations, type SourceOperation } from "../../codraw/core/operations.js";
import { validateSourcePatch, type SourcePatch } from "../../codraw/core/source.js";
import type { CollabOperations } from "../../collab/operations.js";
import { assertToken, type JsonValue } from "../../meta/Contract.js";
import { codrawKit } from "../../skills/codraw.js";
import { CAPS, UNINTEGRATED, type Capability, type Field, type Parameters } from "./caps.js";
import { mediaOperation } from "../media/work.js";

export const FRAMER_SERVICE_CAPABILITIES = Object.freeze({
  kind: "framer" as const,
  operations: Object.freeze(["create", "inspect", "edit", "preview", "publish"] as const),
  authoring: Object.freeze(["draw", "paint", "compose", "model", "animate", "effects"] as const),
  content: Object.freeze(["2d", "3d", "shader"] as const),
  // Source authoring targets, NOT installed/available renderers.
  runtimes: Object.freeze(["canvas2d", "p5", "three", "shader", "svg", "react"] as const),
  production: Object.freeze({ still: "client-reported-library-image", format: "png",
    interactive: "unavailable", preview: "browser-source", video: "client-reported-library-webm" } as const),
  workflowRead: "workflow" as const,
  storage: "existing-library-and-synapse" as const,
});

export type FramerRuntime = typeof FRAMER_SERVICE_CAPABILITIES.runtimes[number];
export type FramerContent = typeof FRAMER_SERVICE_CAPABILITIES.content[number];
export interface FramerComposition {
  readonly width: number;
  readonly height: number;
  readonly contentKind: FramerContent;
  readonly timeline?: {
    readonly durationSeconds: number;
    readonly fps: number
  };
}
interface Target {
  readonly frameUnitId: string
}

interface Version extends Target {
  readonly sourceRevision: string
}
export type FramerRequest =
  | ({
    readonly operation: "create";
    readonly title: string;
    readonly composition: FramerComposition;
    readonly runtime: FramerRuntime
  } & (
    {
      readonly sourceHtml: string;
      readonly source?: never
    } | {
      readonly source: SourceInput;
      readonly sourceHtml?: never
    }
  ))
  | (Target & {
    readonly operation: "inspect";
    readonly sourceRevision?: string
  })
  | (Target & {
    readonly operation: "edit";
    readonly expectedRevision: number;
    readonly restoreRevision?: string;
    readonly sourcePatch?: SourcePatch;
    readonly assetReferences?: readonly string[];
    readonly operations?: readonly SourceOperation[];
    readonly composition?: FramerComposition;
    readonly runtime?: FramerRuntime;
    readonly sourceHtml?: string;
    readonly source?: SourceInput;
    readonly parameterValues?: ParameterValues
  })
  | (Version & {
    readonly operation: "publish";
    readonly frame?: number;
    readonly outputUnitId: string;
    readonly format?: "png" | "webm"
  })
  | (Version & {
    readonly operation: "preview";
    readonly frame?: number;
    readonly parameterValues?: ParameterValues
  });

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
    only(r, ["operation", "title", "composition", "runtime", "sourceHtml", "source"]);
    if (typeof r.title !== "string" || !r.title.trim() || r.title.length > 160 ||
        [...r.title].some(c => c.charCodeAt(0) < 32)) throw new Error("Framer: invalid title");
    validateFramerComposition(r.composition);
    member(r.runtime, FRAMER_SERVICE_CAPABILITIES.runtimes, "runtime");
    if (r.source !== undefined) {
      if (r.sourceHtml !== undefined) throw new Error("Framer: choose source or sourceHtml");
      validateSourceInput(r.source, r.composition);
    } else html(r.sourceHtml);
    return;
  }
  assertToken(r.frameUnitId, "frame Unit ID");
  if (r.operation === "edit") {
    only(r, [
      "operation",
      "frameUnitId",
      "expectedRevision",
      "composition",
      "runtime",
      "sourceHtml",
      "source",
      "parameterValues",
      "restoreRevision",
      "assetReferences",
      "operations",
      "sourcePatch"
    ]);
    integer(r.expectedRevision, "revision", 0, Number.MAX_SAFE_INTEGER);
    if (r.restoreRevision !== undefined) {
      if (typeof r.restoreRevision !== "string" ||
          !/^[a-f0-9]{64}$/.test(r.restoreRevision) ||
          Object.keys(r).some(k => !["operation", "frameUnitId", "expectedRevision", "restoreRevision"].includes(k)))
        throw Error("Framer: restore requires an exact committed revision without other edits");
      return;
    }
    if (r.sourcePatch !== undefined) {
      only(r, ["operation", "frameUnitId", "expectedRevision", "sourcePatch"]);
      validateSourcePatch(r.sourcePatch);
      return;
    }
    if (r.parameterValues !== undefined || r.assetReferences !== undefined || r.operations !== undefined) {
      if (r.composition !== undefined || r.runtime !== undefined || r.sourceHtml !== undefined || r.source !== undefined)
        throw new Error("Framer: parameter or reference edit cannot include structural changes");
      if (r.parameterValues !== undefined)
        validateParameterPatch(r.parameterValues);
      if (r.assetReferences !== undefined) {
        if (!Array.isArray(r.assetReferences) ||
            r.assetReferences.length > 64 ||
            new Set(r.assetReferences).size !== r.assetReferences.length)
          throw Error("Framer: invalid asset references");
        for (const id of r.assetReferences)
          assertToken(id, "asset Unit ID");
      }
      if (r.operations !== undefined)
        validateOperations(r.operations);
      return;
    }
    if (r.composition === undefined && r.runtime === undefined && r.sourceHtml === undefined && r.source === undefined)
      throw new Error("Framer: empty edit");
    if (r.composition !== undefined) validateFramerComposition(r.composition);
    if (r.runtime !== undefined) member(r.runtime, FRAMER_SERVICE_CAPABILITIES.runtimes, "runtime");
    if (r.source !== undefined) {
      if (r.sourceHtml !== undefined) throw new Error("Framer: choose source or sourceHtml");
      validateSourceInput(r.source, r.composition);
    }
    if (r.sourceHtml !== undefined) html(r.sourceHtml);
    return;
  }
  only(r, r.operation === "inspect"
    ? ["operation", "frameUnitId", "sourceRevision"]
    : [
      "operation",
      "frameUnitId",
      "sourceRevision",
      "frame",
      ...(r.operation === "preview"
        ? ["parameterValues"]
        : r.operation === "publish"
          ? ["outputUnitId", "format"]
          : [])
    ]);
  if (r.operation === "publish") {
    assertToken(r.outputUnitId, "output Unit ID");
    if (r.format !== undefined)
      member(r.format, ["png", "webm"], "output format");
    if (r.format === "webm" && (r.frame ?? 0) !== 0)
      throw Error("Framer: video starts at frame zero");
  }
  if (r.operation === "preview" && r.parameterValues !== undefined)
    validateParameterPatch(r.parameterValues);
  if ((r.operation !== "inspect" || r.sourceRevision !== undefined) &&
      (typeof r.sourceRevision !== "string" || !/^[a-f0-9]{64}$/.test(r.sourceRevision)))
    throw new Error("Framer: invalid source revision");
  if (r.frame !== undefined) integer(r.frame, "frame", 0, 72_000);
}

function validate(fields: Readonly<Record<string, Field>>, raw: unknown): Parameters {
  const input = record(raw === undefined ? {} : raw);
  const result: Record<string, JsonValue> = Object.create(null);
  for (const key of Object.keys(input)) if (!Object.hasOwn(fields, key))
    throw new Error("Framer: unknown parameter " + key);
  for (const [key, field] of Object.entries(fields)) {
    const v = input[key];
    if (v === undefined) {
      if (field.required)
        throw new Error("Framer: missing " + key);
      continue;
    }
    if (field.type === "array") {
      if (!Array.isArray(v) || v.length < (field.min ?? 0) || v.length > (field.max ?? 16) || !field.items)
        throw new Error("Framer: invalid " + key);
      result[key] = v.map(item => validate(field.items!, item));
      continue;
    }
    if (typeof v !== field.type) throw new Error("Framer: invalid " + key);
    if (typeof v === "string" && (!v.trim() || v.length > (field.maxLength ?? 2000) ||
      /[\x00-\x1f]/.test(v) || (field.choices && !field.choices.includes(v)))) throw new Error("Framer: invalid " + key);
    if (typeof v === "number" && (!Number.isFinite(v) || (field.min !== undefined && v < field.min) ||
      (field.max !== undefined && v > field.max) || (field.integer && !Number.isSafeInteger(v))))
      throw new Error("Framer: invalid " + key);
    result[key] = v as string | number | boolean;
  }
  return Object.freeze(result);
}
export type FramerCapabilityRequest =
  | { operation: "discover"; group?: string }
  | { operation: "describe"; capabilityId: string }
  | { operation: "use"; capabilityId: string; parameters?: unknown };
export function capabilityRequest(input: unknown): FramerCapabilityRequest | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const op = (input as Record<string, unknown>).operation;
  if (op !== "discover" && op !== "describe" && op !== "use") return;
  const v = record(input);
  const keys = op === "discover" ? ["operation", "group"] :
    op === "describe" ? ["operation", "capabilityId"] : ["operation", "capabilityId", "parameters"];
  if (Object.keys(v).some(k => !keys.includes(k))) throw new Error("Framer: unexpected capability field");
  if (op === "discover") {
    if (v.group !== undefined && (typeof v.group !== "string" || v.group.length > 40))
      throw new Error("Framer: invalid group");
  } else if (typeof v.capabilityId !== "string" || v.capabilityId.length > 80) {
    throw new Error("Framer: invalid capability ID");
  }
  return v as unknown as FramerCapabilityRequest;
}
export function capabilityAccess(input: unknown): "read" | "write" | "network" {
  const r = capabilityRequest(input);
  return r?.operation === "use" ? (CAPS.find(c => c.id === r.capabilityId)?.access ?? "read") : "read";
}
export function isNetworkCapability(input: unknown): boolean {
  return capabilityAccess(input) === "network";
}

type Scope = {
  botId: string;
  conversationId: string;
  codraw: CodrawProjects
};

export class FramerCapabilities {
  private readonly runtime: CodrawRuntime;

  constructor(kit: () => string = codrawKit, search?: SearchFn) {
    this.runtime = new CodrawRuntime(kit, search);
  }

  private view(cap: Capability, probes = {
    python: () => this.runtime.interpreter(),
    media: () => this.runtime.ffmpegAvailable(),
  }) {
    const installed = cap.source.every(file => this.runtime.sourceExists(file));
    const missing = installed && cap.requires?.includes("python3") && cap.mode === "direct" && !probes.python();
    const missingMedia = installed && !missing && cap.mode === "direct" &&
      (cap.requires?.includes("ffmpeg") || cap.requires?.includes("ffprobe")) && !probes.media();
    const availability = !installed ? "missing-source" : cap.mode === "pending" ? "not-integrated" :
      missing ? "missing-python" : missingMedia ? "missing-ffmpeg" :
      cap.mode === "authoring" ? "authoring" : cap.run ? "available" : "not-integrated";
    const { run: _run, ...description } = cap;
    return { ...structuredClone(description), availability, executable: availability === "available",
      selectable: availability === "available" || availability === "authoring" };
  }
  discover(group?: string) {
    const matches = (c: Capability) => !group || c.group === group;
    // Share probes only within this discovery call, never across requests.
    let python: string | undefined | null = null;
    let media: boolean | undefined;
    const probes = {
      python: () => {
        if (python === null) python = this.runtime.interpreter();
        return python;
      },
      media: () => media ??= this.runtime.ffmpegAvailable(),
    };
    return { capabilities: CAPS.filter(matches).map(c => this.view(c, probes)),
      unintegrated: UNINTEGRATED.filter(matches).map(c => this.view(c, probes)) };
  }
  async invoke(request: FramerCapabilityRequest, scope?: Scope) {
    if (request.operation === "discover") return this.discover(request.group);
    const cap = CAPS.find(c => c.id === request.capabilityId) ?? UNINTEGRATED.find(c => c.id === request.capabilityId);
    if (!cap) throw new Error("Framer: unknown capability");
    const definition = this.view(cap);
    if (request.operation === "describe") return definition;
    const p = validate(cap.parameters, request.parameters);
    if (!definition.selectable) throw new Error("Framer: capability " + definition.availability);
    if (cap.mode === "authoring") {
      const references = cap.source.filter(file => file.startsWith("references/") && file.endsWith(".md"))
        .map(file => ({ source: file, guidance: this.runtime.read(file, 64 * 1024) }));
      return { kind: "authoring-selection", capabilityId: cap.id, parameters: p, source: cap.source, references,
        applied: false, note: "Use the original Codraw guidance in the scene and commit through Framer.edit. No scene has changed." };
    }
    if (!cap.run) throw new Error("Framer: no execution handler");
    return cap.run({
      catalog: (file, key, params) => this.runtime.catalog(file, key, params),
      style: id => this.runtime.style(id),
      audioSearch: (kind, query, limit) => this.runtime.audioSearch(kind, query, limit),
      media: (operation, params) => {
        const python = this.runtime.interpreter();
        if (!scope || !python) throw new Error("Framer: owned session required");
        return scope.codraw.media(scope.botId, scope.conversationId, operation, params, python);
      },
    }, p);
  }
}

/** Only the admitted host supplies the bot and conversation. */
export class Framer {
  constructor(private readonly codraw: CodrawProjects, private readonly operations: CollabOperations,
    private readonly capabilities = new FramerCapabilities()) {}
  discover(group?: string) {
    return this.capabilities.discover(group);
  }
  async invoke(botId: string, conversationId: string, input: unknown) {
    if (input && typeof input === "object" && (input as { operation?: unknown }).operation === "workflow") {
      const r = record(input);
      only(r, ["operation", "workflowQuery"]);
      return this.codraw.queryWorkflow(
        botId,
        conversationId,
        r.workflowQuery,
        this.operations,
        validateFramerRequest,
        mediaOperation
      );
    }
    const capability = capabilityRequest(input);
    if (capability) return this.capabilities.invoke(capability, { botId, conversationId, codraw: this.codraw });
    validateFramerRequest(input);
    return this.codraw.creative(botId, conversationId, input, this.operations, validateFramerRequest, mediaOperation);
  }
}

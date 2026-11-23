/**
 * Discover and activate tools for session assets without creating a second tool
 * catalog, renderer, graph or persistence store. Tool owners supply adapters;
 * Meta/Library/Synapse/Session remain the authority for actual resources.
 *
 * The trusted host supplies botId after admission. A browser/agent must not
 * choose another bot's identity; every operation re-resolves the real owner.
 */
import type { Session } from "../session/session.js";
import type { Library } from "../library/Library.js";
import type { Asset } from "../library/Asset.js";
import type { Synapse } from "../synapse/Synapse.js";
import { synapseActor } from "../synapse/Integration.js";
import { assertToken } from "../meta/Contract.js";
import type { ToolCategory } from "../tools/apps/types.js";

/** Capability IDs and runtime IDs are tokens, not executable module paths. */
export interface FrameTool {
  readonly id: string;
  readonly version: number;
  /** Owner-supplied definition hash (MCP tools already expose this). */
  readonly hash?: string;
  /** Operations this tool knows how to perform. */
  readonly capabilities: readonly string[];
  /** Content kinds it accepts, not necessarily the Library asset's outer kind 'frame'. */
  readonly accepts: readonly string[];
  readonly runtime: string;
  readonly category: ToolCategory;
  readonly inputSchema: unknown;
}

export interface FrameTarget {
  readonly asset: Asset;
  readonly contentKind: string;
}

/** One per session asset/tool invocation; the owner may share heavy runtime code. */
export interface FrameRuntime {
  invoke(capability: string, input: unknown): Promise<unknown>;
  release(): Promise<void>;
}

/** Adapters to existing tool owners, not a new registry or a second tool service. */
export interface FrameToolSource {
  /** Descriptors only. Discovery must never load or execute a runtime. */
  list(target: FrameTarget): readonly FrameTool[];
  /** Check the target environment without loading the runtime. */
  supports(target: FrameTarget, tool: FrameTool): boolean;
  /** Host authorization per operation; a declared capability is NOT permission. */
  allow(target: FrameTarget, tool: FrameTool, capability: string): boolean;
  /** Tool owner loads the implementation only when requested. */
  mount(target: FrameTarget, tool: FrameTool): Promise<FrameRuntime>;
  /** The owner enforces the tool's inputSchema before any invoke. */
  validate(target: FrameTarget, tool: FrameTool, capability: string, input: unknown): Promise<void> | void;
}

export interface FrameScope {
  readonly botId: string;
  readonly conversationId: string;
  readonly assetUnitId: string;
}
export interface FrameRequest extends FrameScope {
  readonly capability: string;
  /** Required only when multiple tools provide the same capability. */
  readonly toolId?: string;
}
export interface FrameToolView {
  readonly id: string;
  readonly version: number;
  readonly runtime: string;
  readonly category: ToolCategory;
  readonly inputSchema: unknown;
  readonly capabilities: readonly string[];
  readonly status: "available" | "active" | "unavailable";
}
export interface FrameDescription {
  readonly assetUnitId: string;
  readonly contentKind: string;
  readonly tools: readonly FrameToolView[];
}
export interface FramePlan {
  readonly target: FrameTarget;
  readonly tool: FrameTool;
  readonly capability: string;
}

type Live = {
  readonly scope: FrameScope;
  readonly toolId: string;
  readonly signature: string;
  readonly runtime: Promise<FrameRuntime>;
  ready: boolean;
  closing?: Promise<void>;
};

const CATEGORY = new Set<ToolCategory>(["read", "write", "delete", "send"]);
function checkTool(tool: FrameTool): void {
  assertToken(tool.id, "frame tool ID");
  assertToken(tool.runtime, "frame tool runtime");
  if (tool.hash !== undefined) assertToken(tool.hash, "frame tool definition hash");
  if (!Number.isSafeInteger(tool.version) || tool.version < 1 ||
      !CATEGORY.has(tool.category) || !Array.isArray(tool.capabilities) ||
      tool.capabilities.length < 1 || tool.capabilities.length > 64 ||
      !Array.isArray(tool.accepts) || tool.accepts.length < 1 || tool.accepts.length > 64) {
    throw new Error("Frames: invalid tool descriptor");
  }
  for (const token of [...tool.capabilities, ...tool.accepts]) assertToken(token, "frame tool capability or kind");
  if (new Set(tool.capabilities).size !== tool.capabilities.length ||
      new Set(tool.accepts).size !== tool.accepts.length) throw new Error("Frames: duplicate tool capability or kind");
}

function contentKind(asset: Asset): string {
  // Library owns the content description. Unknown or malformed subtypes do not
  // acquire special tools implicitly (e.g. 'frame' can host '2d' or '3d').
  const declared = asset.kind === "frame" ? asset.properties.contentKind : undefined;
  if (declared === undefined) return asset.kind;
  assertToken(declared, "frame content kind");
  return declared;
}

function signature(target: FrameTarget, tool: FrameTool): string {
  return JSON.stringify([
    target.asset.unitId, target.asset.revision ?? target.asset.modifiedAt,
    target.contentKind, tool.id, tool.version, tool.hash, tool.runtime,
  ]);
}

/**
 * Compose existing tool-owner adapters without creating a registry, permissions
 * service, renderer or storage. Each call asks the owners again; duplicate IDs
 * remain rejected by Frames.tools(). The tool owner alone handles its runtime.
 */
export function frameToolSources(...sources: readonly FrameToolSource[]): FrameToolSource {
  const owner = (target: FrameTarget, tool: FrameTool): FrameToolSource => {
    const matches = sources.filter(source => source.list(target).some(item => item.id === tool.id));
    if (matches.length !== 1) throw new Error("Frames: unavailable or ambiguous tool owner");
    return matches[0]!;
  };
  return {
    list: target => Object.freeze(sources.flatMap(source => [...source.list(target)])),
    supports: (target, tool) => owner(target, tool).supports(target, tool),
    allow: (target, tool, capability) => owner(target, tool).allow(target, tool, capability),
    validate: (target, tool, capability, input) => owner(target, tool).validate(target, tool, capability, input),
    mount: (target, tool) => owner(target, tool).mount(target, tool),
  };
}

/** No module-global registry: this coordinator owns only transient mounts. */
export class Frames {
  private readonly active = new Map<string, Live>();

  constructor(
    private readonly session: Session,
    private readonly library: Library,
    private readonly synapse: Synapse,
    private readonly source: FrameToolSource,
  ) {}

  private key(scope: FrameScope, toolId: string): string {
    return JSON.stringify([scope.botId, scope.conversationId, scope.assetUnitId, toolId]);
  }

  private target(scope: FrameScope): FrameTarget {
    // Only Session-linked, owner-authorized resources may be activated.
    const linked = this.session.resources(scope.botId, scope.conversationId, 100)
      .some(resource => resource.unitId === scope.assetUnitId);
    if (!linked) throw new Error("Frames: asset is not attached to this session");
    const actor = synapseActor(scope.botId);
    this.synapse.resolve({ unitId: scope.assetUnitId, label: "asset" }, actor);
    const asset = this.library.assetForUnit(scope.botId, scope.assetUnitId);
    if (!asset || asset.unitId !== scope.assetUnitId) throw new Error("Frames: unavailable asset");
    return Object.freeze({ asset, contentKind: contentKind(asset) });
  }

  private tools(target: FrameTarget): readonly FrameTool[] {
    const tools = this.source.list(target);
    if (!Array.isArray(tools) || tools.length > 512) throw new Error("Frames: invalid tool discovery");
    const seen = new Set<string>();
    for (const tool of tools) {
      checkTool(tool);
      if (seen.has(tool.id)) throw new Error("Frames: ambiguous tool ID");
      seen.add(tool.id);
    }
    return tools;
  }

  /** No side effects: same snapshot is used for UI and agent discovery. */
  describe(scope: FrameScope): FrameDescription {
    const target = this.target(scope);
    const tools: FrameToolView[] = [];
    for (const tool of this.tools(target)) {
      if (!tool.accepts.includes(target.contentKind)) continue;
      // The owner advertises capabilities; the asset describes its content.
      // Asset.capabilities is not an exhaustive allowlist or an access grant.
      const capabilities = tool.capabilities.filter(capability =>
        this.source.allow(target, tool, capability));
      if (!capabilities.length) continue;
      const supported = this.source.supports(target, tool);
      const live = this.active.get(this.key(scope, tool.id));
      const active = supported && live !== undefined && live.ready && !live.closing &&
        live.signature === signature(target, tool);
      tools.push(Object.freeze({
        id: tool.id, version: tool.version, runtime: tool.runtime,
        category: tool.category, inputSchema: tool.inputSchema,
        capabilities: Object.freeze(capabilities),
        status: !supported ? "unavailable" : active ? "active" : "available",
      }));
    }
    return Object.freeze({ assetUnitId: target.asset.unitId, contentKind: target.contentKind,
      tools: Object.freeze(tools) });
  }

  /** Re-resolve all permissions and runtime support, including on invocation. */
  resolve(request: FrameRequest): FramePlan {
    assertToken(request.capability, "frame capability");
    if (request.toolId !== undefined) assertToken(request.toolId, "frame tool ID");
    const target = this.target(request);
    const matches = this.tools(target).filter(tool =>
      (request.toolId === undefined || tool.id === request.toolId) &&
      tool.accepts.includes(target.contentKind) &&
      tool.capabilities.includes(request.capability) &&
      this.source.supports(target, tool) &&
      this.source.allow(target, tool, request.capability));
    if (!matches.length) throw new Error("Frames: unavailable or unauthorized capability");
    if (matches.length > 1) throw new Error("Frames: ambiguous capability; specify toolId");
    return Object.freeze({ target, tool: matches[0]!, capability: request.capability });
  }

  private async discard(key: string, live: Live): Promise<void> {
    if (this.active.get(key) === live) this.active.delete(key);
    live.closing ??= live.runtime.then(runtime => runtime.release(), () => {});
    await live.closing;
  }

  /** Lazy, per-session asset activation. The tool owner is the real runtime host. */
  async activate(request: FrameRequest): Promise<void> {
    const plan = this.resolve(request);
    const key = this.key(request, plan.tool.id);
    const expected = signature(plan.target, plan.tool);
    const previous = this.active.get(key);
    if (previous && previous.signature !== expected) await this.discard(key, previous);
    const current = this.active.get(key);
    const live: Live = current ?? {
      scope: { botId: request.botId, conversationId: request.conversationId, assetUnitId: request.assetUnitId },
      toolId: plan.tool.id, signature: expected, ready: false,
      runtime: Promise.resolve().then(() => this.source.mount(plan.target, plan.tool)),
    };
    if (!current) this.active.set(key, live);
    try {
      await live.runtime;
      const fresh = this.resolve(request);
      if (this.active.get(key) !== live || live.closing ||
          signature(fresh.target, fresh.tool) !== expected) {
        throw new Error("Frames: activation invalidated");
      }
      live.ready = true;
    } catch (error) {
      await this.discard(key, live);
      throw error;
    }
  }

  /** Validate before mounting; recheck after async work to prevent stale grants. */
  async invoke(request: FrameRequest, input: unknown): Promise<unknown> {
    const checked = this.resolve(request);
    await this.source.validate(checked.target, checked.tool, checked.capability, input);
    const validated = this.resolve(request);
    if (signature(checked.target, checked.tool) !== signature(validated.target, validated.tool))
      throw new Error("Frames: tool changed during validation");
    await this.activate(request);
    const plan = this.resolve(request);
    const key = this.key(request, plan.tool.id);
    const live = this.active.get(key);
    if (!live || live.signature !== signature(validated.target, validated.tool) ||
        live.signature !== signature(plan.target, plan.tool) || live.closing || !live.ready)
      throw new Error("Frames: inactive or stale tool");
    return (await live.runtime).invoke(request.capability, input);
  }

  /** Release only transient runtime mounts; never delete the original asset. */
  async release(scope: FrameScope, toolId?: string): Promise<void> {
    if (toolId !== undefined) assertToken(toolId, "frame tool ID");
    const affected = [...this.active.entries()].filter(([, live]) =>
      live.scope.botId === scope.botId &&
      live.scope.conversationId === scope.conversationId &&
      live.scope.assetUnitId === scope.assetUnitId &&
      (toolId === undefined || toolId === live.toolId));
    await Promise.all(affected.map(([key, live]) => this.discard(key, live)));
  }
}

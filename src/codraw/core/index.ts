/**
 * Codraw production-project owner adapter. No second project database/graph:
 * project identity is a Library asset, files are in the owning bot workspace,
 * and the current work scope is the existing Session/Synapse graph.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Library } from "../../library/Library.js";
import type { Asset } from "../../library/Asset.js";
import type { Session } from "../../session/session.js";
import { codrawKit } from "../../skills/codraw.js";
import type { FramerRequest } from "../../composition/framer/index.js";
import type { CollabOperations } from "../../collab/operations.js";
import type { JsonValue } from "../../meta/Contract.js";
import { synapseActor, userActor } from "../../synapse/Integration.js";
import { effectiveParameterValues, sourceStore, normalizeSource, sourceDigest, applySourcePatch, sourceMediaInputs, type SourcePatch, type CreativeData } from "./source.js";
import { capturedOutput, sourceResponse, browserPreview } from "./output.js";
import { processMedia } from "./media.js";
import { scaffoldProduction } from "./runtime.js";
import { workIdentity, type MediaOperationReader } from "../../session/resources.js";
import { projectWork } from "../../session/projection.js";
import { parseAgentQuery, runAgentQuery } from "./query.js";

export interface CodrawProject {
  readonly project: Asset;
  readonly sourceUnitId: string;
  readonly stateUnitId: string;
  readonly path: string;
  readonly mode: "quick" | "film";
  readonly sessionId: string;
}

export interface CreateCodrawProject {
  readonly botId: string;
  readonly conversationId: string;
  readonly title: string;
  readonly mode: "quick" | "film";
}

/** Existing project owner context; no additional store or registration. */
export interface CodrawOwner {
  readonly session: Session;
  readonly library: Library;
  readonly workspace: (botId: string) => string;
  readonly kit: () => string;
  allocate(botId: string, conversationId: string): {
    scope: ReturnType<Session["current"]>;
    ownedRoot: string;
    relative: string;
    target: string;
  };
}


/** A thin adapter around the original Python kit's Dotg-only scaffold mode. */
export class CodrawProjects {
  constructor(
    private readonly session: Session,
    private readonly library: Library,
    private readonly workspace: (botId: string) => string,
    private readonly kit: () => string = () => codrawKit(),
  ) {}

  async create(input: CreateCodrawProject): Promise<CodrawProject> {
    const { botId, conversationId, mode } = input;
    const title = input.title?.trim();
    if (!title || title.length > 160 || [...title].some(c => c.charCodeAt(0) < 32))
      throw new Error("Codraw: invalid title");
    if (mode !== "quick" && mode !== "film") throw new Error("Codraw: invalid production mode");

    const { scope, ownedRoot, relative, target } = this.allocate(botId, conversationId);

    const result = await scaffoldProduction(this.kit(),target,ownedRoot,title,mode);
    // Register actual owned files only; preserve them if indexing fails.
    const sourcePath = relative + "/" + result.source;
    const statePath = relative + "/" + result.state;
    const source = this.library.index(sourcePath, botId);
    const state = this.library.index(statePath, botId);
    if (!source || !state) throw new Error("Codraw: production files could not be indexed");
    const project = this.library.createAsset(botId, {
      name: title, kind: "scene",
      properties: { engine: "codraw", mode, projectPath: relative,
        sourcePath, statePath },
      sourceUnitId: source.unitId,
    });
    this.session.attach(botId, conversationId, { unitId: project.unitId, label: title });
    this.session.attach(botId, conversationId, { unitId: source.unitId, label: result.source });
    this.session.attach(botId, conversationId, { unitId: state.unitId, label: result.state });

    // The project belongs to Library and is attached to the canonical Session.
    // It does not create a second spatial placement or board graph.
    return Object.freeze({
      project, sourceUnitId: source.unitId, stateUnitId: state.unitId,
      path: relative, mode, sessionId: scope.id,
    });
  }
  /** Shared allocator; creative scenes do not scaffold an unrelated film. */
  private allocate(botId: string, conversationId: string) {
    // Conversation must actually belong to this bot. DSH session IDs and
    // caller-supplied work scope IDs are not trusted as authorization tokens.
    const scope = this.session.current(botId, conversationId);
    const workspace = this.workspace(botId);
    fs.mkdirSync(workspace, { recursive: true, mode: 0o700 });
    const ownedRoot = fs.realpathSync(workspace);
    const relative = path.posix.join("codraw", scope.id.slice(2), randomUUID());
    const parent = path.join(ownedRoot, "codraw", scope.id.slice(2));
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    const actualParent = fs.realpathSync(parent);
    if (!actualParent.startsWith(ownedRoot + path.sep))
      throw new Error("Codraw: unsafe project parent");
    const target = path.join(actualParent, path.basename(relative));
    if (fs.existsSync(target)) throw new Error("Codraw: project already exists");
    return { scope, ownedRoot, relative, target };
  }

  private get owner(): CodrawOwner {
    return { session: this.session, library: this.library, workspace: this.workspace,
      kit: this.kit, allocate: (botId, conversationId) => this.allocate(botId, conversationId) };
  }

  creative(botId: string, conversationId: string, request: FramerRequest,
    operations: CollabOperations, validate: (input: unknown) => void, readMedia?:MediaOperationReader) {
    return creative(this.owner, botId, conversationId, request, operations, validate, readMedia);
  }

  /** The existing Framer owner admits both work-only and committed-source reads. */
  async queryWorkflow(botId:string,conversationId:string,input:unknown,operations:CollabOperations,validate:(input:unknown)=>void,readMedia?:MediaOperationReader){
    const query=parseAgentQuery(input),scope=this.session.current(botId,conversationId);
    if(query.workId!==undefined&&query.workId!==scope.id)throw Error("Workflow: changed; refresh overview");
    if(!query.frameUnitId){
      const title=this.session.currentTitle(botId,conversationId);
      const view=projectWork(workIdentity(this.session,this.library,botId,conversationId,scope.id,title,this.workspace,readMedia));
      return runAgentQuery(query,view);
    }
    const result=await this.creative(botId,conversationId,{operation:"inspect",frameUnitId:query.frameUnitId},operations,validate,readMedia);
    if(!("workflow" in result)||!result.workflow||result.workflow.workId!==scope.id||this.session.current(botId,conversationId).id!==scope.id)
      throw Error("Workflow: changed; refresh overview");
    const view={...result.workflow,workId:scope.id,revision:result.revision,currentSourceRevision:result.currentSourceRevision};
    return runAgentQuery(query,view,(file,digest)=>{
      const content=result.source?result.source.files.find(f=>f.path===file)?.content:file===result.definition.entry?result.sourceHtml:undefined;
      if(content===undefined||sourceDigest(content)!==digest)throw Error("Workflow: source member integrity failure");
      return content;
    });
  }

  media(botId: string, conversationId: string, operation: "measure" | "beats" | "mix" | "master",
    params: Readonly<Record<string, JsonValue>>, python: string) {
    return processMedia(this.owner, botId, conversationId, operation, params, python);
  }
}

/** Adopt only an actual completed media output from this work. Generation and
 * approval stay with Media; this commit never calls a provider. Canonical links
 * are read, not fabricated, and the previous Source retains its references. */
function verifyMediaOutputs(
  owner: CodrawOwner,
  botId: string,
  conversationId: string,
  workId: string,
  declared: readonly string[],
  patch: SourcePatch,
  readMedia?: MediaOperationReader
) {
  const actor = synapseActor(botId);

  for (const item of patch.mediaOutputs ?? []) {
    const { operationUnitId, outputUnitId } = item;
    const inputUnitIds = sourceMediaInputs(item);
    const ids = [operationUnitId, outputUnitId, ...inputUnitIds];

    if (!inputUnitIds.every(id => declared.includes(id)) ||
        !ids.every(id => owner.session.hasResource(botId, conversationId, id)))
      throw Error("Framer: unavailable media output or source input");

    const operation = owner.session.synapse.resolve({
      unitId: operationUnitId,
      label: "Media operation"
    }, actor);
    const receipt = operation.resource.owner === "media"
      ? readMedia?.(owner.workspace, operation.resource.entityId, botId, {
          conversationId,
          workId
        })
      : undefined;

    const output = owner.library.assetForUnit(outputUnitId);
    if (receipt?.status !== "done" ||
        output?.storage !== "file" ||
        output.kind !== receipt.kind ||
        !owner.library.resolve(output.path, botId))
      throw Error("Framer: completed media output required");

    for (const inputUnitId of inputUnitIds) {
      const input = owner.library.assetForUnit(inputUnitId);
      if (input?.storage !== "file" ||
          !["image", "video", "audio"].includes(input.kind) ||
          !owner.library.resolve(input.path, botId))
        throw Error("Framer: completed media output required");
    }

    const links = owner.session.synapse.linksAmong(ids, actor, 2048);
    if (!links.some(link =>
          link.from === operationUnitId &&
          link.to === outputUnitId &&
          link.relation === "produces"
        ) ||
        !inputUnitIds.every(id => links.some(link =>
          link.from === operationUnitId &&
          link.to === id &&
          link.relation === "uses"
        )))
      throw Error("Framer: media output lineage is unavailable");
  }
}

async function creative(owner: CodrawOwner, botId: string, conversationId: string,
  request: FramerRequest, operations: CollabOperations, validate: (input: unknown) => void, readMedia?:MediaOperationReader) {
  const scope = owner.session.current(botId, conversationId);
  const store = sourceStore(owner, botId, conversationId, validate);
  const { save, open } = store;
  const response = (asset: Asset, data: CreativeData, revision = data.sourceRevision) =>
    sourceResponse(owner, botId, conversationId, store, asset, data, revision, readMedia);
  const update = async (asset: Asset, data: CreativeData, expectedRevision: number) => {
    // The bot's right to edit was already verified by creative() through
    // Session.hasResource: the asset is attached to this bot's active work.
    // The commit itself runs as the trusted host (user actor) because the
    // asset is user-owned in the general Library. CollabOperations still binds the
    // plan to that one actor within apply(), so a foreign plan cannot commit.
    await operations.apply({ targetUnitId: asset.unitId, kind: "asset.update", expectedRevision,
      input: { patch: { properties: data as unknown as JsonValue } } }, userActor());
    const fresh = owner.library.getAsset(asset.id);
    if (!fresh) throw new Error("Framer: committed asset unavailable");
    return fresh;
  };

  if (request.operation === "create") {
    const snapshot = request.source !== undefined ? store.bundle(request.composition, request.runtime, request.source) :
      normalizeSource(request.composition, request.runtime, request.sourceHtml!);
    const { relative, target } = owner.allocate(botId, conversationId);
    // Shared allocator verifies owner root; use exclusive creation.
    fs.mkdirSync(target, { mode: 0o700 });
    const initial = save(relative, snapshot);
    const data: CreativeData = { engine: "codraw", mode: "creative", projectPath: relative,
      sourceRevision: initial.revision, revisions: [initial.revision], outputs: [] };
    const asset = owner.library.createAsset(botId, { name: request.title.trim(), kind: "scene",
      properties: data as unknown as Readonly<Record<string, JsonValue>> });
    owner.session.attach(botId, conversationId, { unitId: asset.unitId, label: asset.name });
    return response(asset, data);
  }

  const asset = owner.library.assetForUnit(request.frameUnitId);
  const data = asset?.properties as unknown as CreativeData | undefined;
  const prefix = "codraw/" + scope.id.slice(2) + "/";
  if (!asset || asset.storage !== "meta" || asset.kind !== "scene" || asset.revision === undefined ||
      !data || data.engine !== "codraw" || data.mode !== "creative" ||
      typeof data.projectPath !== "string" || !data.projectPath.startsWith(prefix) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(data.projectPath.slice(prefix.length)) ||
      !Array.isArray(data.revisions) || !data.revisions.every(r => typeof r === "string" && /^[a-f0-9]{64}$/.test(r)) ||
      !data.revisions.includes(data.sourceRevision) || !Array.isArray(data.outputs) ||
      !owner.session.hasResource(botId, conversationId, asset.unitId))
    throw new Error("Framer: unavailable or unauthorized creative scene");

  if (request.operation === "inspect") return response(asset, data, request.sourceRevision);
  if (request.operation === "edit") {
    if (asset.revision !== request.expectedRevision) throw new Error("Framer: stale revision");
    if(request.sourcePatch&&(request.sourcePatch.workId!==scope.id||request.sourcePatch.sourceRevision!==data.sourceRevision))throw Error("Framer: stale source patch revision");
    if(request.restoreRevision!==undefined){
      // Verify immutable members and current asset access before the existing CollabOperations commit.
      open(data,request.restoreRevision);
      if(request.restoreRevision===data.sourceRevision)return response(asset,data);
      const restored={...data,sourceRevision:request.restoreRevision};
      return response(await update(asset,restored,request.expectedRevision),restored);
    }
    const prior = open(data, data.sourceRevision);
    const composition = request.composition ?? prior.composition, runtime = request.runtime ?? prior.runtime;
    // A legacy HTML edit changes only the entry of an existing bundle; it
    // cannot silently drop sibling files, metadata or effective parameters.
    const patch=request.parameterValues!==undefined||request.assetReferences!==undefined||request.operations!==undefined;
    if (patch && !prior.source)
      throw new Error("Framer: parameter or reference edit requires a structured Source");
    const targeted=request.sourcePatch;
    if(targeted&&!prior.source)throw Error("Framer: source patch requires a structured Source");
    if(targeted)verifyMediaOutputs(owner,botId,conversationId,scope.id,prior.definition.assets??[],targeted,readMedia);
    const input = targeted&&prior.source?applySourcePatch(prior.source,targeted):patch && prior.source ?
      { ...prior.source,
        ...(request.parameterValues!==undefined?{values:effectiveParameterValues(prior.definition,request.parameterValues)}:{}),
        ...(request.assetReferences!==undefined?{assets:request.assetReferences}:{}),
        ...(request.operations!==undefined?{operations:request.operations}:{}) } :
      request.source ?? (prior.source && { ...prior.source,
      files: prior.source.files.map(f => f.path === prior.source!.entry && request.sourceHtml !== undefined
        ? { ...f, content:request.sourceHtml } : f) });
    const snapshot = input ? store.bundle(composition,runtime,input) :
      normalizeSource(composition,runtime,request.sourceHtml ?? prior.sourceHtml);
    const next = save(data.projectPath,snapshot);
    if (next.revision === data.sourceRevision) return response(asset, data);
    const revisions = data.revisions.includes(next.revision) ? data.revisions : [...data.revisions, next.revision];
    if (revisions.length > 128) throw new Error("Framer: revision limit reached");
    const changed = { ...data, sourceRevision: next.revision, revisions };
    return response(await update(asset, changed, request.expectedRevision), changed);
  }

  if (request.operation==="preview") return browserPreview(owner,botId,conversationId,store,data,request);
  return capturedOutput(owner, botId, conversationId, store, asset, data, request, update);
}

export { CodrawRuntime, type RuntimeOperation, type SearchFn } from "./runtime.js";
export { validateSourceDefinition, validateSourceInput, validateParameterPatch, sourceMemberPath, type ParameterValues, type SourceInput, type SourceDefinition, type SourceFile, type SourceParameter, type SourceValue } from "./source.js";

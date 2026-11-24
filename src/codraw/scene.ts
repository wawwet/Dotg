/** Source revisions and captured stills. No runtime execution in the host. */
import fs from "node:fs";
import type { Asset } from "../library/Asset.js";
import type { Formation } from "../formation/formation.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { JsonValue } from "../meta/Contract.js";
import { synapseActor } from "../synapse/Integration.js";
import type { CodrawOwner } from "./project.js";
import { sourceStore, normalizeSource, type CreativeData } from "./source.js";
import { capturedOutput, sourceResponse } from "./output.js";

export async function creative(owner: CodrawOwner, botId: string, conversationId: string,
  request: FramerRequest, formation: Formation, validate: (input: unknown) => void) {
  const scope = owner.session.current(botId, conversationId);
  const store = sourceStore(owner, botId, conversationId, validate);
  const { save, open } = store;
  const response = (asset: Asset, data: CreativeData, revision = data.sourceRevision) =>
    sourceResponse(owner, botId, store, asset, data, revision);
  const update = async (asset: Asset, data: CreativeData, expectedRevision: number) => {
    await formation.apply({ targetUnitId: asset.unitId, kind: "asset.update", expectedRevision,
      input: { patch: { properties: data as unknown as JsonValue } } }, synapseActor(botId));
    const fresh = owner.library.getAsset(asset.id, botId);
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

  const asset = owner.library.assetForUnit(botId, request.frameUnitId);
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
    const prior = open(data, data.sourceRevision);
    const composition = request.composition ?? prior.composition, runtime = request.runtime ?? prior.runtime;
    // A legacy HTML edit changes only the entry of an existing bundle; it
    // cannot silently drop sibling files, metadata or effective parameters.
    const input = request.source ?? (prior.source && { ...prior.source,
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

  return capturedOutput(owner, botId, store, asset, data, request, update);
}

/** One authorized work view; no storage, new graph IDs, or execution authority. */
import type { Session } from '../../../session/session.js';
import type { Library } from '../../../library/Library.js';
import type { WorkflowSource, WorkflowIdentity, WorkIdentity } from './source.js';
import type { ElementImplementation, GraphResource } from './graph-query.js';
import { synapseActor } from '../../../synapse/Integration.js';
import { observeFormation } from '../../../formation/observe.js';
import type { Unit } from '../../../meta/Unit.js';
import { assertToken } from '../../../meta/Contract.js';
/** Read-only Media Journal port, supplied by Framer; no dependency on tools. */
export type MediaOperationReader = (workspace: (botId: string) => string, entityId: string, botId: string,
  scope: {
    readonly conversationId: string;
    readonly workId: string
  }) => GraphResource['operation'];

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function validToken(value: unknown): value is string {
  try { 
    assertToken(value, 'port'); 
    return true; 
  } catch { 
    return false; 
  }
}
/** Read existing Meta graph-ports Facet; never synthesize ports from a resource's name. */
export function resourcePorts(unit: Unit): GraphResource['ports'] {
  const facet = unit.facets['graph-ports'];
  if (!facet || facet.version !== 1) 
    return undefined;
  const raw = object(facet.data);
  if (!raw) 
    return undefined;
  const read = (direction: 'inputs' | 'outputs') => {
    const ports = object(raw[direction]) ?? {};
    return Object.entries(ports).flatMap(([id, value]) => {
      const p = object(value);
      if (!validToken(id) || !p || !validToken(p.type)) 
        return [];
      return [{
        id,
        type: p.type,
        ...(direction === 'inputs' && p.multiple === true ? { multiple: true } : {})
      }];
    }).sort((a, b) => a.id.localeCompare(b.id));
  };
  return { inputs: read('inputs'), outputs: read('outputs') };
}
/** Common authorized resource read for both the whole work and the selected source.
 * Required members are private to the committed-source adapter, never client input. */
function readIdentity(session: Session, library: Library, botId: string, conversationId: string, title: string,
  required: readonly string[], workspace?: (botId: string) => string, readMedia?: MediaOperationReader,
  selected?: { frameUnitId: string; sourceRevision: string }): WorkIdentity {
  const work = session.current(botId, conversationId);
  const actor = synapseActor(botId);
  const listed = session.resources(botId, conversationId, 100);
  const operations = new Map<string, NonNullable<GraphResource['operation']>>();
  const attached = listed.filter(resource => {
    if (resource.owner !== 'media')
      return true;
    const receipt = workspace && readMedia?.(workspace, resource.entityId, botId, {
      conversationId, workId: work.id
    });
    if (!receipt)
      return false;
    operations.set(resource.unitId, receipt);
    return true;
  });
  const ids = [...new Set([...required, ...attached.map(resource => resource.unitId)])];
  const assets = new Map(ids.map(id => [id, library.assetForUnit(botId, id)]));
  const references = ids.map(unitId => {
    const asset = assets.get(unitId);
    return session.synapse.resolve({ unitId, label: asset?.name ?? unitId }, actor);
  });
  const resources: GraphResource[] = references.map(ref => {
    const { unit } = observeFormation(session.synapse, ref.unitId, actor);
    const ports = resourcePorts(unit),
      asset = assets.get(ref.unitId);
    const kind = asset?.kind;
    const operation = operations.get(ref.unitId);
    const explicit = asset?.properties.implementation;
    const sourceBacked = asset?.kind === 'scene' && asset.properties.engine === 'codraw' &&
      asset.properties.mode === 'creative';
    const implementation: ElementImplementation | undefined = operation ? 'model' :
      asset?.storage === 'file' ? 'asset' :
      asset?.properties.engine === 'codraw' ? 'code' :
      explicit === 'model' || explicit === 'code' || explicit === 'asset' ||
      explicit === 'hybrid' || explicit === 'composition' ? explicit :
      asset?.dependencyUnitIds?.length ? 'composition' : undefined;
    const implementationOnly = asset?.storage === 'file' &&
      /^codraw\/[^/]+\/[^/]+\/source\//.test(asset.path);
    let preview: GraphResource['preview'] = asset?.storage === "file" &&
      (kind === "image" || kind === "video" || kind === "audio")
      ? { assetId: asset.id, kind }
      : undefined;
    let publishedOutputUnitId: string | undefined;
    if (sourceBacked && asset && Array.isArray(asset.properties.outputs)) {
      const revision = selected?.frameUnitId === ref.unitId
        ? selected.sourceRevision
        : asset.properties.sourceRevision;
      // Read only existing publication records and admitted Library files.
      // Never render or substitute an input for an output.
      for (const value of asset.properties.outputs.slice(-128).reverse()) {
        const output = object(value);
        if (!output || output.sourceRevision !== revision || typeof output.unitId !== 'string')
          continue;
        const file = assets.get(output.unitId);
        if (!file || file.storage !== 'file' || file.id !== output.assetId ||
            (file.kind !== 'image' && file.kind !== 'video'))
          continue;
        preview = { assetId: file.id, kind: file.kind };
        publishedOutputUnitId = file.unitId;
        break;
      }
    }
    return {
      unitId: ref.unitId,
      revision: unit.revision,
      owner: ref.resource.owner,
      kind: ref.resource.kind,
      ...(implementation ? { implementation } : {}),
      ...(sourceBacked ? { sourceBacked: true } : {}),
      ...(implementationOnly ? { implementationOnly: true } : {}),
      ...(ports ? { ports } : {}),
      ...(preview ? { preview } : {}),
      ...(publishedOutputUnitId ? { publishedOutputUnitId } : {}),
      ...(operation ? { operation } : {})
    };
  });
  const links = ids.length ? session.synapse.linksAmong(ids, actor, 2048) : [];
  return {
    title,
    workId: work.id,
    scopeLimited: listed.length === 100 || links.length === 2048,
    references,
    resources,
    links
  };
}
/** Whole active work; no source or frame is required and no writes are performed. */
export function workIdentity(session: Session, library: Library, botId: string, conversationId: string, workId: string, title: string,
  workspace?: (botId: string) => string, readMedia?: MediaOperationReader): WorkIdentity {
  if (session.current(botId, conversationId).id !== workId)
    throw Error('Workflow: unavailable work');
  return readIdentity(session, library, botId, conversationId, title, [], workspace, readMedia);
}
/** The scene owner has already opened the committed Source. Its exact members
 * are admitted in addition to the same work resources, never engine files. */
export function workflowIdentity(session: Session, library: Library, botId: string, conversationId: string,
  source: WorkflowSource, frameUnitId: string, title: string, workspace?: (botId: string) => string, readMedia?: MediaOperationReader): WorkflowIdentity {
  if (!session.hasResource(botId, conversationId, frameUnitId))
    throw Error('Workflow: unavailable scene');
  if ((source.definition.assets ?? []).some(id => !session.hasResource(botId, conversationId, id)))
    throw Error('Workflow: unavailable source asset');
  return {
    ...readIdentity(session, library, botId, conversationId, title, [frameUnitId, source.sourceUnitId, ...(source.definition.assets ?? [])], workspace, readMedia, {
      frameUnitId, sourceRevision: source.sourceRevision
    }),
    frameUnitId
  };
}

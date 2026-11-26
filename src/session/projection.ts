/** Read-only creative projection of admitted owner resources and relationships.
 * Source contents are never parsed, traversed or executed here.
 */
import type { SourceDefinition, SourceInput } from '../codraw/core/source.js';
import type { Link } from '../meta/Link.js';
import type { ResolvedReference } from '../synapse/References.js';
import { IMPACT_DIRECTIONS } from '../synapse/Relations.js';
import type { GraphLink, GraphNode, GraphProjection, GraphResource } from '../synapse/query.js';

export interface WorkflowSource {
  readonly definition: SourceDefinition;
  readonly source?: SourceInput;
  readonly sourceHtml: string;
  readonly sourceRevision: string;
  readonly sourceUnitId: string;
}

interface ResourceIdentity {
  readonly title: string;
  readonly workId?: string;
  readonly scopeLimited?: boolean;
  readonly resources?: readonly GraphResource[];
  readonly references: readonly ResolvedReference[];
  readonly links: readonly Link[];
}

export interface WorkflowIdentity extends ResourceIdentity {
  readonly frameUnitId: string;
}

export interface WorkIdentity extends ResourceIdentity {
  readonly workId: string;
}

function resourceProjection(
  identity: ResourceIdentity,
  references: readonly ResolvedReference[],
  hidden: ReadonlySet<string> = new Set(),
  labels: ReadonlyMap<string, string> = new Map()
) {
  const details = new Map((identity.resources ?? []).map(resource => [resource.unitId, resource]));
  const visible = references.filter(ref =>
    !hidden.has(ref.unitId) && !details.get(ref.unitId)?.implementationOnly
  );
  const ids = new Set(visible.map(ref => ref.unitId));
  const semanticLinks = identity.links.filter(link => ids.has(link.from) && ids.has(link.to));
  const nodes: GraphNode[] = visible.map(ref => {
    const resource = details.get(ref.unitId);
    const method = resource?.implementation;
    const label = ref.label.startsWith('@') ? ref.label : labels.get(ref.unitId) ?? (
      resource?.operation ? resource.operation.kind + ' · ' + resource.operation.model : ref.label
    );
    return {
      id: 'ref:' + ref.unitId,
      label,
      kind: 'resource',
      summary: resource?.operation
        ? 'Model · ' + resource.operation.status
        : ref.resource.kind + (method ? ' · ' + method : ''),
      stats: { files: 0, loc: 0 },
      ...(resource ? { resource } : {})
    };
  });
  const links: GraphLink[] = semanticLinks.map(link => {
    const direction = IMPACT_DIRECTIONS.find(rule => rule.relation === link.relation)?.direction;
    return {
      a: 'n:ref:' + link.from,
      b: 'n:ref:' + link.to,
      k: link.relation,
      w: 1,
      metaLinkId: link.id,
      ...(link.sourceHandle && link.targetHandle
        ? { sourceHandle: link.sourceHandle, targetHandle: link.targetHandle }
        : {}),
      ...(link.order ? { order: link.order } : {}),
      ...(direction ? { impactDirection: direction } : {})
    };
  });
  for (const node of nodes) {
    const output = node.resource?.publishedOutputUnitId;
    if (!output || !ids.has(output))
      continue;
    const a = 'n:' + node.id;
    const b = 'n:ref:' + output;
    if (!links.some(link => link.a === a && link.b === b && link.k === 'produces'))
      links.push({ a, b, k: 'published-output', w: 1, impactDirection: 'outgoing' });
  }
  return { nodes, links, semanticLinks, ids };
}

/** Whole active work, without opening any source. */
export function projectWork(identity: WorkIdentity) {
  const { nodes, links, semanticLinks } = resourceProjection(identity, identity.references);
  const graph: GraphProjection = {
    project: {
      name: identity.title,
      summary: 'Creative elements and relationships in the current work'
    },
    nodes,
    files: [],
    links
  };
  return {
    version: 1 as const,
    workId: identity.workId,
    resourceContext: 'current-work' as const,
    references: identity.references,
    semanticLinks,
    graph,
    truncated: identity.scopeLimited === true
  };
}

/** An inspected scene adds only explicit composition inputs and planned
 * operations from its validated immutable definition. Canonical links remain
 * distinguishable from revision-specific declarations.
 */
export function projectWorkflow(source: WorkflowSource, identity: WorkflowIdentity) {
  const d = source.definition;
  const allowed = new Set(identity.references.map(ref => ref.unitId));
  if (!allowed.has(identity.frameUnitId) || !allowed.has(source.sourceUnitId) ||
      (d.assets ?? []).some(id => !allowed.has(id)))
    throw Error('Workflow: unavailable source reference');

  const references = identity.references.filter(ref =>
    identity.workId !== undefined || ref.unitId === identity.frameUnitId ||
    ref.unitId === source.sourceUnitId || (d.assets ?? []).includes(ref.unitId)
  );
  const { nodes, links, semanticLinks, ids } = resourceProjection(
    identity,
    references,
    new Set([source.sourceUnitId]),
    new Map([[identity.frameUnitId, identity.title]])
  );
  const frame = 'n:ref:' + identity.frameUnitId;
  const linkedInputs = new Set(links.filter(link => link.a === frame &&
    ['depends_on', 'uses', 'references'].includes(link.k)).map(link => link.b));
  for (const id of d.assets ?? []) {
    if (!ids.has(id) || id === identity.frameUnitId)
      continue;
    const input = 'n:ref:' + id;
    if (!linkedInputs.has(input))
      links.push({ a: frame, b: input, k: 'source-asset', w: 1, impactDirection: 'incoming' });
  }

  // Existing explicit declarations are plans, not executed elements or jobs.
  for (const operation of d.operations ?? []) {
    const id = 'op:' + operation.id;
    nodes.push({
      id,
      label: operation.id,
      kind: 'resource',
      summary: 'Planned ' + operation.kind + ' · ' + operation.model,
      stats: { files: 0, loc: 0 },
      planned: operation
    });
    links.push({ a: frame, b: 'n:' + id, k: 'declares-operation', w: 1 });
    for (const input of operation.inputs) {
      if ('assetUnitId' in input && !ids.has(input.assetUnitId))
        continue;
      links.push({
        a: 'assetUnitId' in input ? 'n:ref:' + input.assetUnitId : 'n:op:' + input.operationId,
        b: 'n:' + id,
        k: 'planned-input',
        w: 1
      });
    }
  }

  const graph: GraphProjection = {
    project: {
      name: identity.title,
      summary: 'Creative elements, composition inputs and authorized relationships'
    },
    nodes,
    files: [],
    links
  };
  return {
    version: 1 as const,
    frameUnitId: identity.frameUnitId,
    sourceUnitId: source.sourceUnitId,
    sourceRevision: source.sourceRevision,
    entry: d.entry,
    sourceMembers: d.files.map(({ path, digest, bytes }) => ({ path, digest, bytes })),
    contentKind: d.contentKind,
    width: d.width,
    height: d.height,
    ...(d.timeline ? { timeline: d.timeline } : {}),
    parameters: d.parameters ?? {},
    values: d.values ?? {},
    capabilities: d.capabilities ?? [],
    dependencies: d.dependencies ?? [],
    assets: d.assets ?? [],
    operations: d.operations ?? [],
    ...(identity.workId ? { workId: identity.workId, resourceContext: 'current-work' as const } : {}),
    references,
    semanticLinks,
    graph,
    diagnostics: [] as { file: string; line: number; message: string }[],
    truncated: identity.scopeLimited === true
  };
}

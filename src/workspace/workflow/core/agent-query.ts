/** Read-only, bounded access to the same admitted graph as the Workflow surface.
 * No identity creation, persistence, execution, file-system reads or model calls. */
import { createGraphQuery, type GraphProjection, type GraphKind } from './graph-query.js';

type Action = 'overview' | 'find' | 'show' | 'impact' | 'lineage' | 'path' | 'read';
export interface AgentQuery {
  action: Action;
  workId?: string;
  frameUnitId?: string;
  sourceRevision?: string;
  expectedRevision?: number;
  search?: string;
  kind?: GraphKind;
  id?: string;
  from?: string;
  to?: string;
  offset?: number;
  length?: number;
}
export interface QueryView {
  workId: string;
  graph: GraphProjection;
  truncated?: boolean;
  frameUnitId?: string;
  sourceUnitId?: string;
  sourceRevision?: string;
  revision?: number;
  currentSourceRevision?: string;
}
type ReadMember = (file: string, digest: string) => string;
const own = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\x00-\x1f]/.test(v);
const integer = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const actions: readonly Action[] = ['overview', 'find', 'show', 'impact', 'lineage', 'path', 'read'];
const kinds: readonly GraphKind[] = ['module', 'file', 'endpoint', 'symbol', 'resource', 'creative'];
export function parseAgentQuery(input: unknown): AgentQuery {
  if (!own(input) || !actions.includes(input.action as Action))
    throw Error('Workflow: invalid query');
  const action = input.action as Action;
  const keys = [
    'action',
    'workId',
    'frameUnitId',
    'sourceRevision',
    'expectedRevision',
    ...(action === 'overview' ? ['offset', 'length'] : action === 'find' ? ['search', 'kind', 'length'] : action === 'path' ? ['from', 'to'] : action === 'read' ? ['id', 'offset', 'length'] : ['id'])
  ];
  if (Object.keys(input).some(k => !keys.includes(k)))
    throw Error('Workflow: unexpected query field');
  for (const k of ['workId', 'frameUnitId', 'id', 'from', 'to', 'search'] as const)
    if (input[k] !== undefined && !text(input[k], k === 'search' ? 500 : 2000))
      throw Error('Workflow: invalid ' + k);
  if (action !== 'overview' && !text(input.workId, 2000))
    throw Error('Workflow: workId required; use overview first');
  if (input.sourceRevision !== undefined && (typeof input.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.sourceRevision)))
    throw Error('Workflow: invalid source revision');
  if (input.expectedRevision !== undefined && !integer(input.expectedRevision, 0, Number.MAX_SAFE_INTEGER))
    throw Error('Workflow: invalid revision');
  if (!input.frameUnitId && (input.sourceRevision !== undefined || input.expectedRevision !== undefined || action === 'read'))
    throw Error('Workflow: frame required');
  if (input.frameUnitId && (action !== 'overview' || input.sourceRevision !== undefined || input.expectedRevision !== undefined || (typeof input.offset === 'number' && input.offset > 0)) &&
    (input.sourceRevision === undefined || input.expectedRevision === undefined || !input.workId))
    throw Error('Workflow: inspect current frame overview for revision and work identity first');
  if (action === 'find' && (!text(input.search, 500) || input.kind !== undefined && !kinds.includes(input.kind as GraphKind)))
    throw Error('Workflow: invalid search');
  if (['show', 'impact', 'lineage', 'read'].includes(action) && !text(input.id, 2000))
    throw Error('Workflow: selection required');
  if (action === 'path' && (!text(input.from, 2000) || !text(input.to, 2000)))
    throw Error('Workflow: path endpoints required');
  if (input.offset !== undefined && !integer(input.offset, 0, Number.MAX_SAFE_INTEGER))
    throw Error('Workflow: invalid offset');
  if (input.length !== undefined && !integer(input.length, 1, action === 'read' ? 8192 : 40))
    throw Error('Workflow: invalid length');
  return input as unknown as AgentQuery;
}
export function selectedContext(graph: GraphProjection, id: string) {
  const query = createGraphQuery(graph);
  if (!query.exists(id))
    throw Error('Workflow selection is not available');
  const sourceEvidence = graph.nodes.find(n => 'n:' + n.id === id)?.creative;
  return {
    ...(sourceEvidence ? { sourceEvidence } : {}),
    trace: { impact: query.trace(id, 'impact', 4, 32), lineage: query.trace(id, 'lineage', 4, 32) }
  };
}
export function runAgentQuery(request: AgentQuery, view: QueryView, readMember?: ReadMember) {
  if (request.workId !== undefined && request.workId !== view.workId || request.frameUnitId !== view.frameUnitId ||
    request.sourceRevision !== undefined && request.sourceRevision !== view.sourceRevision ||
    request.expectedRevision !== undefined && request.expectedRevision !== view.revision ||
    view.frameUnitId && view.currentSourceRevision !== view.sourceRevision)
    throw Error('Workflow: changed; refresh overview');
  const query = createGraphQuery(view.graph),
    graph = view.graph;
  const selected = (id: string) => {
    if (!query.exists(id))
      throw Error('Workflow selection is not available');
    return id;
  };
  const envelope = {
    workId: view.workId,
    ...(view.frameUnitId ? {
      frameUnitId: view.frameUnitId,
      sourceUnitId: view.sourceUnitId,
      sourceRevision: view.sourceRevision,
      expectedRevision: view.revision
    } : {}),
    coverage: 'partial' as const,
    truncated: view.truncated === true
  };
  if (request.action === 'overview') {
    const items = [...graph.nodes.map(n => 'n:' + n.id), ...graph.files.map(f => 'f:' + f.p)];
    const offset = request.offset ?? 0,
      length = request.length ?? 30;
    return {
      ...envelope,
      project: graph.project,
      counts: {
        nodes: graph.nodes.length,
        files: graph.files.length,
        links: graph.links.length
      },
      items: items.slice(offset, offset + length).map(id => {
        const n = graph.nodes.find(n => 'n:' + n.id === id);
        return {
          ...query.brief(id),
          ...(n?.resource ? { resource: n.resource } : {}),
          ...(n?.creative ? { creative: n.creative } : {})
        };
      }),
      nextOffset: offset + length < items.length ? offset + length : null
    };
  }
  if (request.action === 'find')
    return { ...envelope, items: query.find(request.search!, request.kind, request.length ?? 20) };
  if (request.action === 'show')
    return {
      ...envelope,
      item: query.show(selected(request.id!)),
      ...selectedContext(graph, request.id!)
    };
  if (request.action === 'impact' || request.action === 'lineage')
    return { ...envelope, ...query.trace(selected(request.id!), request.action, 4, 32) };
  if (request.action === 'path') {
    const result = query.path(selected(request.from!), selected(request.to!));
    if (!result.found)
      return { ...envelope, ...result };
    return {
      ...envelope,
      ...result,
      hops: result.hops?.map(h => ({ ...h, ...(h.evidence ? { evidence: h.evidence.slice(0, 1) } : {}) }))
    };
  }
  if (!readMember || !view.frameUnitId)
    throw Error('Workflow: committed source required');
  const id = selected(request.id!),
    evidence = graph.nodes.find(n => 'n:' + n.id === id)?.creative;
  const location = evidence?.location;
  if (evidence && (!location || evidence.sourceRevision !== view.sourceRevision || evidence.sourceUnitId !== view.sourceUnitId))
    throw Error('Workflow: source location unavailable');
  const file = location?.file ?? (id.startsWith('f:') ? id.slice(2) : undefined),
    member = graph.files.find(f => f.p === file);
  if (!member?.digest || location && location.memberDigest !== member.digest)
    throw Error('Workflow: source member unavailable');
  const bytes = readMember(member.p, member.digest),
    start = location?.start ?? 0,
    finish = location?.end ?? bytes.length;
  if (!integer(start, 0, bytes.length) || !integer(finish, start, bytes.length))
    throw Error('Workflow: invalid source evidence');
  const offset = request.offset ?? 0;
  if (offset > finish - start)
    throw Error('Workflow: offset outside selection');
  const begin = start + offset,
    end = Math.min(finish, begin + (request.length ?? 8192));
  return {
    ...envelope,
    file: member.p,
    memberDigest: member.digest,
    start: begin,
    end,
    selectionStart: start,
    selectionEnd: finish,
    content: bytes.slice(begin, end),
    nextOffset: end < finish ? end - start : null
  };
}

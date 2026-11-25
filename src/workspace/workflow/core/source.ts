/** Derived, read-only Workflow document. Canonical identities and relationships remain in Meta/Synapse. */
import type { SourceDefinition, SourceInput } from '../../../codraw/core/source.js';
import type { Link } from '../../../meta/Link.js';
import type { ResolvedReference } from '../../../synapse/References.js';
import { extractSource } from './extract.js';
import { extractCreative, type Component } from './creative.js';
import { IMPACT_DIRECTIONS } from '../../../synapse/Relations.js';
import { createResolver } from './resolve.js';
import type { GraphFile, GraphLink, GraphNode, GraphProjection, GraphSymbol, GraphResource, GraphCreative, GraphSourceLocation } from './graph-query.js';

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
  readonly frameUnitId: string
}
export interface WorkIdentity extends ResourceIdentity {
  readonly workId: string
}
function resourceProjection(identity: ResourceIdentity, references: readonly ResolvedReference[], labels: ReadonlyMap<string, string> = new Map()) {
  const details = new Map((identity.resources ?? []).map(r => [r.unitId, r]));
  const ids = new Set(references.map(r => r.unitId));
  const semanticLinks = identity.links.filter(l => ids.has(l.from) && ids.has(l.to));
  const nodes: GraphNode[] = references.map(r => {
    const observed = details.get(r.unitId);
    const label = labels.get(r.unitId) ?? (observed?.operation ? observed.operation.kind + ' · ' + observed.operation.model : r.label);
    return {
      id: 'ref:' + r.unitId,
      label,
      kind: 'resource',
      summary: observed?.operation ? 'Media Journal · ' + observed.operation.status : r.resource.owner + ' / ' + r.resource.kind,
      stats: { files: 0, loc: 0 },
      ...(observed ? { resource: observed } : {})
    };
  });
  const links: GraphLink[] = semanticLinks.map(l => {
    const direction = IMPACT_DIRECTIONS.find(rule => rule.relation === l.relation)?.direction;
    return {
      a: 'n:ref:' + l.from,
      b: 'n:ref:' + l.to,
      k: l.relation,
      w: 1,
      metaLinkId: l.id,
      ...(l.sourceHandle && l.targetHandle ? { sourceHandle: l.sourceHandle, targetHandle: l.targetHandle } : {}),
      ...(l.order ? { order: l.order } : {}),
      ...(direction ? { impactDirection: direction } : {})
    };
  });
  return {
    nodes,
    links,
    semanticLinks
  };
}
/** Read-only whole-work view of real admitted resources and links. No fabricated
 * SourceRevision, files, execution state or graph owner. */
export function projectWork(identity: WorkIdentity) {
  const { nodes, links, semanticLinks } = resourceProjection(identity, identity.references);
  const graph: GraphProjection = {
    project: { name: identity.title, summary: 'Resources and relationships in the current work' },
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
export function projectWorkflow(source: WorkflowSource, identity: WorkflowIdentity) {
  const { definition: d } = source;
  const allowed = new Set(identity.references.map(r => r.unitId));
  if (!allowed.has(identity.frameUnitId) || !allowed.has(source.sourceUnitId) ||
    (d.assets ?? []).some(id => !allowed.has(id))) 
    throw Error('Workflow: unavailable source reference');
  const references = identity.references.filter(r => identity.workId !== undefined || r.unitId === identity.frameUnitId || r.unitId === source.sourceUnitId || (d.assets ?? []).includes(r.unitId));
  const resources = resourceProjection(identity, references, new Map([[identity.frameUnitId, identity.title], [source.sourceUnitId, 'Source revision']]));
  const semanticLinks = resources.semanticLinks;
  const resolve = createResolver(d);
  const content = new Map(source.source?.files.map(f => [f.path, f.content]) ?? [[d.entry, source.sourceHtml]]);
  const nodes: GraphNode[] = [];
  const files: GraphFile[] = [];
  const links = new Map<string, GraphLink>();
  const diagnostics: {
    file: string;
    line: number;
    message: string
  }[] = [];
  let truncated = identity.scopeLimited === true;
  const note = (file: string, line: number, message: string) => {
    if (diagnostics.length < 128)
      diagnostics.push({
        file,
        line,
        message
      });
    else 
      truncated = true;
  };
  const edge = (a: string, b: string, k: string, names: readonly string[] = [], evidence?: GraphSourceLocation) => {
    if (a === b)
      return;
    const key = JSON.stringify([a, b, k]),
      prior = links.get(key);
    if (prior)
      links.set(key, {
        ...prior,
        w: prior.w + 1,
        names: [...new Set([...(prior.names ?? []), ...names])].slice(0, 128),
        ...(evidence ? { evidence: [...(prior.evidence ?? []), evidence].slice(0, 32) } : {})
      });
    else 
      links.set(key, {
        a,
        b,
        k,
        w: 1,
        ...(names.length ? { names: [...names].slice(0, 128) } : {}),
        ...(evidence ? { evidence: [evidence] } : {})
      });
  };
  const groups = new Map<string, GraphNode>();
  const ensureGroup = (id: string, label: string, parent?: string) => {
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        label,
        kind: 'module',
        ...(parent ? { parent } : {}),
        stats: { files: 0, loc: 0 }
      };
      groups.set(id, group);
      nodes.push(group);
    }
    return group;
  };
  const root = ensureGroup('source', 'Source');
  const creativeId = (key: string) => 'creative:' + source.sourceRevision + ':' + key;
  let creativeCount = 0,
    creativePartial = false;
  const addCreative = (key: string, label: string, info: Omit<GraphCreative, 'sourceUnitId' | 'sourceRevision'>) => {
    const id = creativeId(key);
    nodes.push({
      id,
      label,
      kind: info.kind,
      summary: info.kind + ' · ' + info.api,
      stats: { files: 0, loc: 0 },
      creative: {
        ...info,
        sourceUnitId: source.sourceUnitId,
        sourceRevision: source.sourceRevision
      }
    });
    edge('n:ref:' + source.sourceUnitId, 'n:' + id, 'source-component');
    return id;
  };
  // First pass collects only explicit local export const bindings. Second pass resolves
  // named imports against committed membership, never the filesystem or a registry.
  const admittedDependency = (file: string, spec: string, name: string) => {
    const target = resolve(file, spec);
    return 'dependency' in target && target.dependency === name && (spec === name || d.dependencies?.some(dep => dep.name === name && dep.url === spec) === true);
  };
  const admittedThree = (file: string, spec: string) => admittedDependency(file, spec, 'three');
  const exported = new Map<string, Map<string, Component>>();
  for (const member of d.files) {
    const bytes = content.get(member.path);
    if (bytes === undefined)
      throw Error('Workflow: unavailable source member');
    if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(member.path))
      continue;
    const pass = extractCreative(bytes, member.path, member.digest, spec => admittedThree(member.path, spec), () => undefined, (spec, name) => admittedDependency(member.path, spec, name));
    exported.set(member.path, new Map(pass.exports.map(item => [item.name, item])));
  }
  const allCreative = new Set<string>(),
    creativeItems: Component[] = [],
    pendingRelations: ReturnType<typeof extractCreative>['relations'] = [],
    pendingReferences: ReturnType<typeof extractCreative>['references'] = [],
    styleBindings: ReturnType<typeof extractCreative>['styleBindings'] = [];
  for (const member of d.files) {
    const text = content.get(member.path);
    if (text === undefined)
      throw Error('Workflow: unavailable source member');
    const parts = member.path.split('/'),
      name = parts.pop()!;
    let group = root, 
      prefix = '';
    const ancestors = [root];
    for (const part of parts) {
      prefix = prefix ? prefix + '/' + part : part;
      group = ensureGroup('dir:' + prefix, part, group.id);
      ancestors.push(group);
    }
    const loc = text ? text.split('\n').length : 0;
    for (const ancestor of ancestors) {
      ancestor.stats.files++;
      ancestor.stats.loc += loc;
    }
    const parsed = extractSource(text, member.path);
    if (creativeCount < 256) {
      const extracted = extractCreative(text, member.path, member.digest, spec => admittedThree(member.path, spec), (spec, name) => {
        const target = resolve(member.path, spec);
        return 'file' in target && target.file !== member.path ? exported.get(target.file)?.get(name) : undefined;
      }, (spec, name) => admittedDependency(member.path, spec, name));
      creativePartial ||= extracted.partial;
      if (extracted.partial)
        note(member.path, 1, 'Creative static analysis is partial for this member');
      for (const item of extracted.components) {
        if (creativeCount >= 256) {
          creativePartial = true;
          break;
        }
        creativeCount++;
        allCreative.add(item.key);
        creativeItems.push(item);
        const id = addCreative(item.key, item.name, {
          kind: item.kind,
          api: item.api,
          evidence: 'static-source',
          location: item.location
        });
        edge('n:' + id, 'f:' + member.path, 'source-location', [], item.location);
      }
      pendingRelations.push(...extracted.relations);
      pendingReferences.push(...extracted.references);
      styleBindings.push(...extracted.styleBindings);
    } else 
      creativePartial = true;
    if (parsed.truncated) {
      truncated = true;
      note(member.path, 1, 'Static extraction limit reached');
    }
    const symbols: GraphSymbol[] = parsed.symbols.map(s => [s.name, s.kind, s.line, !!s.default]);
    files.push({
      p: member.path,
      n: group.id,
      name,
      loc,
      digest: member.digest,
      s: symbols
    });
    for (const imp of parsed.imports) {
      const target = resolve(member.path, imp.spec);
      if ('file' in target)
        edge('f:' + member.path, 'f:' + target.file, imp.kind ?? 'import', imp.names);
      else if ('dependency' in target)
        edge('f:' + member.path, 'n:dep:' + target.dependency, 'dependency', imp.names);
      else 
        note(member.path, imp.line, 'Unresolved source reference: ' + imp.spec.slice(0, 200));
    }
  }
  for (const link of pendingRelations)
    if (allCreative.has(link.from) && allCreative.has(link.to))
      edge('n:' + creativeId(link.from), 'n:' + creativeId(link.to), link.kind, [], link.location);
  // CSS bindings are possible syntactic matches, scoped to the actual document
  // and its explicitly linked/imported stylesheet members. Never simulate cascade.
  const stylesheetEdges = new Map<string, string[]>();
  for (const link of links.values())
    if (link.k === 'style' && link.a.startsWith('f:') && link.b.startsWith('f:') && /\.css$/i.test(link.b)) {
      const list = stylesheetEdges.get(link.a) ?? [];
      list.push(link.b);
      stylesheetEdges.set(link.a, list);
    }
  const scopes = new Map<string, Set<string>>();
  const styleScope = (file: string) => {
    const cached = scopes.get(file);
    if (cached)
      return cached;
    const visited = new Set([file]),
      queue = [file];
    for (let i = 0; i < queue.length; i++)
      for (const next of stylesheetEdges.get('f:' + queue[i]) ?? []) {
        const member = next.slice(2);
        if (!visited.has(member)) {
          visited.add(member);
          queue.push(member);
        }
      }
    scopes.set(file, visited);
    return visited;
  };
  for (const item of creativeItems)
    if (item.markupId) {
      const scope = styleScope(item.location.file);
      for (const binding of styleBindings)
        if (binding.id === item.markupId && scope.has(binding.location.file)) {
          const matches = creativeItems.filter(candidate => candidate.animationName === binding.name && scope.has(candidate.location.file));
          if (matches.length === 1)
            edge('n:' + creativeId(item.key), 'n:' + creativeId(matches[0].key), 'css-animation', [], binding.location);
          else {
            creativePartial = true;
            note(binding.location.file, binding.location.line, 'Unresolved or ambiguous CSS animation declaration');
          }
        }
    }
  for (const dependency of new Map((d.dependencies ?? []).map(v => [v.name, v])).values())
    nodes.push({
      id: 'dep:' + dependency.name,
      label: dependency.name,
      kind: 'external',
      summary: dependency.version,
      stats: { files: 0, loc: 0 }
    });
  if (d.timeline)
    addCreative('definition:timeline', 'Timeline', {
      kind: 'timeline',
      api: d.timeline.durationSeconds + 's · ' + d.timeline.fps + ' fps',
      evidence: 'source-definition',
      field: 'timeline'
    });
  for (const [name, parameter] of Object.entries(d.parameters ?? {}))
    addCreative('definition:parameter:' + name, name, {
      kind: 'parameter',
      api: parameter.type,
      evidence: 'source-definition',
      field: 'parameters.' + name
    });
  for (const ref of pendingReferences) {
    if (!allCreative.has(ref.from))
      continue;
    const a = 'n:' + creativeId(ref.from);
    if (ref.kind === 'asset' && (d.assets ?? []).includes(ref.value) && allowed.has(ref.value)) {
      edge(a, 'n:ref:' + ref.value, 'asset-binding', [], ref.location);
    } else if (ref.kind === 'parameter' && Object.hasOwn(d.parameters ?? {}, ref.value)) {
      edge(a, 'n:' + creativeId('definition:parameter:' + ref.value), 'parameter-binding', [], ref.location);
    } else if (ref.kind === 'member') {
      const spec = ref.value.startsWith('.') ? ref.value : './' + ref.value;
      const target = resolve(ref.location.file, spec);
      if ('file' in target)
        edge(a, 'f:' + target.file, 'member-binding', [], ref.location);
      else 
        note(ref.location.file, ref.location.line, 'Unresolved creative member reference');
    } else 
      note(ref.location.file, ref.location.line, 'Unresolved declared creative binding');
  }
  nodes.push(...resources.nodes);
  // Source membership is derived from the selected revision, not a new Meta Link.
  edge('n:ref:' + identity.frameUnitId, 'n:ref:' + source.sourceUnitId, 'source-revision');
  edge('n:ref:' + source.sourceUnitId, 'f:' + d.entry, 'entry');
  for (const id of d.assets ?? [])
    edge('n:ref:' + source.sourceUnitId, 'n:ref:' + id, 'source-asset');
  for (const op of d.operations ?? []) {
    const id = "op:" + op.id;
    nodes.push({
      id,
      label: op.id,
      kind: "resource",
      summary: "Planned " + op.kind + " · " + op.model,
      stats: { files: 0, loc: 0 },
      planned: op
    });
    edge("n:ref:" + source.sourceUnitId, "n:" + id, "declares-operation");
    for (const input of op.inputs)
      edge("assetUnitId" in input ? "n:ref:" + input.assetUnitId : "n:op:" + input.operationId, "n:" + id, "planned-input");
  }
  // Canonical port connections remain distinct even when endpoints match.
  const graph: GraphProjection = {
    project: {
      name: identity.title,
      summary: 'Creative source evidence (partial static analysis) and authorized work resources'
    },
    nodes,
    files,
    links: [...links.values(), ...resources.links]
  };
  return {
    version: 1 as const,
    frameUnitId: identity.frameUnitId,
    sourceUnitId: source.sourceUnitId,
    sourceRevision: source.sourceRevision,
    entry: d.entry,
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
    diagnostics,
    truncated,
    creativeAnalysis: {
      mode: 'static' as const,
      coverage: 'partial' as const,
      limited: creativePartial,
      componentCount: nodes.filter(n => !!n.creative).length
    }
  };
}

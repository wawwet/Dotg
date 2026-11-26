import { expect, test } from 'vitest';
import { projectWorkflow, projectWork, type WorkflowSource, type WorkflowIdentity } from '../src/workspace/workflow/core/source.js';

const source: WorkflowSource = {
  sourceRevision: 'a'.repeat(64),
  sourceUnitId: 'source',
  sourceHtml: '<canvas></canvas>',
  definition: {
    version: 1,
    entry: 'index.html',
    files: [{ path: 'index.html', digest: 'b'.repeat(64), bytes: 17 }],
    width: 80,
    height: 60,
    contentKind: '3d',
    assets: ['media']
  }
};
const identity: WorkflowIdentity = {
  frameUnitId: 'frame',
  title: 'Scene',
  references: [
    { unitId: 'frame', label: 'Scene', resource: { owner: 'library', entityId: 'frame', kind: 'scene' } },
    { unitId: 'source', label: 'Source', resource: { owner: 'library', entityId: 'source', kind: 'document' } },
    { unitId: 'media', label: 'Image', resource: { owner: 'library', entityId: 'media', kind: 'image' } }
  ],
  resources: [
    { unitId: 'frame', revision: 0, owner: 'library', kind: 'scene', implementation: 'code' },
    { unitId: 'source', revision: 0, owner: 'library', kind: 'document', implementationOnly: true },
    { unitId: 'media', revision: 0, owner: 'library', kind: 'image', implementation: 'asset' }
  ],
  links: []
};

test('projects creative resources without reading source contents or creating code nodes', () => {
  const unreadable = {
    ...source,
    get sourceHtml(): string { throw Error('must not read code'); },
    get source(): never { throw Error('must not read source files'); }
  };
  const view = projectWorkflow(unreadable, identity);
  expect(view.graph.files).toEqual([]);
  expect(view.graph.nodes.map(node => node.id)).toEqual(['ref:frame', 'ref:media']);
  expect(view.sourceMembers).toEqual(source.definition.files);
  expect(view.graph.links).toEqual([
    { a: 'n:ref:frame', b: 'n:ref:media', k: 'source-asset', w: 1, impactDirection: 'incoming' }
  ]);
  expect(view.semanticLinks).toEqual([]);
});

test('rejects undeclared ownership and preserves canonical port connections', () => {
  expect(() => projectWorkflow(source, { ...identity, references: identity.references.slice(0, 2) }))
    .toThrow(/unavailable source reference/);
  const links = [{
    id: 'actual-link',
    from: 'frame',
    to: 'media',
    relation: 'depends_on'
  }];
  const view = projectWorkflow(source, { ...identity, links });
  expect(view.semanticLinks).toEqual(links);
  expect(view.graph.links).toHaveLength(1);
  expect(view.graph.links[0].metaLinkId).toBe('actual-link');
});

test('work view hides known implementation files without inventing links', () => {
  const view = projectWork({ ...identity, workId: 'work' });
  expect(view.graph.nodes.map(node => node.id)).toEqual(['ref:frame', 'ref:media']);
  expect(view.graph.files).toEqual([]);
  expect(view.graph.links).toEqual([]);
});

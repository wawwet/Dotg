import { expect, test } from 'vitest';
import { parseAgentQuery, runAgentQuery, type QueryView } from '../src/workspace/workflow/core/agent-query.js';
import type { GraphProjection } from '../src/workspace/workflow/core/graph-query.js';

const digest = 'b'.repeat(64), revision = 'a'.repeat(64), code = 'const camera = new Camera();';
const graph: GraphProjection = {
  project: { name: 'Work' },
  nodes: [
    { id: 'camera', label: 'Camera', kind: 'resource', stats: { files: 0, loc: 0 },
      resource: { unitId: 'camera', owner: 'library', kind: 'camera', revision: 2, implementation: 'code' } },
    { id: 'render', label: 'Scene', kind: 'resource', stats: { files: 0, loc: 0 } }
  ],
  files: [],
  links: [{ a: 'n:render', b: 'n:camera', k: 'depends_on', w: 1, metaLinkId: 'real', impactDirection: 'incoming' }]
};
const scope = { workId: 'work', frameUnitId: 'frame', sourceRevision: revision, expectedRevision: 2 };
const view: QueryView = {
  ...scope, revision: 2, currentSourceRevision: revision, sourceUnitId: 'source', graph,
  sourceMembers: [{ path: 'scene.js', digest, bytes: code.length }]
};
const run = (raw: unknown) => runAgentQuery(parseAgentQuery(raw), view, (file, hash) => {
  expect(file).toBe('scene.js');
  expect(hash).toBe(digest);
  return code;
});

test('queries elements and reads explicit committed members independently', () => {
  expect(run({ action: 'overview', frameUnitId: 'frame', length: 1 }))
    .toMatchObject({ expectedRevision: 2, nextOffset: 1, counts: { nodes: 2, files: 1 }, sourceMembers: view.sourceMembers });
  expect(run({ action: 'show', id: 'n:camera', ...scope }))
    .toMatchObject({ element: { unitId: 'camera', implementation: 'code' } });
  expect(run({ action: 'impact', id: 'n:camera', ...scope }))
    .toMatchObject({ items: [{ id: 'n:render', via: 'depends_on' }] });
  expect(run({ action: 'read', id: 'f:scene.js', length: 4, ...scope }))
    .toMatchObject({ content: code.slice(0, 4), start: 0, end: 4, nextOffset: 4 });
  expect(run({ action: 'read', id: 'f:scene.js', offset: 4, ...scope }))
    .toMatchObject({ content: code.slice(4), nextOffset: null });
});

test('rejects stale scopes, arbitrary source paths and graph IDs used as paths', () => {
  expect(() => run({ action: 'show', id: 'n:camera', ...scope, expectedRevision: 3 })).toThrow(/changed/);
  expect(() => run({ action: 'read', id: 'f:outside.js', ...scope })).toThrow(/selection/);
  expect(() => run({ action: 'read', id: 'n:camera', ...scope })).toThrow(/selection/);
  expect(() => run({ action: 'read', id: 'f:scene.js', ...scope, offset: 99 })).toThrow(/offset/);
  expect(() => parseAgentQuery({ action: 'read', id: 'f:scene.js', ...scope, length: 8193 })).toThrow();
});

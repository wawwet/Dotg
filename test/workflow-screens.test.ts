import { test, expect } from 'vitest';
import { sceneLenses } from '../src/workspace/workflow/surface/ui/screens.js';
import type { GraphProjection } from '../src/workspace/workflow/core/graph-query.js';

test('scene lens follows explicit creative inputs, not source members or unrelated work', () => {
  const graph: GraphProjection = {
    project: { name: 'Scene' },
    nodes: ['ref:frame', 'ref:image', 'ref:unrelated'].map(id => ({
      id, label: id, kind: 'resource', stats: { files: 0, loc: 0 }
    })),
    files: [],
    links: [{ a: 'n:ref:frame', b: 'n:ref:image', k: 'source-asset', w: 1 }]
  };
  expect(sceneLenses(graph, 'frame', 'index.html', ['image'])[0].items.map(item => item.id))
    .toEqual(['n:ref:frame', 'n:ref:image']);
  expect(sceneLenses(graph, 'missing', 'index.html', [])).toEqual([]);
});

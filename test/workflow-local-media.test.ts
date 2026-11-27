import { test, expect } from 'vitest';
import { validMedia, withLocalMedia, type LocalMedia } from '../src/workspace/workflow/surface/local-media.js';
import type { GraphProjection } from '../src/synapse/query.js';

test('media admission matches the Library file extensions and size limit', () => {
  expect(validMedia('image', { name: 'photo.png', size: 1, type: 'image/png' })).toBe(true);
  expect(validMedia('video', { name: 'movie.mp4', size: 10, type: 'video/mp4' })).toBe(true);
  expect(validMedia('audio', { name: 'music.mp3', size: 10, type: 'audio/mpeg' })).toBe(true);
  expect(validMedia('image', { name: 'page.html', size: 1, type: 'image/png' })).toBe(false);
  expect(validMedia('image', { name: 'photo.png', size: 0, type: 'image/png' })).toBe(false);
  expect(validMedia('image', { name: 'photo.png', size: 201 * 1024 * 1024, type: 'image/png' })).toBe(false);
});

test('local previews are view-only with a real media type, not canonical identities', () => {
  const graph: GraphProjection = { project: { name: 'Workflow' }, nodes: [], files: [], links: [] };
  const item: LocalMedia = { id: 'local:test', file: { name: 'image.png' } as File,
    kind: 'image', url: 'blob:test', status: 'Local preview' };
  const view = withLocalMedia(graph, [item]);
  expect(graph.nodes).toEqual([]);
  expect(view.links).toEqual([]);
  expect(view.nodes[0].resource?.owner).toBe('local-preview');
  expect(view.nodes[0].resource?.ports?.outputs).toEqual([{ id: 'result', type: 'image' }]);
});

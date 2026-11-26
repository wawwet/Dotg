/** Extend the original cards with a view of an existing Library file. */
import { sourcePresentation } from '../../board/cards.js';
import type { BoardPresentation, BoardNode } from '../../board/board.js';
import type { GraphProjection, GraphResource } from '../../../synapse/query.js';
import { itemVisual } from './ui/controls.js';
const MEDIA_H = 160;
/** Preview only actual owner-linked output files; never use a reference input as a result. */
export function operationOutputs(graph: GraphProjection, id: string) {
  const byId = new Map(graph.nodes.map(n => ['n:' + n.id, n]));
  const source = byId.get(id)?.resource;
  if (!source?.operation)
    return [];
  const kind = source.operation.kind,
    seen = new Set<string>();
  return graph.links.flatMap(l => {
    if (!l.metaLinkId || l.k !== 'produces' || l.a !== id || seen.has(l.b))
      return [];
    const target = byId.get(l.b),
      file = target?.resource?.preview;
    if (!target || !file || file.kind !== kind)
      return [];
    seen.add(l.b);
    return [{
      id: l.b,
      label: target.label,
      file
    }];
  });
}
export function cardPreview(graph: GraphProjection, node: BoardNode): GraphResource['preview'] {
  if (node.type === 'connector')
    return;
  return graph.nodes.find(n => 'n:' + n.id === node.id)?.resource?.preview ?? operationOutputs(graph, node.id)[0]?.file;
}
type MediaPreview = NonNullable<GraphResource['preview']>;
type PreviewUrl = (file: MediaPreview) => string | undefined;

export function libraryPreviewUrl(file: MediaPreview): string {
  return '/amb/api/library/' + encodeURIComponent(file.assetId) + '/file';
}

export function mediaPresentation(
  graph: () => GraphProjection,
  resolvePreview: PreviewUrl = libraryPreviewUrl,
  canConnect: (node: BoardNode) => boolean = () => false
): BoardPresentation {
  const preview = (node: BoardNode) => cardPreview(graph(), node);
  const styled = (node: BoardNode) => {
    const item = graph().nodes.find(n => 'n:' + n.id === node.id);
    const kind = item?.resource?.kind ?? item?.planned?.kind;
    return kind ? { ...node, kind: itemVisual({ ...node, kind }).color } : node;
  };
  return {
    ...sourcePresentation,
    measure(node, degree) {
      const size = sourcePresentation.measure(styled(node), degree);
      const file = preview(node);
      return file && resolvePreview(file)
        ? { width: size.width, height: size.height + MEDIA_H }
        : size;
    },
    render(node, placement, delay) {
      const card = sourcePresentation.render(styled(node), placement, delay),
        file = preview(node);
      if (canConnect(node)) {
        const head = card.querySelector('.head');
        if (head) {
          const output = document.createElement('button');
          output.type = 'button';
          output.className = 'workflow-output-handle';
          output.dataset.workflowOutput = node.id;
          output.dataset.boardControl = '';
          output.title = 'Drag to connect, or click to create a dependent element';
          output.setAttribute('aria-label', 'Connect output of ' + node.label);
          head.append(output);
        }
      }
      if (!file)
        return card;
      const url = resolvePreview(file);
      if (!url)
        return card;
      const host = card.querySelector('.card');
      if (!host)
        return card;
      const box = document.createElement('div');
      box.className = 'workflow-media-preview';
      const outputs = operationOutputs(graph(), node.id);
      if (outputs.length)
        box.title = 'Saved output: ' + outputs[0].label + (outputs.length > 1 ? ' (1 of ' + outputs.length + ')' : '');
      if (file.kind === 'image') {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = node.label;
        img.src = url;
        box.append(img);
      }
      else {
        const media = document.createElement(file.kind);
        media.preload = 'metadata';
        media.controls = true;
        media.dataset.boardControl = '';
        media.src = url;
        box.append(media);
      }
      const desc = host.querySelector('.desc'),
        head = host.querySelector('.head');
      if (desc)
        desc.before(box);
      else if (head)
        head.after(box);
      else 
        host.prepend(box);
      return card;
    }
  };
}

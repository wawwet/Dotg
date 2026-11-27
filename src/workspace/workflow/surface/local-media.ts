/** Page-lifetime media previews. Never a Library or Synapse authority. */
import type { GraphNode, GraphProjection } from '../../../synapse/query.js';

export type MediaKind = 'image' | 'video' | 'audio';
const extensions: Record<MediaKind, RegExp> = {
  image: /\.(png|jpe?g|webp|gif|avif|bmp)$/i,
  video: /\.(mp4|webm|mov|m4v)$/i,
  audio: /\.(mp3|wav|ogg|flac|m4a|aac)$/i
};
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

export function isMediaKind(kind: string): kind is MediaKind {
  return kind === 'image' || kind === 'video' || kind === 'audio';
}

export function validMedia(kind: MediaKind, file: Pick<File, 'name' | 'size' | 'type'>): boolean {
  return file.size > 0 && file.size <= MAX_MEDIA_BYTES &&
    extensions[kind].test(file.name) && (!file.type || file.type.startsWith(kind + '/') ||
      file.type === 'application/octet-stream' || (kind === 'audio' && file.type === 'video/mp4' && /\.m4a$/i.test(file.name)));
}

export function pickMedia(kind: MediaKind): Promise<File | undefined> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind + '/*';
    input.hidden = true;
    let settled = false;
    const finish = (file?: File) => {
      if (settled) return;
      settled = true;
      input.remove();
      window.removeEventListener('focus', onFocus);
      resolve(file);
    };
    const onFocus = () => setTimeout(() => finish(input.files?.[0]), 800);
    input.addEventListener('change', () => finish(input.files?.[0]), { once: true });
    input.addEventListener('cancel', () => finish(), { once: true });
    window.addEventListener('focus', onFocus, { once: true });
    document.body.append(input);
    input.click();
  });
}

export interface LocalMedia {
  readonly id: string;
  readonly file: File;
  readonly kind: MediaKind;
  readonly url: string;
  status: 'Local preview' | 'Uploading' | 'Awaiting refresh' | 'Upload failed';
  unitId?: string;
}

export function localMediaNode(item: LocalMedia): GraphNode {
  return {
    id: item.id,
    label: item.file.name,
    kind: 'resource',
    summary: item.status,
    stats: { files: 0, loc: 0 },
    resource: {
      unitId: item.id,
      revision: 0,
      owner: 'local-preview',
      kind: item.kind,
      implementation: 'asset',
      preview: { assetId: item.id, kind: item.kind },
      ports: { inputs: [], outputs: [{ id: 'result', type: item.kind }] }
    }
  };
}

/** These nodes only enter the renderer, never the canonical graph/export. */
export function withLocalMedia(graph: GraphProjection, media: Iterable<LocalMedia>): GraphProjection {
  return { ...graph, nodes: [...graph.nodes, ...Array.from(media, localMediaNode)] };
}

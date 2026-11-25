/** Bounded static markup evidence. Never constructs a DOM or fetches a URL. */
import { scriptBlocks } from './page-safety.js';
import { extractStyles } from './styles.js';
import type { Component, Relation, CreativeExtraction } from './creative.js';
import type { CreativeKind, GraphSourceLocation } from './graph-query.js';
const kinds: Readonly<Record<string, CreativeKind>> = {
  svg: 'canvas',
  g: 'group',
  defs: 'group',
  symbol: 'group',
  path: 'geometry',
  rect: 'geometry',
  circle: 'geometry',
  ellipse: 'geometry',
  line: 'geometry',
  polyline: 'geometry',
  polygon: 'geometry',
  text: 'object',
  tspan: 'object',
  use: 'object',
  image: 'image',
  lineargradient: 'material',
  radialgradient: 'material',
  pattern: 'material',
  filter: 'effect',
  mask: 'effect',
  clippath: 'effect',
  animate: 'motion',
  animatetransform: 'motion',
  animatemotion: 'motion',
  set: 'motion'
};
const rawTags = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);
const inert = new Set(['template', 'noscript', 'plaintext', 'foreignobject']);
const idPattern = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;
export function extractMarkup(src: string, file: string, loc: (start: number, end: number) => GraphSourceLocation): CreativeExtraction {
  const out: CreativeExtraction = {
    components: [],
    relations: [],
    exports: [],
    references: [],
    styleBindings: [],
    partial: false
  };
  const lower = src.replace(/[A-Z]/g, c => c.toLowerCase());
  const scripts = new Map(scriptBlocks(src).map(b => [b.start, b.end]));
  const stack: {
    tag: string;
    item?: Component
  }[] = [];
  let scope: {
    ids: Map<string, Component | null>;
    pending: {
      item: Component;
      id: string
    }[]
  } | undefined;
  const tagRE = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*'){0,4096}>/y;
  const attrRE = /\s+([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/gy;
  const relation = (a: Component, b: Component, kind: Relation['kind'], at = a.location) => {
    if (a !== b && out.relations.length < 512)
      out.relations.push({
        from: a.key,
        to: b.key,
        kind,
        location: at
      });
    else if (out.relations.length >= 512)
      out.partial = true;
  };
  const finish = () => {
    if (!scope)
      return;
    for (const p of scope.pending) {
      const target = scope.ids.get(p.id);
      if (target)
        relation(p.item, target, 'svg-reference');
    }
    scope = undefined;
  };
  let cursor = 0;
  while (cursor < src.length) {
    const start = src.indexOf('<', cursor);
    if (start < 0)
      break;
    if (out.components.length >= 128) {
      out.partial = true;
      break;
    }
    if (src.startsWith('<!--', start) || src.startsWith('<![CDATA[', start) || src.startsWith('<?', start)) {
      const endToken = src.startsWith('<!--', start) ? '-->' : src.startsWith('<![CDATA[', start) ? ']]>' : '?>';
      const end = src.indexOf(endToken, start + 2);
      if (end < 0) {
        out.partial = true;
        break;
      }
      cursor = end + endToken.length;
      continue;
    }
    if (lower.startsWith('<!doctype', start)) {
      const end = src.indexOf('>', start);
      if (end < 0 || src.slice(start, end).includes('[')) {
        out.partial = true;
        break;
      }
      cursor = end + 1;
      continue;
    }
    tagRE.lastIndex = start;
    const m = tagRE.exec(src);
    if (!m) {
      if (stack.length || /[A-Za-z!/]/.test(src[start + 1] ?? '')) {
        out.partial = true;
        break;
      }
      cursor = start + 1;
      continue;
    }
    cursor = tagRE.lastIndex;
    const tag = m[2].toLowerCase(),
      closing = m[1] === '/',
      self = /\/>$/.test(m[0]);
    if (closing) {
      if (stack.length) {
        if (stack[stack.length - 1].tag !== tag) {
          out.partial = true;
          break;
        }
        stack.pop();
        if (!stack.length)
          finish();
      }
      continue;
    }
    if (inert.has(tag)) {
      out.partial = true;
      break;
    }
    if (rawTags.has(tag)) {
      if (tag === 'script') {
        const end = scripts.get(start);
        const after = end === undefined ? -1 : src.indexOf('>', end);
        if (after < 0) {
          out.partial = true;
          break;
        }
        cursor = after + 1;
        continue;
      }
      const re = new RegExp('</' + tag + '\\s*>', 'g');
      re.lastIndex = cursor;
      const end = re.exec(lower);
      if (!end) {
        out.partial = true;
        break;
      }
      if (tag === 'style') {
        const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[0]);
        if (!type || (type[1] ?? type[2] ?? type[3]).toLowerCase() === 'text/css') {
          const result = extractStyles(src.slice(cursor, end.index), file, loc, cursor);
          out.components.push(...result.components);
          out.relations.push(...result.relations);
          out.styleBindings.push(...result.styleBindings);
          out.partial ||= result.partial;
        }
      }
      cursor = re.lastIndex;
      continue;
    }
    const attrs = new Map<string, string>();
    let invalid = false;
    const body = m[0].slice(1 + m[2].length, m[0].length - (self ? 2 : 1));
    attrRE.lastIndex = 0;
    let offset = 0;
    while (offset < body.length) {
      if (!body.slice(offset).trim())
        break;
      attrRE.lastIndex = offset;
      const a = attrRE.exec(body);
      if (!a) {
        invalid = true;
        break;
      }
      const name = a[1].toLowerCase();
      if (attrs.has(name)) {
        invalid = true;
        break;
      }
      attrs.set(name, a[2] ?? a[3] ?? a[4] ?? '');
      offset = attrRE.lastIndex;
    }
    if (invalid) {
      out.partial = true;
      break;
    }
    const inside = stack.length > 0;
    if (tag === 'svg' && !inside)
      scope = { ids: new Map(), pending: [] };
    const svg = inside || tag === 'svg';
    const htmlMedia = !svg && ['img', 'video', 'audio', 'canvas'].includes(tag);
    const kind = svg && Object.hasOwn(kinds, tag) ? kinds[tag] : htmlMedia ? (tag === 'img' ? 'image' : tag as CreativeKind) : undefined;
    let item: Component | undefined;
    if (kind) {
      const id = attrs.get('id'),
        location = loc(start, cursor);
      item = {
        key: file + ':' + start,
        name: id && idPattern.test(id) ? id : tag,
        kind,
        api: (svg ? 'svg.' : 'html.') + tag,
        location,
        ...(id && idPattern.test(id) ? { markupId: id } : {})
      };
      out.components.push(item);
      const parent = [...stack].reverse().find(x => x.item)?.item;
      if (parent)
        relation(parent, item, 'scene-member');
      if (scope && id && idPattern.test(id))
        scope.ids.set(id, scope.ids.has(id) ? null : item);
      for (const name of ['href', 'xlink:href', 'fill', 'stroke', 'filter', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end']) {
        const val = attrs.get(name);
        if (!val)
          continue;
        const local = name === 'href' || name === 'xlink:href' ? /^#(.+)$/.exec(val) : /^url\(\s*#([^)\s]+)\s*\)$/.exec(val);
        if (local && scope && idPattern.test(local[1]))
          scope.pending.push({ item, id: local[1] });
      }
      // Literal local resource URLs are interpreted only against admitted source membership.
      const spec = tag === 'image' ? attrs.get('href') ?? attrs.get('xlink:href') : ['img', 'video', 'audio'].includes(tag) ? attrs.get('src') : undefined;
      if (spec && spec.length <= 2048 && !/^[#\/]|^[a-z][a-z0-9+.-]*:/i.test(spec))
        out.references.push({
          from: item.key,
          kind: 'member',
          value: spec,
          location
        });
    }
    if (svg && !self)
      stack.push({ tag, item });
    if (svg && self && !stack.length)
      finish();
  }
  if (stack.length)
    out.partial = true;
  return out;
}

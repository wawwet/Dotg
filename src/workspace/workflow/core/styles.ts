/** Static CSS declarations only. No cascade simulation, DOM or stylesheet fetch. */
import type { Component, CreativeExtraction, StyleBinding } from './creative.js';
import type { GraphSourceLocation } from './graph-query.js';
const LIMIT = 128;
const ident = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/;
const reserved = new Set(['none', 'initial', 'inherit', 'unset', 'revert', 'revert-layer']);
interface Block {
  start: number;
  open: number;
  end: number;
  head: string
}
/** Mask comments but preserve UTF-16 offsets and quoted strings. */
function mask(src: string) {
  let out = '',
    i = 0,
    quote = '',
    partial = false;
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      out += ch;
      i++;
      if (ch === '\\' && i < src.length)
        out += src[i++];
      else if (ch === quote)
        quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) {
        partial = true;
        break;
      }
      out += src.slice(i, end + 2).replace(/[^\r\n]/g, ' ');
      i = end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return { text: out, partial: partial || !!quote };
}
/** Split balanced blocks; separators inside strings and functions are opaque. */
function blocks(text: string, start: number, end: number) {
  const out: Block[] = [];
  let from = start,
    open = -1,
    depth = 0,
    round = 0,
    square = 0,
    quote = '',
    partial = false;
  for (let i = start; i < end; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\')
        i++;
      else if (c === quote)
        quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '(') {
      round++;
      continue;
    }
    if (c === ')') {
      if (--round < 0) {
        partial = true;
        break;
      }
      continue;
    }
    if (c === '[') {
      square++;
      continue;
    }
    if (c === ']') {
      if (--square < 0) {
        partial = true;
        break;
      }
      continue;
    }
    if (round || square)
      continue;
    if (c === ';' && !depth) {
      from = i + 1;
      continue;
    }
    if (c === '{') {
      if (!depth)
        open = i;
      depth++;
      continue;
    }
    if (c === '}') {
      if (!depth) {
        partial = true;
        break;
      }
      if (--depth)
        continue;
      let headStart = from;
      while (headStart < open && /\s/.test(text[headStart]))
        headStart++;
      out.push({
        start: headStart,
        open,
        end: i + 1,
        head: text.slice(headStart, open).trim()
      });
      from = i + 1;
      if (out.length >= 512) {
        partial = true;
        break;
      }
    }
  }
  return { blocks: out, partial: partial || !!(depth || round || square || quote) };
}
function names(body: string): {
  name: string;
  start: number;
  end: number
}[] {
  const out: {
    name: string;
    start: number;
    end: number
  }[] = [];
  let from = 0,
    quote = '',
    depth = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === '\\')
        i++;
      else if (c === quote)
        quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '(') {
      depth++;
      continue;
    }
    if (c === ')') {
      depth--;
      continue;
    }
    if (depth || c !== ';' && i !== body.length)
      continue;
    const raw = body.slice(from, i),
      m = /^\s*animation-name\s*:\s*([A-Za-z_][A-Za-z0-9_-]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_-]*)*)\s*(?:!important\s*)?$/i.exec(raw);
    if (m)
      for (const name of m[1].split(',').map(x => x.trim()))
        if (ident.test(name) && !reserved.has(name.toLowerCase()))
          out.push({
            name,
            start: from + raw.search(/\S/),
            end: i
          });
    from = i + 1;
  }
  return out.slice(0, LIMIT);
}
export function extractStyles(src: string, file: string, loc: (a: number, b: number) => GraphSourceLocation, base = 0): CreativeExtraction {
  const out: CreativeExtraction = {
    components: [],
    relations: [],
    exports: [],
    references: [],
    styleBindings: [],
    partial: false
  };
  const masked = mask(src),
    parsed = blocks(masked.text, 0, masked.text.length);
  out.partial = masked.partial || parsed.partial;
  const add = (name: string, api: string, a: number, b: number, animationName?: string) => {
    if (out.components.length >= LIMIT) {
      out.partial = true;
      return;
    }
    const location = loc(base + a, base + b),
      item: Component = {
        key: file + ':' + location.start,
        name,
        kind: 'motion',
        api,
        location,
        ...(animationName ? { animationName } : {})
      };
    out.components.push(item);
    return item;
  };
  for (const rule of parsed.blocks) {
    const k = /^@(?:-webkit-)?keyframes\s+([A-Za-z_][A-Za-z0-9_-]{0,127})$/i.exec(rule.head);
    if (k && !reserved.has(k[1].toLowerCase())) {
      const motion = add(k[1], 'css.keyframes', rule.start, rule.end, k[1]);
      if (!motion)
        break;
      const frames = blocks(masked.text, rule.open + 1, rule.end - 1);
      out.partial ||= frames.partial;
      for (const frame of frames.blocks) {
        if (!/^(?:from|to|(?:\d+(?:\.\d+)?|\.\d+)%)\s*(?:,\s*(?:from|to|(?:\d+(?:\.\d+)?|\.\d+)%)\s*)*$/i.test(frame.head)) {
          out.partial = true;
          continue;
        }
        const item = add(frame.head, 'css.keyframe', frame.start, frame.end);
        if (!item)
          break;
        out.relations.push({
          from: motion.key,
          to: item.key,
          kind: 'scene-member',
          location: item.location
        });
      }
      continue;
    }
    const selector = /^#([A-Za-z_][A-Za-z0-9_-]{0,127})$/.exec(rule.head);
    if (!selector) {
      if (rule.head.startsWith('@'))
        out.partial = true;
      continue;
    }
    const body = masked.text.slice(rule.open + 1, rule.end - 1);
    if (/[{}]/.test(body)) {
      out.partial = true;
      continue;
    }
    for (const binding of names(body)) {
      if (out.styleBindings.length >= LIMIT) {
        out.partial = true;
        break;
      }
      const record: StyleBinding = {
        id: selector[1],
        name: binding.name,
        location: loc(base + rule.open + 1 + binding.start, base + rule.open + 1 + binding.end)
      };
      out.styleBindings.push(record);
    }
  }
  return out;
}

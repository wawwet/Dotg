/** Static creative evidence only: no source execution or persistent identities. */
import { scriptBlocks } from './page-safety.js';
import { extractMarkup } from './markup.js';
import { extractStyles } from './styles.js';
import { arithmeticOperatorOffsets, extractAst } from './ast.js';
import type { CreativeKind, GraphSourceLocation } from './graph-query.js';

interface Token {
  text: string;
  start: number;
  end: number;
  kind: 'word' | 'string' | 'punct' | 'literal';
  depth: number
}
export interface Component {
  key: string;
  name: string;
  kind: CreativeKind;
  api: string;
  location: GraphSourceLocation;
  markupId?: string;
  animationName?: string
}
export interface Relation {
  from: string;
  to: string;
  kind: 'creative-dependency' | 'scene-member' | 'render-input' | 'canvas-context' | 'draw-target' | 'creative-property' | 'svg-reference' | 'animation-registration' | 'jsx-component';
  location: GraphSourceLocation
}
export interface SourceReference {
  from: string;
  kind: 'asset' | 'parameter' | 'member';
  value: string;
  location: GraphSourceLocation
}
export interface StyleBinding {
  id: string;
  name: string;
  location: GraphSourceLocation
}
export interface CreativeExtraction {
  components: Component[];
  relations: Relation[];
  exports: Component[];
  references: SourceReference[];
  styleBindings: StyleBinding[];
  partial: boolean
}
type ImportedComponent = (spec: string, name: string) => Component | undefined;
type DeclaredDependency = (spec: string, name: 'react' | 'p5') => boolean;
const LIMIT = 128;
const constructors: Readonly<Record<string, CreativeKind>> = {
  Scene: 'scene',
  Group: 'group',
  Object3D: 'group',
  Mesh: 'object',
  SkinnedMesh: 'object',
  InstancedMesh: 'object',
  Points: 'object',
  Line: 'object',
  Sprite: 'object',
  BoxGeometry: 'geometry',
  SphereGeometry: 'geometry',
  PlaneGeometry: 'geometry',
  CylinderGeometry: 'geometry',
  ConeGeometry: 'geometry',
  TorusGeometry: 'geometry',
  BufferGeometry: 'geometry',
  CircleGeometry: 'geometry',
  ExtrudeGeometry: 'geometry',
  MeshBasicMaterial: 'material',
  MeshStandardMaterial: 'material',
  MeshPhysicalMaterial: 'material',
  MeshPhongMaterial: 'material',
  MeshLambertMaterial: 'material',
  ShaderMaterial: 'effect',
  RawShaderMaterial: 'effect',
  PointsMaterial: 'material',
  LineBasicMaterial: 'material',
  SpriteMaterial: 'material',
  PerspectiveCamera: 'camera',
  OrthographicCamera: 'camera',
  AmbientLight: 'light',
  DirectionalLight: 'light',
  PointLight: 'light',
  SpotLight: 'light',
  HemisphereLight: 'light',
  WebGLRenderer: 'renderer',
  WebGPURenderer: 'renderer',
  TextureLoader: 'loader',
  Texture: 'texture',
  CanvasTexture: 'texture',
  VideoTexture: 'texture',
  AnimationMixer: 'motion',
  AnimationClip: 'motion',
  NumberKeyframeTrack: 'motion',
  VectorKeyframeTrack: 'motion',
  QuaternionKeyframeTrack: 'motion',
  ColorKeyframeTrack: 'motion',
  Fog: 'effect',
  FogExp2: 'effect',
};
const drawMethods = new Set(['fillRect', 'strokeRect', 'clearRect', 'drawImage', 'fillText', 'strokeText', 'fill', 'stroke', 'putImageData']);
/** Conservative lexical subset. Only parser-confirmed arithmetic/comparison
 * operators pass; regex, templates and JSX still stop the affected script. */
function lex(src: string, operators: ReadonlySet<number>): {
  tokens: Token[];
  partial: boolean
} {
  const tokens: Token[] = [],
    stack: string[] = [];
  const word = /[A-Za-z_$][\w$]*/y,
    number = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
  let i = 0,
    partial = false;
  const push = (text: string, start: number, end: number, kind: Token['kind']) => tokens.push({
    text,
    start,
    end,
    kind,
    depth: stack.length
  });
  while (i < src.length) {
    if (tokens.length >= 32000) {
      partial = true;
      break;
    }
    const c = src[i],
      start = i;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) {
        partial = true;
        break;
      }
      i = end + 2;
      continue;
    }
    if (c === '/' || c === '<') {
      if (!operators.has(i)) {
        partial = true;
        break;
      }
      push(c, start, ++i, 'punct');
      continue;
    }
    if (c.charCodeAt(0) === 96) {
      partial = true;
      break;
    }
    if (c === '"' || c === "'") {
      let plain = true,
        closed = false;
      i++;
      while (i < src.length) {
        const ch = src[i++];
        if (ch === c) {
          closed = true;
          break;
        }
        if (ch === '\\') {
          plain = false;
          i++;
        } else if (ch === '\n' || ch === '\r')
          break;
      }
      if (!closed) {
        partial = true;
        break;
      }
      push(plain ? src.slice(start + 1, i - 1) : '', start, i, 'string');
      continue;
    }
    word.lastIndex = i;
    const w = word.exec(src);
    if (w) {
      i = word.lastIndex;
      push(w[0], start, i, 'word');
      continue;
    }
    number.lastIndex = i;
    const n = number.exec(src);
    if (n) {
      i = number.lastIndex;
      push(n[0], start, i, 'literal');
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      push(c, start, ++i, 'punct');
      stack.push(c);
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== ({
        ')': '(',
        ']': '[',
        '}': '{'
      } as Record<string, string>)[c]) {
        partial = true;
        break;
      }
      push(c, start, ++i, 'punct');
      continue;
    }
    if (!/[.;,:=+\-*%!?&|^~>]/.test(c)) {
      partial = true;
      break;
    }
    push(c, start, ++i, 'punct');
  }
  return { tokens, partial: partial || stack.length > 0 };
}
function scan(src: string, base: number, file: string, loc: (a: number, b: number) => GraphSourceLocation, isThree: (spec: string) => boolean, resolveImported: ImportedComponent, declared: DeclaredDependency): CreativeExtraction {
  const { tokens: t, partial } = lex(src, arithmeticOperatorOffsets(src, file));
  const components: Component[] = [],
    relations: Relation[] = [],
    exports: Component[] = [],
    references: SourceReference[] = [];
  const bindings = new Map<string, Component>(),
    namespaces = new Set<string>(),
    imported = new Map<string, string>();
  const reactNamespaces = new Set<string>(),
    reactFactories = new Set<string>(),
    p5Constructors = new Set<string>();
  const tok = (i: number) => t[i]?.kind === 'string' ? '' : t[i]?.text ?? '';
  const str = (i: number) => t[i]?.kind === 'string' ? t[i].text : undefined;
  const word = (i: number) => t[i]?.kind === 'word';
  const top = (i: number) => t[i]?.depth === 0;
  for (let i = 0; i < t.length; i++) {
    if (!top(i) || tok(i) !== 'import' || tok(i + 1) === 'type')
      continue;
    if (tok(i + 1) === '*' && tok(i + 2) === 'as' && word(i + 3) && tok(i + 4) === 'from') {
      const spec = str(i + 5) ?? '';
      if (isThree(spec))
        namespaces.add(tok(i + 3));
      if (declared(spec, 'react'))
        reactNamespaces.add(tok(i + 3));
      continue;
    }
    if (word(i + 1) && tok(i + 2) === 'from') {
      const spec = str(i + 3) ?? '';
      if (declared(spec, 'react'))
        reactNamespaces.add(tok(i + 1));
      if (declared(spec, 'p5'))
        p5Constructors.add(tok(i + 1));
      continue;
    }
    if (tok(i + 1) !== '{')
      continue;
    let j = i + 2;
    const names: [string, string][] = [];
    while (j < t.length && t[j].depth === 1 && word(j)) {
      const original = tok(j++);
      if (original === 'type')
        break;
      let local = original;
      if (tok(j) === 'as' && word(j + 1)) {
        local = tok(j + 1);
        j += 2;
      }
      names.push([local, original]);
      if (tok(j) !== ',')
        break;
      j++;
    }
    if (tok(j) === '}' && tok(j + 1) === 'from' && str(j + 2) !== undefined) {
      const spec = str(j + 2)!;
      for (const [local, original] of names) {
        if (isThree(spec))
          imported.set(local, original);
        else if (declared(spec, 'react') && original === 'createElement')
          reactFactories.add(local);
        else {
          const target = resolveImported(spec, original);
          if (target)
            bindings.set(local, target);
        }
      }
    }
  }
  const close = (open: number) => {
    if (tok(open) !== '(')
      return -1;
    for (let j = open + 1; j < t.length; j++)
      if (tok(j) === ')' && t[j].depth === t[open].depth)
        return j;
    return -1;
  };
  const args = (open: number, end: number) => {
    const out: Token[][] = [[]];
    for (let j = open + 1; j < end; j++)
      if (tok(j) === ',' && t[j].depth === t[open].depth + 1)
        out.push([]);
      else 
        out[out.length - 1].push(t[j]);
    return out;
  };
  const aliases = new Map<string, {
    kind: 'asset' | 'parameter';
    value: string;
    offset: number
  }>();
  const directRef = (a: Token[]): {
    kind: 'asset' | 'parameter';
    value: string
  } | undefined => {
    const x = (i: number) => a[i]?.kind === 'string' ? '' : a[i]?.text ?? '';
    if (a.length === 1 && a[0].kind === 'word') {
      const alias = aliases.get(a[0].text);
      return alias && alias.offset < a[0].start ? { kind: alias.kind, value: alias.value } : undefined;
    }
    const start = x(0) === 'window' && x(1) === '.' ? 2 : 0;
    const kind = x(start) === 'CODRAW_ASSETS' ? 'asset' : x(start) === 'CODRAW_PARAMETERS' ? 'parameter' : undefined;
    if (!kind)
      return;
    const value = x(start + 1) === '.' && a[start + 2]?.kind === 'word' && a.length === start + 3 ? a[start + 2].text :
      x(start + 1) === '[' && a[start + 2]?.kind === 'string' && x(start + 3) === ']' && a.length === start + 4 ? a[start + 2].text : undefined;
    return value ? { kind, value } : undefined;
  };
  const nameOf = (a: Token[]) => a.length === 1 && a[0].kind === 'word' ? a[0].text : undefined;
  const position = (a: number, b: number) => loc(base + t[a].start, base + t[b].end);
  const add = (name: string, kind: CreativeKind, api: string, a: number, b: number) => {
    const location = position(a, b),
      item = {
        key: file + ':' + location.start,
        name,
        kind,
        api,
        location
      };
    components.push(item);
    return item;
  };
  const rel = (from: Component, to: Component, kind: Relation['kind'], a: number, b: number) => {
    if (from !== to && relations.length < LIMIT * 4)
      relations.push({
        from: from.key,
        to: to.key,
        kind,
        location: position(a, b)
      });
  };
  const ref = (item: Component, tokens: Token[]) => {
    const found = directRef(tokens);
    if (found && references.length < 512)
      references.push({
        from: item.key,
        ...found,
        location: loc(base + tokens[0].start, base + tokens[tokens.length - 1].end)
      });
  };
  const refArgs = (item: Component, list: Token[][]) => {
    for (const a of list) {
      ref(item, a);
      // Direct object-literal property values, e.g. material({color: CODRAW_PARAMETERS.color}).
      if (a[0]?.text !== '{' || a[a.length - 1]?.text !== '}')
        continue;
      const depth = a[0].depth + 1;
      let start = 1;
      for (let j = 1; j < a.length; j++)
        if (j === a.length - 1 || a[j].depth === depth && a[j].kind === 'punct' && a[j].text === ',') {
          const field = a.slice(start, j);
          if (field.length >= 3 && ['word', 'string'].includes(field[0].kind) && field[1].text === ':')
            ref(item, field.slice(2));
          start = j + 1;
        }
    }
  };
  const available = (item: Component, offset: number) => item.location.file !== file || item.location.start < base + offset;
  const nextLine = (a: number, b: number) => !!t[a] && !!t[b] && src.slice(t[a].end, t[b].start).includes('\n');
  const boundary = (end: number) => end >= 0 && (!t[end + 1] || tok(end + 1) === ';' || tok(end + 1) === ',' ||
    (nextLine(end, end + 1) && word(end + 1) && tok(end + 1) !== 'in' && tok(end + 1) !== 'instanceof'));
  for (let i = 0; i < t.length && components.length < LIMIT; i++) {
    if (!top(i) || tok(i) !== 'const' || tok(i - 1) === '.')
      continue;
    let j = i + 1;
    while (word(j) && top(j) && tok(j + 1) === '=' && components.length < LIMIT) {
      const name = tok(j),
        p = j + 2;
      let open = -1,
        kind: CreativeKind | undefined,
        api = '',
        receiver: Component | undefined;
      if (tok(p) === 'new' && word(p + 1)) {
        const qualified = tok(p + 2) === '.';
        const ctor = qualified && namespaces.has(tok(p + 1)) ? tok(p + 3) : !qualified ? imported.get(tok(p + 1)) : undefined;
        if (ctor && Object.hasOwn(constructors, ctor)) {
          open = qualified ? p + 4 : p + 2;
          kind = constructors[ctor];
          api = 'three.' + ctor;
          const first = close(open);
          if (ctor === 'TextureLoader' && first >= 0 && tok(first + 1) === '.' && tok(first + 2) === 'load' && tok(first + 3) === '(') {
            open = first + 3;
            kind = 'texture';
            api = 'three.TextureLoader.load';
          }
        }
        else if (!qualified && p5Constructors.has(tok(p + 1))) {
          open = p + 2;
          kind = 'canvas';
          api = 'p5.instance';
        }
        else if (!qualified && tok(p + 1) === 'Image') {
          open = p + 2;
          kind = 'image';
          api = 'browser.Image';
        }
      } else if (reactFactories.has(tok(p)) || reactNamespaces.has(tok(p)) && tok(p + 1) === '.' && tok(p + 2) === 'createElement') {
        open = reactFactories.has(tok(p)) ? p + 1 : p + 3;
        const tag = str(open + 1);
        if (tag && ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'canvas', 'img', 'video', 'audio', 'div', 'span'].includes(tag)) {
          kind = tag === 'img' ? 'image' : tag === 'video' || tag === 'audio' || tag === 'canvas' ? tag : 'component';
          api = 'react.createElement(' + tag + ')';
        }
      } else if (tok(p) === 'document' &&
        tok(p + 1) === '.' &&
        ['createElement', 'querySelector'].includes(tok(p + 2)) &&
        tok(p + 3) === '(' &&
        tok(p + 5) === ')') {
        const method = tok(p + 2);
        const tag = str(p + 4);
        if (tag === 'canvas' ||
          method === 'createElement' && (tag === 'video' || tag === 'audio' || tag === 'img')) {
          open = p + 3;
          kind = tag === 'img' ? 'image' : tag;
          api = 'document.' + method;
        }
      } else if (word(p) && tok(p + 1) === '.' && tok(p + 2) === 'load' && bindings.get(tok(p))?.api === 'three.TextureLoader') {
        receiver = bindings.get(tok(p));
        open = p + 3;
        kind = 'texture';
        api = 'three.TextureLoader.load';
      } else if (word(p) && tok(p + 1) === '.' && tok(p + 2) === 'getContext' && str(p + 4) === '2d' && tok(p + 5) === ')') {
        receiver = bindings.get(tok(p));
        if (receiver?.kind === 'canvas') {
          open = p + 3;
          kind = 'context';
          api = 'canvas.getContext';
        }
      }
      const end = close(open);
      if (!kind) {
        // Recognize a direct immutable alias without treating other code as a binding.
        let stop = p;
        while (stop < t.length && stop < p + 8 && !(top(stop) && [',', ';'].includes(tok(stop))))
          stop++;
        const value = directRef(t.slice(p, stop));
        if (value && boundary(stop - 1))
          aliases.set(name, { ...value, offset: t[j].start });
        break;
      }
      if (!boundary(end) || bindings.has(name))
        break;
      const item = add(name, kind, api, j, end);
      if (receiver)
        rel(item, receiver, kind === 'context' ? 'canvas-context' : 'creative-dependency', j, end);
      else if (api.startsWith('three.'))
        for (const arg of args(open, end)) {
          const n = nameOf(arg),
            target = n && bindings.get(n);
          if (target)
            rel(item, target, 'creative-dependency', j, end);
        }
      if (api.startsWith('react.createElement'))
        for (const arg of args(open, end).slice(2)) {
          const n = nameOf(arg),
            child = n && bindings.get(n);
          if (child)
            rel(item, child, 'scene-member', j, end);
        }
      refArgs(item, args(open, end));
      bindings.set(name, item);
      if (tok(i - 1) === 'export')
        exports.push(item);
      if (tok(end + 1) !== ',')
        break;
      j = end + 2;
    }
  }
  /** Named zero-argument callbacks with no local declarations. Only expose a
  * function as motion if a direct registration actually refers to that binding.
  * Calls inside it remain syntactic evidence, never observations of execution. */
  const functions = new Map<string, {
    start: number;
    open: number;
    end: number
  }>();
  for (let i = 0; i < t.length && functions.size < LIMIT; i++)
    if (top(i) && tok(i) === 'function' && word(i + 1) && tok(i + 2) === '(' && tok(i + 3) === ')' && tok(i + 4) === '{' &&
      (i === 0 || [';', '}', 'export'].includes(tok(i - 1)))) {
      const end = t.findIndex((v, j) => j > i + 4 && v.depth === 0 && v.kind === 'punct' && v.text === '}');
      if (end < 0)
        continue;
      if (t.slice(i + 5, end).some(v => v.kind === 'word' && ['let', 'const', 'var', 'class', 'function', 'catch', 'with', 'eval'].includes(v.text)))
        continue;
      const name = tok(i + 1);
      if (!functions.has(name))
        functions.set(name, {
          start: i,
          open: i + 4,
          end
        });
    }
  const callbacks = new Map<number, Component>(),
    registered = new Map<string, Component>();
  for (let i = 0; i < t.length && components.length < LIMIT; i++) {
    if (!top(i) || i > 0 && ![';', '}'].includes(tok(i - 1)) && !nextLine(i - 1, i))
      continue;
    const owner = bindings.get(tok(i));
    const open = tok(i) === 'requestAnimationFrame' && tok(i + 1) === '(' ? i + 1 : owner?.kind === 'renderer' && available(owner, t[i].start) && tok(i + 1) === '.' && tok(i + 2) === 'setAnimationLoop' && tok(i + 3) === '(' ? i + 3 : -1;
    const end = close(open);
    if (end !== open + 2 || !word(open + 1) || !boundary(end))
      continue;
    const name = tok(open + 1),
      fn = functions.get(name);
    if (!fn)
      continue;
    let motion = registered.get(name);
    if (!motion) {
      motion = add(name, 'motion', 'animation.callback', fn.start, fn.end);
      registered.set(name, motion);
      for (let j = fn.open + 1; j < fn.end; j++)
        if (t[j].depth === 1)
          callbacks.set(j, motion);
    }
    if (owner?.kind === 'renderer')
      rel(owner, motion, 'animation-registration', i, end);
  }
  for (let i = 0; i < t.length && components.length < LIMIT; i++) {
    const callback = callbacks.get(i);
    if (!(top(i) || callback) || !word(i) || tok(i + 1) !== '.' || tok(i - 1) === '.')
      continue;
    if (i > 0 && ![';', '}', '{'].includes(tok(i - 1)) && !nextLine(i - 1, i))
      continue;
    const owner = bindings.get(tok(i)),
      method = tok(i + 2);
    if (!owner || !available(owner, t[i].start))
      continue;
    // Explicit object-property bindings, not arbitrary assignments or guessed data flow.
    if (tok(i + 3) === '=') {
      let stop = i + 4;
      while (stop < t.length && stop < i + 12 && !(top(stop) && [',', ';'].includes(tok(stop))))
        stop++;
      if (boundary(stop - 1) && ['src', 'color', 'opacity', 'visible', 'intensity', 'fov', 'zoom', 'map'].includes(method))
        ref(owner, t.slice(i + 4, stop));
    }
    if (tok(i + 3) === '=' && word(i + 4) && boundary(i + 4)) {
      const target = bindings.get(tok(i + 4));
      const valid = target && ((owner.kind === 'object' && method === 'material' && ['material', 'effect'].includes(target.kind)) ||
        (owner.kind === 'object' && method === 'geometry' && target.kind === 'geometry') ||
        (['material', 'effect'].includes(owner.kind) && ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap'].includes(method) && target.kind === 'texture') ||
        (owner.kind === 'scene' && ['background', 'environment'].includes(method) && target.kind === 'texture') ||
        (owner.kind === 'scene' && method === 'fog' && target.kind === 'effect'));
      if (valid && target && available(target, t[i].start))
        rel(owner, target, 'creative-property', i, i + 4);
      continue;
    }
    const end = close(i + 3);
    if (!boundary(end) && !(callback && end >= 0 && tok(end + 1) === '}'))
      continue;
    if (callback && [
      'render',
      'fillRect',
      'strokeRect',
      'clearRect',
      'drawImage',
      'fillText',
      'strokeText',
      'fill',
      'stroke',
      'putImageData',
      'rect',
      'ellipse',
      'circle',
      'line',
      'set',
      'update'
    ].includes(method))
      rel(callback, owner, 'creative-dependency', i, end);
    if ((['scene', 'group', 'object'].includes(owner.kind) && method === 'add') || (owner.kind === 'renderer' && method === 'render')) {
      for (const arg of args(i + 3, end)) {
        const n = nameOf(arg),
          target = n && bindings.get(n);
        if (target && available(target, t[i].start) && (method === 'add' || ['scene', 'camera'].includes(target.kind)))
          rel(owner, target, method === 'add' ? 'scene-member' : 'render-input', i, end);
      }
    } else if (owner.kind === 'context' && drawMethods.has(method)) {
      const draw = add(method, 'draw', 'canvas.' + method, i, end);
      rel(draw, owner, 'draw-target', i, end);
      if (callback)
        rel(callback, draw, 'creative-dependency', i, end);
      refArgs(draw, args(i + 3, end));
      for (const arg of args(i + 3, end)) {
        const name = nameOf(arg),
          target = name && bindings.get(name);
        if (target && available(target, t[i].start))
          rel(draw, target, 'creative-dependency', i, end);
      }
    } else if (owner.api === 'p5.instance' && ['rect', 'ellipse', 'circle', 'line', 'triangle', 'image', 'text', 'background', 'fill', 'stroke', 'createCanvas'].includes(method)) {
      const draw = add(method, 'draw', 'p5.' + method, i, end);
      rel(draw, owner, 'draw-target', i, end);
      if (callback)
        rel(callback, draw, 'creative-dependency', i, end);
      refArgs(draw, args(i + 3, end));
    } else if (['set', 'setSize', 'setClearColor', 'setPixelRatio'].includes(method))
      refArgs(owner, args(i + 3, end));
  }
  return {
    components,
    relations,
    exports,
    references,
    styleBindings: [],
    partial: partial || components.length >= LIMIT || relations.length >= LIMIT * 4 || references.length >= 512
  };
}
export function extractCreative(src: string, file: string, digest: string, isThree: (spec: string) => boolean, resolveImported: ImportedComponent = () => undefined, declared: DeclaredDependency = () => false): CreativeExtraction {
  const lines = [0];
  for (let i = 0; i < src.length; i++)
    if (src.charCodeAt(i) === 10)
      lines.push(i + 1);
  const line = (offset: number) => {
    let lo = 0,
      hi = lines.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid] <= offset)
        lo = mid;
      else 
        hi = mid;
    }
    return lo + 1;
  };
  const loc = (start: number, end: number): GraphSourceLocation => ({
    file,
    memberDigest: digest,
    start,
    end,
    line: line(start),
    endLine: line(Math.max(start, end - 1))
  });
  const out: CreativeExtraction = {
    components: [],
    relations: [],
    exports: [],
    references: [],
    styleBindings: [],
    partial: false
  };
  if (/\.css$/i.test(file))
    return extractStyles(src, file, loc);
  const run = (body: string, base: number, exportable: boolean, jsx = false) => {
    const r = scan(body, base, file, loc, isThree, resolveImported, declared);
    out.components.push(...r.components);
    out.relations.push(...r.relations);
    out.references.push(...r.references);
    if (exportable)
      out.exports.push(...r.exports);
    out.partial ||= r.partial;
    // AST enrichment is restricted to JSX and p5 instance code. Existing
    // Three/Canvas results remain the single shared revision projection.
    if (jsx || /\bp5\b/.test(body)) {
      const a = extractAst(body, file, loc, base, jsx, declared, resolveImported),
        known = new Set(out.components.map(n => n.key));
      for (const item of a.components)
        if (!known.has(item.key)) {
          known.add(item.key);
          out.components.push(item);
        }
      out.relations.push(...a.relations);
      out.references.push(...a.references);
      if (exportable)
        out.exports.push(...a.exports);
      out.partial ||= a.partial;
    }
  };
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file))
    run(src, 0, true, /\.[jt]sx$/i.test(file));
  else if (/\.html?$/i.test(file))
    for (const block of scriptBlocks(src)) {
      const type = /(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(block.attrs);
      const mime = (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').toLowerCase();
      if (/(?:^|\s)src\s*=/i.test(block.attrs) || !['', 'module', 'text/javascript', 'application/javascript', 'text/typescript', 'text/jsx', 'text/babel'].includes(mime))
        continue;
      if (out.components.length >= LIMIT) {
        out.partial = true;
        break;
      }
      run(block.body, block.open, false, ['text/jsx', 'text/babel'].includes(mime));
    }
  if (/\.(?:html?|svg)$/i.test(file)) {
    const markup = extractMarkup(src, file, loc);
    out.components.push(...markup.components);
    out.relations.push(...markup.relations);
    out.references.push(...markup.references);
    out.styleBindings.push(...markup.styleBindings);
    out.partial ||= markup.partial;
  }
  if (out.components.length > LIMIT || out.relations.length > LIMIT * 4 || out.references.length > 512 || out.styleBindings.length > 128)
    out.partial = true;
  out.components = out.components.slice(0, LIMIT);
  const keys = new Set(out.components.map(c => c.key));
  out.exports = out.exports.filter(c => keys.has(c.key));
  // The work projection validates both local and imported endpoints against its admitted members.
  out.relations = out.relations.slice(0, LIMIT * 4);
  out.references = out.references.filter(r => keys.has(r.from)).slice(0, 512);
  out.styleBindings = out.styleBindings.slice(0, 128);
  return out;
}

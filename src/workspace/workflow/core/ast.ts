/** Use the JS compiler API already installed by the web build. Server only.
 * Root TypeScript 7 is the native CLI; do not import it or change its version.
 * No compiler host, filesystem resolution, evaluation, emit or typechecking. */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Component, CreativeExtraction, Relation } from './creative.js';
import type { CreativeKind, GraphSourceLocation } from './graph-query.js';

// Narrow structural boundary to the existing TS 5 compiler API. Keeping the
// compiler's types out of the root build avoids a dependency on TS 7 internals.
interface Node {
  readonly kind: number;
  readonly pos: number;
  readonly end: number;
  getStart(source?: Node): number;
  readonly text?: string;
  readonly name?: Node;
  readonly expression?: Node;
  readonly initializer?: Node;
  readonly tagName?: Node;
  readonly openingElement?: Node;
  readonly closingElement?: Node;
  readonly attributes?: Node;
  readonly properties?: readonly Node[];
  readonly children?: readonly Node[];
  readonly argumentExpression?: Node;
  readonly arguments?: readonly Node[];
  readonly parameters?: readonly Node[];
  readonly body?: Node;
  readonly statements?: readonly Node[];
  readonly declarationList?: Node;
  readonly declarations?: readonly Node[];
  readonly flags?: number;
  readonly left?: Node;
  readonly right?: Node;
  readonly operatorToken?: Node;
  readonly moduleSpecifier?: Node;
  readonly importClause?: Node;
  readonly isTypeOnly?: boolean;
  readonly namedBindings?: Node;
  readonly elements?: readonly Node[];
  readonly propertyName?: Node;
  readonly modifiers?: readonly Node[];
  readonly parseDiagnostics?: readonly unknown[];
}
interface Compiler {
  readonly SyntaxKind: Readonly<Record<string, number>>;
  readonly ScriptKind: Readonly<Record<string, number>>;
  readonly ScriptTarget: Readonly<Record<string, number>>;
  readonly NodeFlags: Readonly<Record<string, number>>;
  createSourceFile(name: string, text: string, target: number, parent: boolean, kind: number): Node;
  forEachChild(node: Node, cb: (node: Node) => void): void;
}
let cached: Compiler | null | undefined;
function compiler(): Compiler | null {
  if (cached !== undefined)
    return cached;
  const req = createRequire(import.meta.url);
  for (const relative of [
    '../../../../web/node_modules/typescript/lib/typescript.js',
    '../../../../../web/node_modules/typescript/lib/typescript.js'
  ]) {
    try {
      const api = req(fileURLToPath(new URL(relative, import.meta.url))) as Compiler;
      if (typeof api.createSourceFile === 'function' && typeof api.forEachChild === 'function' && api.SyntaxKind && api.ScriptKind)
        return cached = api;
    } catch {/* Optional web compiler absent: preserve the bounded legacy extractor. */ }
  }
  return cached = null;
}
export function astAvailable() {
  return compiler() !== null;
}

/** Admit only operators proven by the existing parser. A slash in a regex,
 * a less-than in JSX, or malformed syntax must not become lexical code. */
export function arithmeticOperatorOffsets(src: string, file: string): ReadonlySet<number> {
  const offsets = new Set<number>();
  const ts = compiler();
  if (!ts || src.length > 256 * 1024 || !/[\/<]/.test(src))
    return offsets;

  try {
    const kind = /\.tsx$/i.test(file)
      ? ts.ScriptKind.TSX
      : /\.jsx$/i.test(file)
        ? ts.ScriptKind.JSX
        : /\.(?:[cm]?ts)$/i.test(file)
          ? ts.ScriptKind.TS
          : ts.ScriptKind.JS;
    const source = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind);
    if (source.parseDiagnostics?.length)
      return offsets;

    const stack = [source];
    let visits = 0;
    while (stack.length) {
      if (++visits > 32000)
        return new Set<number>();
      const node = stack.pop()!;
      const operator = node.operatorToken;
      if (node.kind === ts.SyntaxKind.BinaryExpression && operator &&
          [ts.SyntaxKind.SlashToken, ts.SyntaxKind.SlashEqualsToken,
            ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
            ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.LessThanLessThanEqualsToken
          ].includes(operator.kind)) {
        const start = operator.getStart(source);
        for (let i = start; i < operator.end; i++)
          if (src[i] === "/" || src[i] === "<")
            offsets.add(i);
      }
      ts.forEachChild(node, child => {
        stack.push(child);
      });
    }
    return offsets;
  } catch {
    return new Set<number>();
  }
}
type Declared = (spec: string, name: 'react' | 'p5') => boolean;
type Imported = (spec: string, name: string) => Component | undefined;
const kinds: Readonly<Record<string, CreativeKind>> = {
  svg: 'canvas',
  canvas: 'canvas',
  g: 'group',
  defs: 'group',
  path: 'geometry',
  rect: 'geometry',
  circle: 'geometry',
  ellipse: 'geometry',
  line: 'geometry',
  polygon: 'geometry',
  polyline: 'geometry',
  text: 'object',
  image: 'image',
  img: 'image',
  video: 'video',
  audio: 'audio',
  linearGradient: 'material',
  radialGradient: 'material',
  filter: 'effect',
  mask: 'effect',
  clipPath: 'effect',
  animate: 'motion',
  animateTransform: 'motion',
  animateMotion: 'motion',
  set: 'motion'
};
const drawMethods = new Set([
  'createCanvas',
  'rect',
  'ellipse',
  'circle',
  'line',
  'triangle',
  'image',
  'text',
  'background',
  'fill',
  'stroke',
  'clear',
  'noFill',
  'noStroke',
  'translate',
  'rotate',
  'scale',
  'push',
  'pop',
  'beginShape',
  'vertex',
  'endShape'
]);
const LIMIT = 128;

/** Augment existing extraction with actual AST evidence, not a second graph.
 * Native JSX is syntactic even when React isn't a declared dependency (e.g.
 * Preact or an alternative JSX transform). Never infer runtime component count. */
export function extractAst(src: string, file: string, loc: (a: number, b: number) => GraphSourceLocation, base: number, jsx: boolean, declared: Declared, resolveImported: Imported): CreativeExtraction {
  const out: CreativeExtraction = {
    components: [],
    relations: [],
    exports: [],
    references: [],
    styleBindings: [],
    partial: false
  };
  const ts = compiler();
  if (!ts) {
    out.partial = true;
    return out;
  }
  const is = (n: Node | undefined, k: string) => !!n && n.kind === ts.SyntaxKind[k];
  const ident = (n?: Node) => is(n, 'Identifier') ? n?.text : undefined;
  const literal = (n?: Node) => is(n, 'StringLiteral') || is(n, 'NoSubstitutionTemplateLiteral') ? n?.text : undefined;
  const children = (n: Node) => {
    const result: Node[] = [];
    ts.forEachChild(n, v => {
      result.push(v);
    });
    return result;
  };
  const unwrap = (n: Node | undefined): Node | undefined => {
    while (n && (is(n, 'ParenthesizedExpression') || is(n, 'AsExpression') || is(n, 'SatisfiesExpression') || is(n, 'NonNullExpression')))
      n = n.expression;
    return n;
  };
  let sf: Node;
  try {
    sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, jsx ? (/\.tsx$/i.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX) : /\.(?:[cm]?ts)$/i.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  }
  catch {
    out.partial = true;
    return out;
  }
  if (sf.parseDiagnostics?.length) {
    out.partial = true;
    return out;
  }
  const position = (n: Node) => loc(base + n.getStart(sf), base + n.end);
  const byKey = new Map<string, Component>();
  const add = (n: Node, name: string, kind: CreativeKind, api: string): Component | undefined => {
    const location = position(n),
      key = file + ':' + location.start,
      old = byKey.get(key);
    if (old)
      return old;
    if (out.components.length >= LIMIT) {
      out.partial = true;
      return;
    }
    const item = {
      key,
      name,
      kind,
      api,
      location
    };
    byKey.set(key, item);
    out.components.push(item);
    return item;
  };
  const rel = (a: Component | undefined, b: Component | undefined, kind: Relation['kind'], n: Node) => {
    if (!a || !b || a.key === b.key)
      return;
    if (out.relations.length >= 512) {
      out.partial = true;
      return;
    }
    out.relations.push({
      from: a.key,
      to: b.key,
      kind,
      location: position(n)
    });
  };
  // Scope safety: collect all binding names, not property names. Direct bridge
  // evidence is disabled for a spelling if that global is shadowed anywhere.
  const declaredNames = new Set<string>(),
    p5Names = new Set<string>(),
    importedComponents = new Map<string, Component>();
  const collectName = (n?: Node) => {
    const name = ident(n);
    if (name) {
      declaredNames.add(name);
      return;
    }
    if (n && (is(n, 'ObjectBindingPattern') || is(n, 'ArrayBindingPattern')))
      for (const e of n.elements ?? [])
        collectName(e.name);
  };
  const walk = (root: Node, visit: (n: Node) => void) => {
    const stack = [root];
    let visits = 0;
    while (stack.length) {
      if (++visits > 32000) {
        out.partial = true;
        return false;
      }
      const n = stack.pop()!;
      visit(n);
      const next = children(n);
      for (let j = next.length - 1; j >= 0; j--)
        stack.push(next[j]);
    }
    return true;
  };
  if (!walk(sf, n => {
    if ([
      'VariableDeclaration',
      'Parameter',
      'FunctionDeclaration',
      'FunctionExpression',
      'ClassDeclaration',
      'ClassExpression',
      'ImportClause',
      'ImportSpecifier',
      'NamespaceImport',
      'BindingElement',
      'EnumDeclaration'
    ].some(k => is(n, k)))
      collectName(n.name);
    if (is(n, 'ImportDeclaration') && !n.importClause?.isTypeOnly) {
      const spec = literal(n.moduleSpecifier),
        name = ident(n.importClause?.name);
      if (spec && name && declared(spec, 'p5'))
        p5Names.add(name);
      if (spec && is(n.importClause?.namedBindings, 'NamedImports'))
        for (const binding of n.importClause?.namedBindings?.elements ?? []) {
          if (binding.isTypeOnly)
            continue;
          const local = ident(binding.name),
            original = ident(binding.propertyName) ?? local;
          if (!local || !original)
            continue;
          const item = resolveImported(spec, original);
          if (item?.api === 'jsx.component')
            importedComponents.set(local, item);
        }
    }
  }))
    return out;
  const bridge = (raw: Node | undefined): {
    kind: 'asset' | 'parameter';
    value: string
  } | undefined => {
    const n = unwrap(raw);
    if (!n || !is(n, 'PropertyAccessExpression') && !is(n, 'ElementAccessExpression'))
      return;
    const object = unwrap(n.expression);
    if (!object)
      return;
    let name = ident(object);
    if (is(object, 'PropertyAccessExpression') && ident(object.expression) === 'window' && !declaredNames.has('window'))
      name = ident(object.name);
    else if (name && declaredNames.has(name))
      return;
    if (name !== 'CODRAW_ASSETS' && name !== 'CODRAW_PARAMETERS')
      return;
    const value = is(n, 'PropertyAccessExpression') ? ident(n.name) : literal(n.argumentExpression);
    return value ? { kind: name === 'CODRAW_ASSETS' ? 'asset' : 'parameter', value } : undefined;
  };
  const reference = (item: Component | undefined, raw: Node | undefined) => {
    if (!item || !raw)
      return;
    const found = bridge(raw);
    if (!found)
      return;
    if (out.references.length >= 512) {
      out.partial = true;
      return;
    }
    out.references.push({
      from: item.key,
      ...found,
      location: position(raw)
    });
  };
  // Direct module-scope component definitions with a syntactically direct JSX
  // return. Do not link an arbitrary upper-case tag to a guessed definition.
  const definitions = new Map<string, Component>(),
    roots = new Map<Node, Component>();
  const jsxNode = (n?: Node) => is(n, 'JsxElement') || is(n, 'JsxSelfClosingElement') || is(n, 'JsxFragment');
  const jsxReturn = (fn: Node) => {
    const body = unwrap(fn.body);
    if (!body)
      return;
    if (jsxNode(body))
      return body;
    const returns = (body.statements ?? []).filter(n => is(n, 'ReturnStatement'));
    if (returns.length === 1) {
      const value = unwrap(returns[0].expression);
      if (jsxNode(value))
        return value;
    }
  };
  const register = (nameNode: Node | undefined, fn: Node, exported: boolean) => {
    const name = ident(nameNode);
    if (!name || !nameNode || !/[A-Z]/.test(name[0]))
      return;
    const root = jsxReturn(fn);
    if (!root)
      return;
    const item = add(fn, name, 'component', 'jsx.component');
    if (item) {
      definitions.set(name, item);
      roots.set(root, item);
      if (exported)
        out.exports.push(item);
    }
  };
  const namedExport = (n: Node) => !!n.modifiers?.some(m => is(m, 'ExportKeyword')) && !n.modifiers?.some(m => is(m, 'DefaultKeyword'));
  if (jsx)
    for (const statement of sf.statements ?? []) {
      if (is(statement, 'FunctionDeclaration'))
        register(statement.name, statement, namedExport(statement));
      else if (is(statement, 'VariableStatement') && ((statement.declarationList?.flags ?? 0) & ts.NodeFlags.Const) !== 0) {
        for (const declaration of statement.declarationList?.declarations ?? []) {
          const init = unwrap(declaration.initializer);
          if (init && (is(init, 'ArrowFunction') || is(init, 'FunctionExpression')))
            register(declaration.name, init, namedExport(statement));
        }
      }
    }
  if (jsx) {
    const pending: {
      item: Component;
      name: string;
      n: Node
    }[] = [];
    // Track enclosing JSX element using a stack; expressions may contain more JSX.
    const queue: {
      node: Node;
      parent?: Component
    }[] = [{ node: sf }];
    let visited = 0;
    while (queue.length) {
      if (++visited > 32000) {
        out.partial = true;
        break;
      }
      const { node, parent } = queue.pop()!;
      let owner = parent;
      if (jsxNode(node)) {
        const open = is(node, 'JsxElement') ? node.openingElement : node;
        const tag = ident(open?.tagName),
          attrs = open?.attributes?.properties ?? [];
        const id = attrs.find(a => is(a, 'JsxAttribute') && ident(a.name) === 'id');
        const label = literal(id?.initializer) ?? tag ?? 'Fragment';
        const kind = tag && Object.hasOwn(kinds, tag) ? kinds[tag] : 'component';
        const item = add(node, label, kind, 'jsx.' + (tag ?? 'fragment'));
        if (item) {
          if (id && literal(id.initializer))
            item.markupId = literal(id.initializer);
          rel(roots.get(node) ?? parent, item, 'scene-member', node);
          owner = item;
          if (tag && /^[A-Z]/.test(tag))
            pending.push({
              item,
              name: tag,
              n: node
            });
          for (const a of attrs)
            if (is(a, 'JsxAttribute')) {
              const value = a.initializer;
              if (is(value, 'JsxExpression'))
                reference(item, value?.expression);
              else if (['src', 'href'].includes(ident(a.name) ?? '')) {
                const spec = literal(value);
                if (spec && spec.length <= 2048 && !/^[#\/]|^[a-z][a-z0-9+.-]*:/i.test(spec) && out.references.length < 512)
                  out.references.push({
                    from: item.key,
                    kind: 'member',
                    value: spec,
                    location: position(value!)
                  });
              }
            }
        }
      }
      const next = children(node);
      for (let j = next.length - 1; j >= 0; j--)
        queue.push({ node: next[j], parent: owner });
    }
    // Only link to unambiguous module definitions; a local variable/parameter
    // using the same name anywhere makes this conservative link unavailable.
    const counts = new Map<string, number>();
    walk(sf, n => {
      if ([
        'VariableDeclaration',
        'Parameter',
        'FunctionDeclaration',
        'FunctionExpression',
        'ClassDeclaration',
        'ImportClause',
        'ImportSpecifier',
        'NamespaceImport',
        'BindingElement'
      ].some(k => is(n, k))) {
        const name = ident(n.name);
        if (name)
          counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    });
    for (const p of pending)
      if (counts.get(p.name) === 1)
        rel(p.item, definitions.get(p.name) ?? importedComponents.get(p.name), 'jsx-component', p.n);
  }
  // p5 instance mode: inspect only a direct, declared import with an inline
  // callback and direct setup/draw assignments. Nested arbitrary closures are
  // intentionally not followed. Same binding offset as the legacy const node.
  for (const statement of sf.statements ?? []) {
    if (!is(statement, 'VariableStatement') || !((statement.declarationList?.flags ?? 0) & ts.NodeFlags.Const))
      continue;
    for (const declaration of statement.declarationList?.declarations ?? []) {
      const name = ident(declaration.name),
        init = unwrap(declaration.initializer);
      if (!name || !declaration.name || !init || !is(init, 'NewExpression') || !p5Names.has(ident(init.expression) ?? ''))
        continue;
      const callback = unwrap(init.arguments?.[0]);
      if (!callback || !is(callback, 'ArrowFunction') && !is(callback, 'FunctionExpression'))
        continue;
      const param = ident(callback.parameters?.[0]?.name);
      if (!param || callback.parameters?.length !== 1 || !callback.body || !is(callback.body, 'Block'))
        continue;
      const instance = add(declaration.name, name, 'canvas', 'p5.instance');
      if (!instance)
        continue;
      let rebound = false;
      const bound = (n: Node | undefined): boolean => ident(n) === param || !!n && (is(n, 'ObjectBindingPattern') || is(n, 'ArrayBindingPattern')) && (n.elements ?? []).some(e => bound(e.name));
      if (!walk(callback.body, n => {
        if (['VariableDeclaration', 'Parameter', 'FunctionDeclaration', 'FunctionExpression', 'ClassDeclaration', 'BindingElement'].some(k => is(n, k)) && bound(n.name))
          rebound = true;
        if (is(n, 'BinaryExpression') && ident(n.left) === param)
          rebound = true;
      }) || rebound) {
        out.partial = true;
        continue;
      }
      // The direct instance parameter is the only receiver we trust. Reject
      // shadowing declarations anywhere inside each lifecycle callback.
      for (const entry of callback.body.statements ?? []) {
        const assignment = entry.expression;
        if (!is(entry, 'ExpressionStatement') || !assignment || !is(assignment, 'BinaryExpression') || !is(assignment.operatorToken, 'EqualsToken') || !assignment.left || !is(assignment.left, 'PropertyAccessExpression') || ident(assignment.left.expression) !== param)
          continue;
        const phase = ident(assignment.left.name),
          fn = unwrap(assignment.right);
        if (!phase || !['setup', 'draw', 'preload'].includes(phase) || !fn || !is(fn, 'ArrowFunction') && !is(fn, 'FunctionExpression') || fn.parameters?.length || !fn.body || !is(fn.body, 'Block'))
          continue;
        const motion = add(assignment.left, phase, phase === 'draw' ? 'motion' : 'component', 'p5.' + phase);
        rel(instance, motion, 'scene-member', assignment);
        for (const stmt of fn.body.statements ?? []) {
          const call = stmt.expression;
          if (!is(stmt, 'ExpressionStatement') || !call || !is(call, 'CallExpression') || !call.expression || !is(call.expression, 'PropertyAccessExpression') || ident(call.expression.expression) !== param)
            continue;
          const method = ident(call.expression.name);
          if (!method || !drawMethods.has(method))
            continue;
          const draw = add(call, method, 'draw', 'p5.' + method);
          rel(motion, draw, 'scene-member', call);
          rel(draw, instance, 'draw-target', call);
          for (const arg of call.arguments ?? [])
            reference(draw, arg);
        }
      }
    }
  }
  return out;
}

/** Static, bounded extraction from Codraw Source members; never executes author code. */
import { forwardIndexOf, importStatements, blankBlockComments } from './common.js';
import { scriptBlocks } from './page-safety.js';
export interface ExtractedImport {
  spec: string; 
  names: string[]; 
  line: number; 
  locals?: Record<string, string>;
  exported?: Record<string, string>; 
  reexport?: boolean; 
  dynamic?: boolean;
  kind?: 'module' | 'script' | 'style' | 'asset';
}
export interface ExtractedSymbol { 
  name: string; 
  kind: string; 
  line: number; 
  default?: boolean 
}
export interface ExtractionResult { 
  imports: ExtractedImport[]; 
  symbols: ExtractedSymbol[]; 
  truncated?: boolean 
}
type LineAt = (offset: number) => number;
const all = (re: RegExp, s: string) => [...s.matchAll(re)];
const LIMIT = 128;
function bounded(imports: ExtractedImport[], symbols: ExtractedSymbol[]): ExtractionResult {
  const truncated = imports.length > LIMIT || symbols.length > LIMIT;
  return { 
    imports: imports.slice(0, LIMIT), 
    symbols: symbols.slice(0, LIMIT), 
    ...(truncated ? { truncated: true } : {}) 
  };
}
const lineIndex = (src: string): LineAt => {
  const starts = [0];
  for (let i = 0; i < src.length; i++) 
    if (src.charCodeAt(i) === 10) 
      starts.push(i + 1);
  return (offset: number) => {
    let lo = 0, 
      hi = starts.length - 1;
    while (lo < hi) { 
      const mid = (lo + hi + 1) >> 1; 
      if (starts[mid] <= offset) 
        lo = mid; 
      else 
        hi = mid - 1; 
    }
    return lo + 1;
  };
};

const blank = (s: string) => s.replace(/[^\n]/g, ' ');
// Strip comments while keeping offsets (so line numbers stay right). Strings are stepped over, so a
// '/*' inside one (app.use('/api/*', cors())) doesn't start a comment that swallows the code after it.
const stripCStyle = (src: string) => {
  let out = '';
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      // quotes end at the line's end, backticks can span lines
      let j = i + 1;
      while (j < src.length && src[j] !== c && (c === '`' || src[j] !== '\n')) 
        j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    let end = -1;
    // an unclosed /* runs to the end (looking for */ again from every later /* would take quadratic time)
    if (c === '/' && src[i + 1] === '*') { 
      end = src.indexOf('*/', i + 2); 
      end = end < 0 ? src.length : end + 2; 
    }
    else if (c === '/' && src[i + 1] === '/' && !/[:\\]/.test(src[i - 1] || '')) { 
      end = src.indexOf('\n', i); 
      if (end < 0) 
        end = src.length; 
    }
    if (end >= 0) { 
      out += blank(src.slice(i, end)); 
      i = end; 
      continue; 
    }
    out += c;
    i++;
  }
  return out;
};

function parseImportClause(clause: string) {
  const names: string[] = [];
  const locals: Record<string, string> = {};
  const c = clause.replace(/^type\s+/, '').trim();
  const brace = /\{([^}]*)\}/.exec(c);
  if (brace) 
    for (const part of brace[1].split(',')) {
      const [orig, alias] = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).map((s) => s?.trim());
      if (orig) { 
        names.push(orig); 
        locals[alias || orig] = orig; 
      }
    }
  const head = c.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
  const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(head);
  if (ns) 
    locals[ns[1]] = '*';
  const def = /^([A-Za-z_$][\w$]*)/.exec(head);
  if (def && def[1] !== 'as') { 
    names.push('default'); 
    locals[def[1]] = 'default'; 
  }
  return { names, locals };
}

/**
 * `export * from '…'`, `export * as ns from '…'` and `export { … } from '…'` (also `export type`), as
 * { index, what, spec }: what /\bexport\s+(?:type\s+)?(\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+["']([^"'\n]+)["']/g
 * matches, with the "}" that ends each list found by reading forward once.
 */
function reexports(code: string): { 
  index: number; 
  what: string; 
  spec: string; 
  end?: number 
}[] {
  const out: { 
    index: number; 
    what: string; 
    spec: string; 
    end?: number 
  }[] = [];
  const nextClose = forwardIndexOf(code, '}');
  const star = /(\*(?:\s+as\s+\w+)?)\s+from\s+["']([^"'\n]+)["']/y;
  const from = /\s+from\s+["']([^"'\n]+)["']/y;
  let end = 0, 
    memoAt = -1;
  let memo: { 
    spec: string; 
    end: number 
  } | null = null;
  for (const h of code.matchAll(/\bexport\s+(?:type\s+)?(?=[*{])/g)) {
    if (h.index < end) 
      continue;
    const p = h.index + h[0].length;
    if (code[p] === '*') {
      star.lastIndex = p;
      const m = star.exec(code);
      if (m) { 
        out.push({ 
          index: h.index, 
          what: m[1], 
          spec: m[2] 
        }); 
        end = star.lastIndex; 
      }
      continue;
    }
    const close = nextClose(p);
    if (close < 0) 
      break;
    // lists that start further back but end at the same "}" share what follows it
    if (close !== memoAt) { 
      memoAt = close; 
      from.lastIndex = close + 1; 
      const m = from.exec(code); 
      memo = m && { spec: m[1], end: from.lastIndex }; 
    }
    if (!memo) 
      continue;
    out.push({ 
      index: h.index, 
      what: code.slice(p, close + 1), 
      spec: memo.spec, 
      end: memo.end 
    });
    end = memo.end;
  }
  return out;
}

/**
 * The name or { … } a require() at `i` is assigned to, as in /(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?$/
 * on the text from `floor` up to it, or null. Read backwards from the require, so its cost is the length of
 * what it reads, however long the list.
 */
function requireBinding(code: string, i: number, floor: number): string | null {
  const space = (k: number) => k > floor && /\s/.test(code[k - 1]);
  const keywordBefore = (k: number) => { // `const`, `let` or `var`, then whitespace, end at k
    let v = k;
    while (space(v)) 
      v--;
    return v < k && ((v - 5 >= floor && code.slice(v - 5, v) === 'const') || (v - 3 >= floor && /^(?:let|var)$/.test(code.slice(v - 3, v))));
  };
  let k = i;
  while (space(k)) 
    k--;
  if (k < i && k - 5 >= floor && code.slice(k - 5, k) === 'await') { 
    k -= 5; 
    while (space(k)) 
      k--; 
  }
  if (k <= floor || code[k - 1] !== '=') 
    return null;
  let b = k - 1;
  while (space(b)) 
    b--;
  if (b > floor && code[b - 1] === '}') {
    // the first "{" after the "}" before this one that follows const, let or var
    const opens = [];
    for (let j = b - 2; j >= floor && code[j] !== '}'; j--) 
      if (code[j] === '{') 
        opens.push(j);
    for (let o = opens.length - 1; o >= 0; o--) 
      if (keywordBefore(opens[o])) 
        return code.slice(opens[o], b);
    return null;
  }
  let w = b;
  while (w > floor && /[\w$]/.test(code[w - 1])) 
    w--;
  return w < b && /[A-Za-z_$]/.test(code[w]) && keywordBefore(w) ? code.slice(w, b) : null;
}


export function extractJs(src: string): ExtractionResult {
  const code = stripCStyle(src);
  const at = lineIndex(code);
  const imports: ExtractedImport[] = [];
  // (patterns here start at a line, ; or } and keep their gaps bounded: an unbounded \s* or [^…]* tried from
  // every blank line or every "{" of a large file takes quadratic time. A list of names has no length limit:
  // generated API clients import and re-export thousands of characters of them, so the end of a list is found
  // by reading forward once, never by a pattern tried from every "import" or "{")
  for (const s of importStatements(code, /(?:^|[;\n}])[ \t]*import\b(?=\s)/g)) 
    imports.push({ 
      spec: s.spec, 
      ...parseImportClause(s.clause), 
      line: at(s.index + (code[s.index] === '\n' ? 1 : 0)) 
    });
  for (const m of all(/(?:^|[;\n])[ \t]*import\s+["']([^"'\n]+)["']/g, code)) 
    imports.push({ 
      spec: m[1], 
      names: [], 
      line: at(m.index + (code[m.index] === '\n' ? 1 : 0)) 
    });
  for (const m of reexports(code)) {
    // `export { a as b } from` → exported { b: 'a' }, the names this file passes on
    const clause = m.what.startsWith('{') ? parseImportClause(m.what) : null;
    imports.push({ 
      spec: m.spec, 
      names: clause ? clause.names : [], 
      ...(clause ? { exported: clause.locals } : {}), 
      line: at(m.index), 
      reexport: true 
    });
  }
  let lineStart = 0, 
    read = 0, 
    prevEnd = 0;
  for (const m of all(/\brequire\(\s*["']([^"'\n]+)["']\s*\)/g, code)) {
    // `const usersRouter = require('./users')` / `const { a, b: c } = require(…)` bind local names
    for (; read < m.index; read++) 
      if (code.charCodeAt(read) === 10) 
        lineStart = read + 1;
    const bind = requireBinding(code, m.index, Math.max(lineStart, prevEnd));
    prevEnd = m.index + m[0].length;
    const locals: Record<string, string> = {};
    if (bind?.startsWith('{')) 
      for (const part of bind.slice(1, -1).split(',')) { 
        const [orig, alias] = part.trim().split(/\s*:\s*/); 
        if (orig) 
          locals[(alias || orig).trim()] = orig.trim(); 
      }
    else if (bind) 
      locals[bind] = 'default';
    imports.push({ 
      spec: m[1], 
      names: Object.values(locals), 
      locals, 
      line: at(m.index) 
    });
  }
  for (const m of all(/\bimport\(\s*["']([^"'\n]+)["']\s*\)/g, code)) 
    imports.push({ 
      spec: m[1], 
      names: [], 
      line: at(m.index), 
      dynamic: true 
    });

  const symbols: ExtractedSymbol[] = [];
  const seen = new Set<string>();
  const addSym = (name: string, kind: string, idx: number, isDefault: boolean) => {
    const key = name + (isDefault ? '#d' : '');
    if (seen.has(key)) 
      return;
    seen.add(key);
    symbols.push({ 
      name, 
      kind, 
      line: at(idx), 
      ...(isDefault ? { default: true } : {}) 
    });
  };
  for (const m of all(/^[ \t]*export\s+(default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm, code)) {
    const kind = m[2].startsWith('function') ? 'function' : ['const', 'let', 'var'].includes(m[2]) ? 'const' : m[2];
    addSym(m[3], kind, m.index, !!m[1]);
  }
  for (const m of all(/^[ \t]*export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/gm, code)) {
    if (!['function', 'class', 'async'].includes(m[1])) 
      addSym(m[1], 'default', m.index, true);
  }
  for (const m of all(/^[ \t]*export\s*\{([^}]*)\}\s*;?\s*$/gm, code)) {
    for (const part of m[1].split(',')) {
      const [orig, alias] = part.trim().split(/\s+as\s+/);
      if (orig) 
        addSym((alias || orig).trim(), 'export', m.index, (alias || '').trim() === 'default');
    }
  }
  // CommonJS module exports
  for (const m of all(/^[ \t]*module\.exports\s*=\s*([A-Za-z_$][\w$]*)?/gm, code)) 
    addSym(m[1] || 'module.exports', 'default', m.index, true);


  // Local scene functions, classes and named values matter even when not exported.
  for (const m of all(/(?:^|[;\n}])[ \t]*(?:async\s+)?(function\*?|class|const|let|var)[ \t]+([A-Za-z_$][\w$]*)/g, code)) {
    if (symbols.some(s => s.name === m[2])) 
      continue;
    addSym(m[2], m[1].startsWith('function') ? 'function' : m[1], m.index + (code[m.index] === '\n' ? 1 : 0), false);
    if (symbols.length > LIMIT) 
      break;
  }
  return bounded(imports, symbols);
}

function memberRef(spec: string): string {
  return /^(?:[a-z][a-z0-9+.-]*:|\/|\.)/i.test(spec) ? spec : './' + spec;
}
function cssImports(src: string): ExtractedImport[] {
  const code = blankBlockComments(src), 
    at = lineIndex(code);
  const imports: ExtractedImport[] = [];
  for (const m of code.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"\n]+)"|'([^'\n]+)'|([^\s;()]+))/g)) {
    imports.push({
      spec: memberRef(m[1] ?? m[2] ?? m[3]),
      names: [],
      line: at(m.index),
      kind: 'style'
    });
    if (imports.length > LIMIT) 
      return imports;
  }
  for (const m of code.matchAll(/\burl\(\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s()]+))\s*\)/g)) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (/^(?:data:|#)/i.test(spec)) 
      continue;
    imports.push({
      spec: memberRef(spec),
      names: [],
      line: at(m.index),
      kind: 'asset'
    });
    if (imports.length > LIMIT) 
      break;
  }
  return imports;
}
function attribute(attrs: string, name: string): string | undefined {
  const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i').exec(attrs);
  return m?.[1] ?? m?.[2] ?? m?.[3];
}
function extractHtml(src: string): ExtractionResult {
  const imports: ExtractedImport[] = [], 
    symbols: ExtractedSymbol[] = [];
  const at = lineIndex(src);
  let markup = src;
  let truncated = false;
  // The existing HTML script scanner preserves original offsets and ignores comments.
  // Rebuild the masked markup once, not once per script.
  const fragments: string[] = [];
  let from = 0;
  for (const block of scriptBlocks(src)) {
    const end = src.indexOf('>', block.end);
    const after = end < 0 ? src.length : end + 1;
    fragments.push(src.slice(from, block.start), blank(src.slice(block.start, after)));
    from = after;
    const spec = attribute(block.attrs, 'src');
    const type = (attribute(block.attrs, 'type') ?? '').toLowerCase();
    if (spec) 
      imports.push({
        spec: memberRef(spec),
        names: [],
        line: at(block.start),
        kind: 'script'
      });
    else if (['', 'module', 'text/javascript', 'application/javascript', 'text/babel', 'text/jsx', 'text/typescript'].includes(type)) {
      const r = extractJs(block.body), 
        offset = at(block.open) - 1;
      imports.push(...r.imports.map(i => ({ ...i, line: i.line + offset })));
      symbols.push(...r.symbols.map(i => ({ ...i, line: i.line + offset })));
      truncated ||= !!r.truncated;
    }
    if (imports.length > LIMIT || symbols.length > LIMIT) { 
      truncated = true; 
      break; 
    }
  }
  fragments.push(src.slice(from));
  markup = fragments.join('').replace(/<!--[\s\S]*?(?:-->|$)/g, blank);
  for (const m of markup.matchAll(/<(link|img|audio|video|source)\b([^<>]{0,4096})>/gi)) {
    const tag = m[1].toLowerCase();
    const spec = attribute(m[2], tag === 'link' ? 'href' : 'src');
    if (!spec || /^(?:data:|#)/i.test(spec)) 
      continue;
    const rel = attribute(m[2], 'rel') ?? '';
    if (tag === 'link' && !/(?:^|\s)(?:stylesheet|modulepreload|preload)(?:\s|$)/i.test(rel)) 
      continue;
    imports.push({
      spec: memberRef(spec),
      names: [],
      line: at(m.index),
      kind: tag === 'link' && rel === 'stylesheet' ? 'style' : 'asset'
    });
    if (imports.length > LIMIT) 
      break;
  }
  const result = bounded(imports, symbols);
  return truncated ? { ...result, truncated: true } : result;
}
/** Only the browser-oriented formats Codraw authors are parsed. Other members are opaque. */
export function extractSource(src: string, filePath: string): ExtractionResult {
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(filePath)) 
    return extractJs(src);
  if (/\.html?$/i.test(filePath)) 
    return extractHtml(src);
  if (/\.css$/i.test(filePath)) 
    return bounded(cssImports(src), []);
  return { imports: [], symbols: [] };
}

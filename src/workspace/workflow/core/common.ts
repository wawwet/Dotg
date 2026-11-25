// Pure shared helpers retained for the source projection and viewer. No repository discovery or filesystem access.
export const toPosix = (p: string) => p.replace(/\\/g, '/');
// ---------- globs ----------

const GLOB_CHARS = /[*?{[]/;
// Limits on a pattern, so a careless or hostile one can't make matching slow: its length, its wildcards and
// its {a,b} groups (each adds alternatives every path is tried against)
export const GLOB_LIMITS = { 
  length: 300, 
  wildcards: 12, 
  braces: 8 
};

/** Why a glob can't be used, in plain words, or null when it's fine. */
export function globProblem(glob: unknown) {
  if (typeof glob !== 'string') 
    return 'it is not text';
  if (glob.length > GLOB_LIMITS.length) 
    return `it is longer than ${GLOB_LIMITS.length} characters`;
  const g = tidyGlob(glob);
  if ((g.match(/\*+|\?/g) || []).length > GLOB_LIMITS.wildcards) 
    return `it has more than ${GLOB_LIMITS.wildcards} wildcards (* or ?)`;
  if ((g.match(/\{/g) || []).length > GLOB_LIMITS.braces) 
    return `it has more than ${GLOB_LIMITS.braces} {…} groups`;
  try { 
    globToRegExp(g); 
    globToRegExp(g + '/**'); 
  } catch (e) { 
    return (e as { 
      globProblem?: string 
    }).globProblem || 'it is not a pattern this map understands'; 
  }
  return null;
}
/** The glob as matched: forward slashes, no leading ./ or trailing /, and repeated ** segments folded into one. */
const tidyGlob = (glob: string) => toPosix(glob).replace(/^\.\//, '').replace(/\/$/, '').replace(/(^|\/)\*\*(?:\/\*\*)+(?=\/|$)/g, '$1**').replace(/\*{3,}/g, '**');
const globError = (msg: string) => Object.assign(new Error(msg), { globProblem: msg });

export function globToRegExp(glob: string) {
  const g = tidyGlob(glob);
  let re = '';
  let braces = 0;
  for (let i = 0; i < g.length;) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const atStart = i === 0 || g[i - 1] === '/';
        const atEnd = i + 2 === g.length || g[i + 2] === '/';
        if (atStart && atEnd) {
          if (i + 2 === g.length) { 
            re += '.*'; 
            i += 2; 
          }
          else { 
            re += '(?:.*/)?'; 
            i += 3; 
          }
          continue;
        }
        re += '.*'; 
        i += 2; 
        continue;
      }
      re += '[^/]*'; 
      i++; 
      continue;
    }
    if (c === '?') { 
      re += '[^/]'; 
      i++; 
      continue; 
    }
    if (c === '{') { 
      braces++; 
      re += '(?:'; 
      i++; 
      continue; 
    }
    if (c === '}' && braces) { 
      braces--; 
      re += ')'; 
      i++; 
      continue; 
    }
    if (c === ',' && braces) { 
      re += '|'; 
      i++; 
      continue; 
    }
    // a whole segment like [id], [...slug] or [[...slug]] is a folder name (Next.js, SvelteKit), not a character class
    if (c === '[' && (i === 0 || g[i - 1] === '/')) {
      const end = g.indexOf('/', i) < 0 ? g.length : g.indexOf('/', i);
      const seg = g.slice(i, end);
      if (/^\[\[?(\.\.\.)?[A-Za-z_$][\w$-]*\]\]?$/.test(seg)) { 
        re += seg.replace(/[.[\]$\\]/g, '\\$&'); 
        i = end; 
        continue; 
      }
    }
    if (c === '[') {
      const j = g.indexOf(']', i + 1);
      if (j < 0) 
        throw globError('it has a "[" with no "]" to close it');
      const set = g.slice(i + 1, j).replace(/^!/, '^');
      if (!set || set === '^') 
        throw globError('it has an empty [] set');
      for (const [, a, b] of set.matchAll(/(.)-(.)/g)) 
        if (a > b) 
          throw globError(`its range [${a}-${b}] runs backwards`);
      re += '[' + set.replace(/\\/g, '\\\\').replace(/\[/g, '\\[') + ']'; 
      i = j + 1; 
      continue;
    }
    re += c.replace(/[.+^$()|\\\][]/g, '\\$&');
    i++;
  }
  if (braces) 
    throw globError('it has a "{" with no "}" to close it');
  try { 
    return new RegExp('^' + re + '$'); 
  } catch { 
    throw globError('it is not a pattern this map understands'); 
  }
}

/**
 * Compile a glob. A pattern with no wildcards also matches everything under it as a directory. Throws an error
 * whose message says what's wrong (globProblem) when the pattern can't be used.
 */
export function compileGlob(glob: string) {
  const problem = globProblem(glob);
  if (problem) 
    throw globError(`"${String(glob).slice(0, 60)}" is not a valid pattern: ${problem}`);
  const g = tidyGlob(glob);
  const literalPrefix = g.split(GLOB_CHARS)[0];
  if (!GLOB_CHARS.test(g)) {
    return { 
      glob, 
      specificity: g.length, 
      test: (p: string) => p === g || p.startsWith(g + '/') 
    };
  }
  // A glob that names directories (src/components/{a,b}) also matches everything beneath them.
  const re = globToRegExp(g);
  const under = globToRegExp(g + '/**');
  return { 
    glob, 
    specificity: literalPrefix.length, 
    test: (p: string) => re.test(p) || under.test(p) 
  };
}

/**
 * JSON with comments and trailing commas (tsconfig.json, jsconfig.json…) as plain JSON text, in one pass over
 * the text: strings are kept as they are, comments and the commas before a closing } or ] are dropped. An
 * unclosed comment runs to the end, as it would for the tools that read these files.
 */
export function stripJsonComments(text: string) {
  const out: string[] = [];
  let i = 0, 
    start = 0, 
    lastComma = -1;
  const n = text.length;
  const flush = (to: number) => { 
    if (to > start) 
      out.push(text.slice(start, to)); 
  };
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 34) { // a string: copy through its closing quote
      i++;
      while (i < n) { 
        const d = text.charCodeAt(i); 
        if (d === 92) 
          i += 2; 
        else if (d === 34) { 
          i++; 
          break; 
        } else 
          i++; 
      }
      lastComma = -1;
    } else if (c === 47 && text.charCodeAt(i + 1) === 42) { // /* … */
      flush(i);
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      start = i;
    } else if (c === 47 && text.charCodeAt(i + 1) === 47) { // // …
      flush(i);
      const e = text.indexOf('\n', i + 2);
      i = e < 0 ? n : e;
      start = i;
    } else if (c === 44) { // a comma: remember where, in case a } or ] comes next
      flush(i); 
      start = i; 
      lastComma = out.length; 
      out.push(','); 
      i++; 
      start = i;
    } else if (c === 125 || c === 93) { // } or ]: a comma just before it (past whitespace and comments) goes
      if (lastComma >= 0) 
        out[lastComma] = '';
      lastComma = -1; 
      i++;
    } else {
      if (!(c === 32 || c === 9 || c === 10 || c === 13)) 
        lastComma = -1;
      i++;
    }
  }
  flush(n);
  return out.join('');
}

/**
 * [start, end] of every /* … *\/ comment, in one pass; an unclosed one runs to the end. (A lazy regex like
 * /\/\*[\s\S]*?\*\//g looks for the end again from every later "/*", which takes quadratic time.)
 */
export function blockComments(src: string) {
  const out: [number, number][] = [];
  for (let i = src.indexOf('/*'); i >= 0;) {
    const e = src.indexOf('*/', i + 2);
    const end = e < 0 ? src.length : e + 2;
    out.push([i, end]);
    i = e < 0 ? -1 : src.indexOf('/*', end);
  }
  return out;
}
/** The text with every /* … *\/ comment blanked to spaces (line breaks kept, so offsets and lines stay put). */
export function blankBlockComments(src: string) {
  let out = '', 
    from = 0;
  for (const [a, b] of blockComments(src)) { 
    out += src.slice(from, a) + src.slice(a, b).replace(/[^\n]/g, ' '); 
    from = b; 
  }
  return out + src.slice(from);
}

/**
 * s.indexOf(ch, from) for searches that start further along the text each time, as a scan from top to bottom
 * does: an answer still ahead of the next start is the answer again, so all the searches together read the text
 * once. (Searching afresh from every start would read a file of a thousand "{" and no "}" a thousand times;
 * capping each search instead loses anything longer than the cap.) A start behind the last one searches afresh.
 */
export function forwardIndexOf(s: string, ch: string) {
  let from0 = Infinity, 
    found = -1;
  return (from: number) => {
    if (from >= from0 && (found < 0 || found >= from)) 
      return found;
    from0 = from;
    return (found = s.indexOf(ch, from));
  };
}

const SPACE = /\s/;
/**
 * `import … from '…'` statements, as [{ index, clause, spec, end }], in time linear in the text's length however
 * long their lists of names are. One starts where `head` (a global pattern) matches, and the word import must end
 * the match. Its clause runs from there to the first ' " or ; and must end in `from` right before a quote; the
 * quoted module name follows. `spaced`: `from` has whitespace on both sides and the name stays on one line, as in
 * /import\s+(clause)\s+from\s+["']([^"'\n]+)["']/; otherwise /import\s+(clause)\s*from\s*["']([^"']+)["']/.
 * A statement that starts inside the one before it is skipped, as a regular expression's matches would be.
 */
export function importStatements(code: string, head: RegExp, { spaced = true } = {}) {
  const out: { 
    index: number; 
    clause: string; 
    spec: string; 
    end: number 
  }[] = [];
  const next = ["'", '"', ';'].map((ch) => forwardIndexOf(code, ch));
  const n = code.length;
  // what follows the clause that ends at `stop` (statements that start further back but end at the same
  // place share it, so it's worked out once)
  const tail = (stop: number) => {
    if (code[stop] === ';') 
      return null;
    let e = stop + 1;
    while (e < n && code[e] !== '"' && code[e] !== "'" && (!spaced || code[e] !== '\n')) 
      e++;
    if (e === stop + 1 || e >= n || code[e] === '\n') 
      return null;
    let s = stop;
    while (s > 0 && SPACE.test(code[s - 1])) 
      s--;
    if ((spaced && s === stop) || s < 4 || code.slice(s - 4, s) !== 'from') 
      return null;
    let t = s - 4;
    while (t > 0 && SPACE.test(code[t - 1])) 
      t--;
    if (spaced && t === s - 4) 
      return null;
    return { 
      clauseEnd: t, 
      spec: code.slice(stop + 1, e), 
      end: e + 1 
    };
  };
  let end = 0, 
    memoAt = -1;
  let memo: ReturnType<typeof tail> = null;
  for (const h of code.matchAll(head)) {
    if (h.index < end) 
      continue;
    let p = h.index + h[0].length;
    if (!SPACE.test(code[p] ?? '')) 
      continue;
    while (p < n && SPACE.test(code[p])) 
      p++;
    if (code[p] === '(') 
      continue; // a dynamic import, which loads a module when it runs
    let stop = -1;
    for (const f of next) { 
      const i = f(p); 
      if (i >= 0 && (stop < 0 || i < stop)) 
        stop = i; 
    }
    if (stop < 0) 
      break;
    if (stop !== memoAt) { 
      memoAt = stop; 
      memo = tail(stop); 
    }
    if (!memo || memo.clauseEnd <= p) 
      continue;
    out.push({ 
      index: h.index, 
      clause: code.slice(p, memo.clauseEnd), 
      spec: memo.spec, 
      end: memo.end 
    });
    end = memo.end;
  }
  return out;
}

/**
 * The top-level arguments of a JavaScript call whose "(" ends just before `start`, as strings: commas and
 * brackets inside strings, nested calls, objects and arrays don't split them. null when the call isn't
 * closed within `limit` characters (or a bracket doesn't match), so a stray "(" costs at most that much.
 * The list's `end` is the index of the closing ")".
 */
export function callArgs(src: string, start: number, limit = 4000) {
  const args: string[] = [];
  let depth = 0, 
    quote = '', 
    from = start;
  for (let i = start; i < Math.min(src.length, start + limit); i++) {
    const c = src[i];
    if (quote) { 
      if (c === '\\') 
        i++; 
      else if (c === quote) 
        quote = ''; 
      continue; 
    }
    if (c === '"' || c === "'" || c === '`') 
      quote = c;
    else if (c === '(' || c === '[' || c === '{') 
      depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth) { 
        depth--; 
        continue; 
      }
      if (c !== ')') 
        return null;
      args.push(src.slice(from, i));
      return Object.assign(args.filter((a) => a.trim()), { end: i });
    } else if (c === ',' && !depth) { 
      args.push(src.slice(from, i)); 
      from = i + 1; 
    }
  }
  return null;
}


/** Resolve only against the admitted Codraw source membership and declared dependencies. */
import path from 'node:path';
import type { SourceDefinition } from '../../../codraw/core/source.js';
export type Resolution = {
  file: string
} | {
  dependency: string
} | {
  unresolved: true
};
const P = path.posix;
const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts', '.json', '.css', '.html'];
export function createResolver(definition: Pick<SourceDefinition, 'files' | 'dependencies'>) {
  const members = new Set(definition.files.map(f => f.path));
  const dependencies = definition.dependencies ?? [];
  return (from: string, spec: string): Resolution => {
    if (!members.has(from) || !spec || spec.length > 2048 || /[\\\x00-\x1f]/.test(spec)) 
      return { unresolved: true };
    const declared = dependencies.find(d => d.url === spec || spec === d.name || spec.startsWith(d.name + '/'));
    if (declared) 
      return { dependency: declared.name };
    if (!spec.startsWith('./') && !spec.startsWith('../')) 
      return { unresolved: true };
    const target = P.normalize(P.join(P.dirname(from), spec.split(/[?#]/, 1)[0]));
    if (target === '..' || target.startsWith('../') || target.startsWith('/')) 
      return { unresolved: true };
    if (members.has(target)) 
      return { file: target };
    const stem = target.replace(/\.(?:mjs|cjs|js|jsx)$/, '');
    const candidates = stem === target
      ? [...EXTS.map(e => target + e), ...EXTS.map(e => P.join(target, 'index' + e))]
      : ['.ts', '.tsx', '.mts', '.cts'].map(e => stem + e);
    const found = candidates.find(p => members.has(p));
    return found ? { file: found } : { unresolved: true };
  };
}

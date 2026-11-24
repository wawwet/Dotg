import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as type from '../starter/type.mjs';

const template = readFileSync(new URL('../templates/quick/film.html', import.meta.url), 'utf8');
const init = fileURLToPath(new URL('../scripts/init_film.py', import.meta.url));
const generated = execFileSync('python3', ['-B', '-c',
  "import runpy, sys; sys.stdout.buffer.write(runpy.run_path(sys.argv[1])['quick_source']().encode('utf-8'))",
  init], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
const a = '// ---- TYPE RUNTIME:';
const b = '\n// ---- Characters (';
const c = 'async function loadType(T) {';
const d = '// ---- end of TYPE RUNTIME ----';
const api = Object.keys(type).join(', ');
function typography(html, env = {}) {
  const i = html.indexOf(a), j = html.indexOf(b), k = html.indexOf(c), l = html.indexOf(d);
  assert.ok(i >= 0 && i < j && j < k && k < l);
  return vm.runInNewContext(html.slice(i,j) + '\n' + html.slice(k,l) +
    '\n;({' + api + '})', env, { timeout: 1000 });
}
const plain = x => JSON.parse(JSON.stringify(x));
const staticRole = { family: 'Test Sans', pkg: 'test-sans', version: '5.0.0', weights: [400, 700], styles: ['normal','italic'] };
const variableRole = { family: 'Test Var', pkg: 'test-var', version: '5.0.0', varVersion: '5.1.0', variable: 'full',
  axes: { wght: [100,900], wdth: [75,125], SOFT: [0,100] }, stops: [{ SOFT: 0 }, { SOFT: 100 }], features: '"tnum"' };
const T = { lang: 'tr', roles: { display: variableRole, text: staticRole, mono: null } };

test('Quick output remains a standalone classic script; unrelated formula and picture code is untouched', () => {
  assert.match(generated, /TYPE RUNTIME: inlined from starter\/type\.mjs/);
  assert.doesNotThrow(() => new vm.Script(generated.slice(generated.indexOf('<script>') + 8, generated.lastIndexOf('</script>'))));
  for (const [start,end] of [['// ---- Formulas:',c],[d,'// ============================== HELPERS (sound)'],['window.READY = loadType(TYPE)',null]]) {
    const slice = s => s.slice(start ? s.indexOf(start) : 0, end ? (end.startsWith('// ============================== HELPERS (sound)') && s === generated ? s.indexOf('// ---- SOUND RUNTIME:') : s.indexOf(end)) : s.length);
    assert.equal(slice(generated), slice(template));
  }
});

test('shared typography functions preserve reference results', () => {
  const old = typography(template), next = typography(generated);
  for (const role of ['display','text','mono','unknown']) {
    for (const px of [12,45,110]) {
      for (const opts of [{},{ weight: 620, italic: true, axes: { SOFT: 90, wdth: 110 } }]) {
        assert.equal(next.typeFont(T,role,px,opts), old.typeFont(T,role,px,opts));
        assert.equal(type.typeFont(T,role,px,opts), old.typeFont(T,role,px,opts));
      }
      assert.equal(next.autoTrack(px,1080),old.autoTrack(px,1080));
      assert.equal(next.minCap(px * 10,1080,role),old.minCap(px * 10,1080,role));
    }
  }
  for (const [fn,args] of [['up',['istanbul','tr']],['low',['IŞIK','tr']],['up',['مرحبا','ar']],
    ['breathe',[0.23,120,300,800]],['contrast',['#abc','#123456']],['captionPunch',[{words:[{punch:true,t0:0.2}]},0.25]]]) {
    assert.equal(next[fn](...args),old[fn](...args));
    assert.equal(type[fn](...args),old[fn](...args));
  }
  const g = { measureText: s => ({ width: [...s].length * 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2 }) };
  assert.deepEqual(plain(next.wrap(g,'one two three four five',100,true)),plain(old.wrap(g,'one two three four five',100,true)));
  assert.deepEqual(plain(next.headroom(g)),plain(old.headroom(g)));
});

function mockFonts(fail = false) {
  const faces = [];
  class FontFace {
    constructor(family, url, descriptors) { Object.assign(this, {family,url,descriptors}); }
    async load() { if (fail) throw Error('mock failure'); return this; }
  }
  return { faces, env: { FontFace, document: { fonts: { add: f => faces.push(plain(f)) } } } };
}
const localRole = { family: 'Local', files: { var: 'fonts/local.woff2', 700: '/fonts/bold.woff2', 400: 'https://example.com/regular.woff2' },
  axes: { wght: [200,700], wdth: [75,125] } };
const fontConfig = { roles: { ...T.roles, mono: localRole } };

test('FontFace descriptors and URLs match Quick; module resolves project-relative local files', async () => {
  const original = mockFonts(), inline = mockFonts(), module = mockFonts();
  const before = await typography(template,original.env).loadType(fontConfig);
  const after = await typography(generated,inline.env).loadType(fontConfig);
  assert.deepEqual(plain(after),plain(before));
  assert.deepEqual(inline.faces,original.faces);
  const previous = { FontFace: globalThis.FontFace, document: globalThis.document };
  try {
    Object.assign(globalThis,module.env);
    assert.deepEqual(await type.loadType(fontConfig),plain(before));
    assert.deepEqual(module.faces,inline.faces.map(face => ({
      ...face, url: face.url === 'url(fonts/local.woff2)'
        ? 'url(' + new URL('../fonts/local.woff2',import.meta.url).href + ')' : face.url,
    })));
  } finally {
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key];
    }
  }
});

test('failed font loading remains fail-closed', async () => {
  const failing = mockFonts(true);
  await assert.rejects(typography(generated,failing.env).loadType(T), /TYPE display "Test Var" failed to load/);
});

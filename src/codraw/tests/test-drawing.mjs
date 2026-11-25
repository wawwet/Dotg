import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createDrawing } from '../starter/drawing.mjs';
import { clamp, hash } from '../starter/motion.mjs';

const template = readFileSync(new URL('../templates/quick/film.html', import.meta.url), 'utf8');
const init = fileURLToPath(new URL('../scripts/init_film.py', import.meta.url));
const generated = execFileSync('python3', ['-B','-c',
  "import runpy, sys; sys.stdout.buffer.write(runpy.run_path(sys.argv[1])['quick_source']().encode('utf-8'))",
  init], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
const plain = x => JSON.parse(JSON.stringify(x));
const S = { W: 720, H: 1280, u: 720 };
const cast = { actor: { skin: '#a97f62', top: '#4375af', hairStyle: 'long', build: 0.9 } };
const palette = { bg: '#eeeedd', ink: '#111122' };
const look = { steps: 4 };
const names = Object.keys(createDrawing()).join(', ');
const slice = (s,a,b) => {
  const start = s.indexOf(a), end = s.indexOf(b,start);
  assert.ok(start >= 0 && end > start);
  return s.slice(start,end);
};
function environment(seed) {
  return { TAU: Math.PI * 2, W: S.W, H: S.H, CAST: cast, PALETTE: palette, LOOK: look, SEED: seed,
    clamp, hash1: n => hash(n,seed) };
}
function reference(seed) {
  const code = slice(template,'// Shape morph:','// Light sweep:') +
    slice(template,'function shade(hex, light) {','function inkLine(') +
    slice(template,'// ---- Characters (','const MODEL_SHEET =');
  return vm.runInNewContext(code + '\n;({' + names + '})', environment(seed), { timeout: 1000 });
}
function inline(seed) {
  const code = slice(generated,'// ---- DRAWING RUNTIME:','// Light sweep:');
  return vm.runInNewContext(code + '\n;({' + names + '})', environment(seed), { timeout: 1000 });
}
function trace(draw) {
  const calls = [], state = { globalAlpha: 1 }, stack = [];
  const g = new Proxy(state, {
    get(target,key) {
      if (key === 'save') return () => { stack.push({...target}); calls.push(['save']); };
      if (key === 'restore') return () => { for (const k of Object.keys(target)) delete target[k];
        Object.assign(target,stack.pop()); calls.push(['restore']); };
      if (key in target) return target[key];
      return (...args) => calls.push([key,...args]);
    },
    set(target,key,value) { target[key] = value; calls.push(['set',key,value]); return true; }
  });
  draw(g);
  assert.equal(stack.length,0);
  return plain(calls);
}
test('Quick uses shared drawing, preserves classic script and unrelated source', () => {
  assert.match(generated,/DRAWING RUNTIME: inlined from starter\/drawing\.mjs/);
  assert.doesNotThrow(() => new vm.Script(generated.slice(generated.indexOf('<script>')+8,generated.lastIndexOf('</script>'))));
  for (const [a,b] of [['// Light sweep:','\nfunction shade(hex, light) {'],['\nfunction inkLine(','// ---- TYPE RUNTIME:'],
    ['const MODEL_SHEET =','async function loadType(T) {']]) {
    const end = b.includes('function shade') ? '\nfunction inkLine(' : b;
    const original = slice(template,a,b);
    const current = slice(generated,a,end);
    assert.equal(current,original);
  }
});
test('shape resampling, morph, fills and toon shade match original', () => {
  const old = reference(7), next = createDrawing({cast,palette,look}), quick = inline(7);
  const A = old.poly.star(12,4,8,5), B = old.poly.circle(2,3,5,24);
  for (const api of [next,quick]) {
    assert.deepEqual(plain(api.poly.rect(1,2,3,4)),plain(old.poly.rect(1,2,3,4)));
    assert.deepEqual(plain(api.poly.circle(2,3,5,24)),plain(B));
    assert.deepEqual(plain(api.poly.star(12,4,8,5)),plain(A));
    for (const n of [8,24,96]) {
      assert.deepEqual(plain(api.resampleShape(A,n)),plain(old.resampleShape(A,n)));
      for (const k of [0,0.2,0.5,1,0.2]) assert.deepEqual(plain(api.morphShape(A,B,k,n)),plain(old.morphShape(A,B,k,n)));
    }
    for (const l of [-0.25,0,0.4,0.7,1]) assert.equal(api.shade('#4375af',l),old.shade('#4375af',l));
    assert.deepEqual(trace(g=>api.fillShape(g,A,'#abcdef',0.4)),trace(g=>old.fillShape(g,A,'#abcdef',0.4)));
  }
});
test('all character poses, face, hair and model sheet emit the same Canvas2D calls', () => {
  for (const seed of [7,123]) {
    const old = reference(seed), next = createDrawing({cast,palette,look,seed}), quick = inline(seed);
    for (const api of [next,quick]) {
      for (const action of ['idle','walk','run','wave','cheer','point','nod','shake','dance','sit','jump'])
        for (const t of [0,0.19,0.43,0.9,1.3])
          assert.deepEqual(plain(api.actionPose(action,t)),plain(old.actionPose(action,t)));
      for (const view of ['front','three','side','back'])
        for (const emotion of Object.keys(old.EMOTIONS)) {
          const pose = {view,emotion,action:'walk',p:0.23,talk:0.3,boil:true,face:-1};
          const draw = (a,g) => a.character(g,S,'actor',200,500,260,pose,0.73);
          assert.deepEqual(trace(g=>draw(api,g)),trace(g=>draw(old,g)));
        }
      assert.deepEqual(trace(g=>api.modelSheet(g,S,'actor')),trace(g=>old.modelSheet(g,S,'actor')));
    }
  }
});
test('separate drawing instances do not share cast, palette or seeded state', () => {
  const a = createDrawing({cast,palette,look,seed:7});
  const b = createDrawing({cast:{actor:{skin:'#ffffff'}},palette:{bg:'#000000'},look,seed:123});
  const draw = api => trace(g=>api.character(g,S,'actor',200,500,260,{boil:true},0.73));
  const before = draw(a);
  assert.notDeepEqual(draw(b),before);
  assert.deepEqual(draw(a),before);
});

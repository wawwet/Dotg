import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as motion from '../starter/motion.mjs';
import * as camera from '../starter/camera.mjs';

// Execute only the reviewed pure math declarations from the unchanged Quick
// reference, not the HTML document or any author-provided Source.
const quick = readFileSync(new URL('../templates/quick/film.html', import.meta.url), 'utf8');
function reference(seed) {
  const a = quick.indexOf('function rng(salt)');
  const b = quick.indexOf('// ---- Camera (2.5D).', a);
  const c = quick.indexOf('function retime(t, keys)');
  const d = quick.indexOf('// Draw one depth plane', c);
  assert.ok(a >= 0 && b > a && c >= 0 && d > c);
  const context = vm.createContext({ SEED: seed });
  return vm.runInContext(quick.slice(a, b) + '\n' + quick.slice(c, d) +
    '\n;({ rng, hash1, noise1, clamp, lerp, EASE, MOTION, retime })', context, { timeout: 1000 });
}

test('camera preserves its original public exports and shares math', () => {
  assert.deepEqual(Object.keys(camera).sort(), ['EASE','apply','crane','dolly','dollyZoom','fpv','handheld','orbit','pan','progress','pushTo','rackFocus','retime','tilt','truck','zoom'].sort());
  for (const name of ['EASE','retime','progress']) assert.equal(camera[name], motion[name]);
  assert.deepEqual(camera.dolly([0,0,10], [0,0,0], 0.5, 10, 6), [0,0,8]);
  assert.equal(camera.zoom(0.5, 30, 50), 40);
  assert.equal(camera.rackFocus(0.5, 2, 8), 5);
  assert.deepEqual(camera.handheld(1.2, 1, 7), camera.handheld(1.2, 1, 7));
});

test('easing, interpolation, seeded noise and RNG match Quick', () => {
  for (const seed of [0, 7, 123]) {
    const old = reference(seed);
    for (const k of [-1, 0, 0.125, 0.5, 0.9, 1, 2]) {
      for (const name of Object.keys(motion.EASE)) assert.equal(motion.EASE[name](k), old.EASE[name](k));
      assert.equal(motion.lerp(2, 9, k), old.lerp(2, 9, k));
      assert.equal(motion.clamp(k), old.clamp(k));
      assert.equal(motion.hash(k, seed), old.hash1(k));
      assert.equal(motion.noise(k, seed), old.noise1(k));
    }
    for (const salt of [0, 4, 999]) {
      const a = motion.rng(salt, seed), b = old.rng(salt);
      for (let i = 0; i < 64; i++) assert.equal(a(), b());
    }
  }
});

test('speed ramps and all six motion functions match Quick', () => {
  const keys = [[0,1],[2,0],[4,2],[6,1]];
  for (const seed of [7, 11]) {
    const old = reference(seed), next = motion.createMotion(seed);
    for (const k of [0, 0.1, 0.25, 0.5, 0.8, 1, 2, 7]) {
      assert.equal(motion.retime(k, keys), old.retime(k, keys));
      assert.equal(next.at(k, 0.2, 1), old.MOTION.at(k, 0.2, 1));
      assert.equal(next.back(k), old.MOTION.back(k));
      assert.equal(next.anticipate(k), old.MOTION.anticipate(k));
      for (const z of [0.4, 0.7, 1]) assert.equal(next.spring(k,z), old.MOTION.spring(k,z));
      assert.deepEqual(next.arc(k, 1, 2, 7, 9), Array.from(old.MOTION.arc(k, 1, 2, 7, 9)));
    }
    for (const order of ['seq','reverse','center','random']) for (let i=0;i<5;i++)
      assert.equal(next.stagger(i,5,1,order), old.MOTION.stagger(i,5,1,order));
  }
});

test('Film scaffold includes the camera dependency', () => {
  const init = readFileSync(new URL('../scripts/init_film.py', import.meta.url), 'utf8');
  assert.match(init, /^ENGINE = \[[^\n]*"camera\.mjs"[^\n]*"motion\.mjs"/m);
});

test('new Quick output uses canonical motion and keeps its seeded API', () => {
  const init = fileURLToPath(new URL('../scripts/init_film.py', import.meta.url));
  const generated = execFileSync('python3', ['-B','-c',
    "import runpy, sys; sys.stdout.buffer.write(runpy.run_path(sys.argv[1])['quick_source']().encode('utf-8'))", init],
    { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
  const start = generated.indexOf('// ---- MOTION RUNTIME:');
  const end = generated.indexOf('// ---- Camera (2.5D).',start);
  assert.ok(start >= 0 && end > start);
  for (const seed of [0,7,123]) {
    const next = vm.runInNewContext(generated.slice(start,end) +
      '\n;({ rng, hash1, noise1, clamp, lerp, EASE, MOTION, retime })', { SEED:seed });
    const old = reference(seed);
    for (const t of [0,0.23,0.5,1,2]) {
      assert.equal(next.hash1(t),old.hash1(t));
      assert.equal(next.noise1(t),old.noise1(t));
      assert.equal(next.EASE.inertia(t),old.EASE.inertia(t));
      assert.equal(next.MOTION.stagger(2,5,t,'random'),old.MOTION.stagger(2,5,t,'random'));
      assert.equal(next.retime(t,[[0,1],[2,0],[3,2]]),old.retime(t,[[0,1],[2,0],[3,2]]));
      const a=next.rng(12),b=old.rng(12);
      for(let i=0;i<32;i++) assert.equal(a(),b());
    }
  }
  assert.equal((generated.match(/^function retime\(/gm)||[]).length,1);
  assert.doesNotThrow(()=>new vm.Script(generated.slice(generated.indexOf('<script>')+8,generated.lastIndexOf('</script>'))));
  const scene=readFileSync(new URL('../starter/index.html',import.meta.url),'utf8');
  assert.match(scene,/const \{ EASE, hash: seededHash \} = await import\("\.\/motion\.mjs"\)/);
  assert.match(scene,/EASE\.inertia\(u\)/);
  assert.match(scene,/const hash = n => seededHash\(n, SEED\)/);
  const scaffold=readFileSync(new URL('../scripts/init_film.py',import.meta.url),'utf8');
  const entries=JSON.parse(scaffold.match(/^ENGINE = (\[[^\n]*\])/m)[1]);
  assert.deepEqual(entries.filter(name=>name.endsWith('.html')), ['index.html']);
  for (const name of ['camera.mjs','motion.mjs','drawing.mjs','sound.mjs']) assert.ok(entries.includes(name),name);
});

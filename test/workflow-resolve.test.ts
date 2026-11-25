import {test} from 'vitest';
import assert from 'node:assert/strict';
import {createResolver} from '../src/workspace/workflow/core/resolve.js';
const files=['index.html','src/main.ts','src/scene.ts','src/lib/index.js'].map(path=>({path,digest:'a'.repeat(64),bytes:1}));
const resolve=createResolver({files,dependencies:[{name:'three',version:'0.180.0',url:'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js'}]});
test('resolution stays inside the admitted member set',()=>{
  assert.deepEqual(resolve('src/main.ts','./scene.js'),{file:'src/scene.ts'});
  assert.deepEqual(resolve('src/main.ts','./lib'),{file:'src/lib/index.js'});
  assert.deepEqual(resolve('src/main.ts','../index.html'),{file:'index.html'});
  for(const spec of ['../../secret.js','/etc/passwd','node:fs','./missing','https://evil.test/x.js'])
    assert.deepEqual(resolve('src/main.ts',spec),{unresolved:true});
  assert.deepEqual(resolve('outside.ts','./index.html'),{unresolved:true});
});
test('only explicit dependency declarations resolve',()=>{
  assert.deepEqual(resolve('src/main.ts','three'),{dependency:'three'});
  assert.deepEqual(resolve('src/main.ts','three/addons/controls'),{dependency:'three'});
  assert.deepEqual(resolve('src/main.ts','https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js'),{dependency:'three'});
  assert.deepEqual(resolve('src/main.ts','react'),{unresolved:true});
});

import {test} from 'vitest';
import assert from 'node:assert/strict';
import {extractSource,extractJs} from '../src/workspace/workflow/core/extract.js';

test('Codraw JS/TS module aliases, dynamic imports, reexports and local scene functions',()=>{
  const r=extractJs("import main, {a as b} from './a';\nexport {value as alias} from './b';\nconst late=import('./lazy');\nfunction draw() {}\nexport function Scene() {}");
  assert.deepEqual(r.imports.find(i=>i.spec==='./a')?.locals,{main:'default',b:'a'});
  assert.deepEqual(r.imports.find(i=>i.spec==='./b')?.exported,{alias:'value'});
  assert.equal(r.imports.find(i=>i.spec==='./lazy')?.dynamic,true);
  assert.ok(r.symbols.some(s=>s.name==='draw'));
  assert.ok(r.symbols.some(s=>s.name==='Scene'));
});
test('HTML source references and embedded modules retain lines',()=>{
  const r=extractSource('<link rel="stylesheet" href="style.css">\n<!-- <script src="ignored.js"></script> -->\n<script type="module">\nimport {draw} from "./scene.js";\n</script>\n<script src="main.js"></script>','index.html');
  assert.deepEqual(r.imports.map(i=>[i.spec,i.line]).sort(),[['./main.js',6],['./scene.js',4],['./style.css',1]].sort());
  assert.ok(!r.imports.some(i=>i.spec.includes('ignored')));
});
test('CSS references are static and unsupported members remain opaque',()=>{
  const r=extractSource('@import "./base.css";\n.a{background:url("image.png")}','style.css');
  assert.ok(r.imports.some(i=>i.spec==='./base.css'&&i.kind==='style'));
  assert.ok(r.imports.some(i=>i.spec==='./image.png'&&i.kind==='asset'));
  for(const file of ['main.py','main.php','main.cs','main.go','main.rs','main.swift','main.kt','theme.liquid','shader.glsl'])
    assert.deepEqual(extractSource("import x from './bad.js'",file),{imports:[],symbols:[]});
});

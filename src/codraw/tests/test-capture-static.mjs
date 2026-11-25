import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const script=fileURLToPath(new URL('../scripts/capture.mjs',import.meta.url));
const run=(args,env=process.env)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:60000,env});
test('static capture validates dimensions and rejects temporal/flag overrides before opening Chrome',()=>{
  for(const options of [
    ['--static','0x60'],['--static','8192x8192'],['--static','80x60','--video','x.mp4'],
    ['--static','80x60','--frames','0'],['--static','80x60','--flags','--no-sandbox'],
  ]){
    const r=run(['--url','fixture.html','--out','unused',...options]);
    assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/--static/);
  }
});
const chrome=process.env.CHROME_PATH || ['/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
test('reviewed static page without cinematic hooks captures the exact dimensions',
  {skip:!chrome || process.env.CODRAW_TEST_STATIC_BROWSER!=='1'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-static-fixture-'));
  try{
    const fixture=join(dir,'index.html'),out=join(dir,'out'),status=join(dir,'status.json');
    writeFileSync(fixture,'<!doctype html><style>html,body{margin:0;background:#376bd5}</style><h1>Static</h1>');
    const r=run(['--url',fixture,'--static','80x60','--out',out,'--status',status],{...process.env,CHROME_PATH:chrome});
    assert.equal(r.status,0,r.stderr+r.stdout);
    const png=readFileSync(join(out,'000000.png'));
    assert.equal(png.readUInt32BE(16),80);assert.equal(png.readUInt32BE(20),60);
    const info=JSON.parse(readFileSync(status,'utf8'));
    assert.equal(info.state,'done');assert.equal(info.renderer,'browser-static');
    assert.equal(info.frames,undefined);assert.equal(info.fps,undefined);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

function resourcePackage(files) {
  return {version:1,sourceRevision:'a'.repeat(64),entry:'index.html',width:80,height:60,
    files:Object.entries(files).map(([path,content])=>({path,content,bytes:Buffer.byteLength(content),digest:createHash('sha256').update(content).digest('hex')}))};
}
test('revision fixture rejects damaged and conflicting packages before opening Chrome',()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-revision-package-'));
  try{
    const file=join(dir,'package.json');
    const base=resourcePackage({'index.html':'<h1>Fixture</h1>','nested/draw.js':'export const x=1'});
    const variants=[
      {...base,entry:'missing.html'},
      {...base,files:[...base.files,{...base.files[0],path:'../escape.html'}]},
      {...base,files:[...base.files,{...base.files[1],path:'NESTED/other.js'}]},
      {...base,files:[{...base.files[0],content:'changed'},base.files[1]]},
    ];
    for(const v of variants){
      writeFileSync(file,JSON.stringify(v));
      const result=run(['--revision-fixture',file,'--out',join(dir,'out')]);
      assert.equal(result.status,2,result.stderr);assert.match(result.stderr,/revision-fixture/);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test('reviewed revision imports JS and CSS without filesystem delivery',
  {skip:!chrome || process.env.CODRAW_TEST_STATIC_BROWSER!=='1'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-revision-fixture-'));
  try{
    const file=join(dir,'package.json'),out=join(dir,'out'),status=join(dir,'status.json');
    writeFileSync(file,JSON.stringify(resourcePackage({
      'index.html':'<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="nested/style.css"><script type="module" src="nested/draw.js"></script><body></body>',
      'nested/style.css':'html,body {margin:0;background:#376bd5}',
      'nested/draw.js':'document.body.textContent="Module loaded";',
    })));
    const result=run(['--revision-fixture',file,'--out',out,'--status',status],{...process.env,CHROME_PATH:chrome});
    assert.equal(result.status,0,result.stderr+result.stdout);
    const info=JSON.parse(readFileSync(status,'utf8'));
    assert.deepEqual(info.servedMembers,['index.html','nested/draw.js','nested/style.css']);
    const png=readFileSync(join(out,'000000.png'));assert.equal(png.readUInt32BE(16),80);assert.equal(png.readUInt32BE(20),60);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test('resolved dependency evidence is verified before Chromium opens',()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-resolved-package-'));
  try{
    const file=join(dir,'package.json'),content='export const x=1';
    const resource={kind:'dependency',name:'three',version:'0.180.0',
      url:'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js',mime:'text/javascript; charset=utf-8',
      bytes:Buffer.byteLength(content),digest:createHash('sha256').update(content).digest('hex'),
      contentBase64:Buffer.from(content).toString('base64'),attempts:1};
    for(const invalid of [{...resource,digest:'b'.repeat(64)},{...resource,url:resource.url+'?module'},{...resource,attempts:4}]){
      writeFileSync(file,JSON.stringify({...resourcePackage({'index.html':'<h1>fixture</h1>'}),resources:[invalid]}));
      const r=run(['--revision-fixture',file,'--out',join(dir,'out')]);assert.equal(r.status,2,r.stderr);
      assert.match(r.stderr,/revision-fixture/);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test('fixture rejects malformed parameter data before Chromium opens',()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-parameter-package-'));
  try{
    const file=join(dir,'package.json'),values={light:0,visible:false};
    const parameterState={mode:'transient',values,digest:createHash('sha256').update(JSON.stringify(values)).digest('hex')};
    for(const invalid of [{...parameterState,digest:'b'.repeat(64)},{...parameterState,mode:'live'},
      {...parameterState,values:{light:{x:1}}}]){
      writeFileSync(file,JSON.stringify({...resourcePackage({'index.html':'<h1>Fixture</h1>'}),parameterState:invalid}));
      const r=run(['--revision-fixture',file,'--out',join(dir,'out')]);
      assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/parameter/);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test('reviewed Source reads transient initial values as data',
  {skip:!chrome||process.env.CODRAW_TEST_STATIC_BROWSER!=='1'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-parameters-'));
  try{
    const file=join(dir,'package.json'),out=join(dir,'out'),status=join(dir,'status.json');
    const values={light:0,visible:false};
    const digest=createHash('sha256').update(JSON.stringify(values)).digest('hex');
    writeFileSync(file,JSON.stringify({...resourcePackage({
      'index.html':'<!doctype html><link rel="icon" href="data:,"><script type="module">const p=await (await fetch("/__codraw_parameters")).json();if(p.light!==0||p.visible!==false)throw Error("wrong values");document.body.textContent=JSON.stringify(p);</script><body></body>',
    }),parameterState:{mode:'transient',values,digest}}));
    const r=run(['--revision-fixture',file,'--out',out,'--status',status],{...process.env,CHROME_PATH:chrome});
    assert.equal(r.status,0,r.stderr+r.stdout);
    const info=JSON.parse(readFileSync(status,'utf8'));
    assert.deepEqual(info.parameterState,{mode:'transient',digest,delivered:true});
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test('temporal fixture rejects undeclared operations and invalid frames before Chrome',()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-playback-plan-'));
  try{
    const file=join(dir,'package.json');
    const base={...resourcePackage({'index.html':'<h1>Fixture</h1>'}),
      timeline:{durationSeconds:2,fps:24},temporalCapabilities:['play','pause','seek']};
    writeFileSync(file,JSON.stringify(base));
    for(const steps of [[{op:'seek',frame:48}],[{op:'pause'}],[{op:'play',frames:48}],
      [{op:'play',frames:32}],[{op:'update'}],[{op:'seek',frame:0.5}]]){
      const r=run(['--revision-fixture',file,'--out',join(dir,'out'),'--playback',JSON.stringify(steps)]);
      assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/playback/);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test('reviewed temporal fixture renders exact seek/play/pause sequence',
  {skip:!chrome||process.env.CODRAW_TEST_STATIC_BROWSER!=='1'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-playback-fixture-'));
  try{
    const file=join(dir,'package.json'),out=join(dir,'out'),status=join(dir,'status.json');
    writeFileSync(file,JSON.stringify({...resourcePackage({
      'index.html':'<!doctype html><link rel="icon" href="data:,"><body><canvas width="80" height="60"></canvas><script>const g=document.querySelector("canvas").getContext("2d");window.renderFrame=i=>{g.fillStyle="rgb("+i+",0,0)";g.fillRect(0,0,80,60)};</script></body>',
    }),timeline:{durationSeconds:2,fps:24},temporalCapabilities:['play','pause','seek']}));
    const sequence=[{op:'seek',frame:3},{op:'play',frames:2},{op:'pause'},{op:'seek',frame:1}];
    const r=run(['--revision-fixture',file,'--out',out,'--status',status,'--playback',JSON.stringify(sequence)],{...process.env,CHROME_PATH:chrome});
    assert.equal(r.status,0,r.stderr+r.stdout);
    const info=JSON.parse(readFileSync(status,'utf8'));
    assert.deepEqual(info.verifiedHooks,['renderFrame']);
    assert.deepEqual(info.playback.rendered,[0,3,4,5,1]);
    assert.equal(info.playback.transitions[3].state,'paused');
    assert.equal(info.playback.frame,1);
    const png=readFileSync(join(out,'000001.png'));
    assert.equal(png.readUInt32BE(16),80);assert.equal(png.readUInt32BE(20),60);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test('fixture stdout rejects output paths, probe, and non-PNG mode before Chromium',()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-fixture-pipe-'));
  try{
    const file=join(dir,'package.json');
    writeFileSync(file,JSON.stringify(resourcePackage({'index.html':'<h1>Fixture</h1>'})));
    for(const extra of [['--out',dir],['--status',join(dir,'status.json')],['--probe'],['--format','jpeg']]){
      const r=run(['--revision-fixture',file,'--fixture-stdout',...extra]);
      assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/fixture-stdout/);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test('reviewed fixture pipe returns only a single PNG envelope',
  {skip:!chrome||process.env.CODRAW_TEST_STATIC_BROWSER!=='1'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'codraw-fixture-pipe-'));
  try{
    const file=join(dir,'package.json');
    writeFileSync(file,JSON.stringify(resourcePackage({'index.html':'<!doctype html><link rel="icon" href="data:,"><h1>Fixture</h1>'})));
    const r=run(['--revision-fixture',file,'--fixture-stdout'],{...process.env,CHROME_PATH:chrome});
    assert.equal(r.status,0,r.stderr);
    const result=JSON.parse(r.stdout);
    assert.equal(result.report.state,'done');
    assert.equal(result.report.output,undefined);
    const png=Buffer.from(result.png,'base64');assert.equal(png.readUInt32BE(16),80);assert.equal(png.readUInt32BE(20),60);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

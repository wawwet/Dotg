import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

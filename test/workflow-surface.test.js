import {test,expect} from 'vitest';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {stageDock,stageWorkflow} from '../scripts/build-workflow.mjs';
const root=resolve(import.meta.dirname,'..');
test('stages checked TypeScript, full surface shell and exact original ELK independently of free Board',()=>{
  const output=mkdtempSync(join(tmpdir(),'workflow-surface-'));
  try{
    const ts=createRequire(join(root,'web/package.json'))('typescript');
    stageWorkflow(root,output,ts);
    stageDock(root,join(output,'board'),ts);
    const html=readFileSync(join(output,'index.html'),'utf8');
    for(const id of ['stage','svg','viewport','context','zoom','flowbar','ask-form','panel','panel-resize','ctxmenu','modal','toast','palette','results','legend','flowmenu'])
      expect(html).toContain('id="'+id+'"');
    expect(html).not.toContain('<iframe');
    for(const file of ['surface/index.js','surface/details.js','surface/layout.js','surface/cards.js','surface/ui/theme.js','surface/ui/controls.js','surface/ui/glossary.js','surface/ui/tour.js','surface/ui/ask.js','surface/ui/recent.js','surface/ui/health.js','surface/ui/screens.js','surface/ui/export.js','surface/ui/blueprint.js','surface/ui/open-work.js','surface/query.js','surface/surface.css','vendor/elk.bundled.js','vendor/elk-license.md','offline-template.txt'])
      expect(existsSync(join(output,file)),file).toBe(true);
    const js=readFileSync(join(output,'surface/index.js'),'utf8');
    expect(js).toContain('../../board/engine/board.js');
    expect(js).toContain('/amb/api/framer');
    expect(js).not.toContain('new Worker(');
    expect(existsSync(join(output,'starter-preview.json'))).toBe(false);
    expect(js).not.toContain('starter-preview.json');
    expect(js).toContain("Open a work to see its resources and relationships.");
    expect(js).toContain("/workflow?");
    expect(html).not.toContain('/amb/static/board/main.js');
    expect(js).not.toContain('toolbar: false');
    expect(js).toContain('openElement(undefined, type)');
    expect(js).toContain('New element');
    expect(html).toContain('/amb/static/board/ui/dock.css');
    expect(existsSync(join(output,'board/ui/dock.js'))).toBe(true);
    expect(readFileSync(join(output,'board/ui/dock.css'),'utf8')).toContain('#board-toolbar');
    expect(js).toContain('/amb/api/library/assets?');
    expect(js).not.toContain('creativeProjection(');
    expect(js).toContain('/inputs?');
    expect(js).toContain('data-workflow-output');
    expect(js).toContain('data-workflow-input');
    const cardJs=readFileSync(join(output, 'surface/cards.js'), 'utf8');
    expect(cardJs).toContain('workflow-output-handle');
    expect(cardJs).toContain('creative-prompt');
    expect(cardJs).toContain('creativePortPoint');
    expect(js).toContain('/configuration?');
    expect(existsSync(join(root, 'src/workspace/workflow/core'))).toBe(false);
    const offline=readFileSync(join(output,'offline-template.txt'),'utf8');
    expect(offline).toContain('id="workflow-export-data" type="application/json">__DOTG_EXPORT_SNAPSHOT__');
    expect(offline).toContain("connect-src 'none'");
    expect(offline).not.toContain('<script src="/amb/static/');
    expect(offline).toContain('src/workspace/ui/dock.js');
    expect(offline).not.toContain('href="/amb/static/board/ui/dock.css"');
    expect(offline).not.toContain('<script type="module" src=');
    const vendor=readFileSync(join(output,'vendor/elk.bundled.js'));
    const hash=createHash('sha1').update('blob '+vendor.length+'\0').update(vendor).digest('hex');
    expect(hash).toBe('5e77ca50087cf50f52eeb732490fbe33d9eaf8c8');
  }finally{rmSync(output,{recursive:true,force:true});}
},30000);

/** Stage one checked Workflow surface for both existing hosts. */
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
/** One shared dock module and stylesheet for both workspace pages. */
export function stageDock(root, boardDir, ts) {
  const source = join(root, 'src/workspace/ui');
  const output = join(boardDir, 'ui');
  mkdirSync(output, { recursive: true });
  const file = join(source, 'dock.ts');
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText;
  writeFileSync(join(output, 'dock.js'), code);
  copyFileSync(join(source, 'dock.css'), join(output, 'dock.css'));
}

export function stageWorkflow(root,output,ts){
  const source=join(root,'src/workspace/workflow');
  const modules=['surface/index','surface/details','surface/layout','surface/cards','surface/local-media','surface/ui/theme','surface/ui/controls','surface/ui/glossary','surface/ui/tour','surface/ui/ask','surface/ui/recent','surface/ui/health','surface/ui/screens','surface/ui/export','surface/ui/blueprint','surface/ui/open-work'];
  const program=ts.createProgram([...modules.map(p=>join(source,p+'.ts')),join(root,'src/synapse/query.ts')],{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,strict:true,noEmit:true,skipLibCheck:true,types:[],lib:['lib.es2022.d.ts','lib.dom.d.ts','lib.dom.iterable.d.ts']});
  const diagnostics=ts.getPreEmitDiagnostics(program);
  if(diagnostics.length)throw Error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCanonicalFileName:n=>n,getCurrentDirectory:()=>root,getNewLine:()=>'\n'}));
  for(const dir of ['surface','surface/ui','vendor'])mkdirSync(join(output,dir),{recursive:true});
  for(const module of modules){
    const file=join(source,module+'.ts'),code=readFileSync(file,'utf8');
    if(/\/\/\s*@ts-(?:ignore|nocheck)/.test(code))throw Error('Unchecked Workflow source: '+file);
    const js=ts.transpileModule(code,{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/((?:\.\.\/)+board\/)(board|connections)\.js/g,'$1engine/$2.js')
      .replace(/(?:\.\.\/)+synapse\/query\.js/g,module.startsWith('surface/ui/')?'../query.js':'./query.js');
    writeFileSync(join(output,module+'.js'),js);
  }
  const queryFile=join(root,'src/synapse/query.ts');
  writeFileSync(join(output,'surface/query.js'),ts.transpileModule(readFileSync(queryFile,'utf8'),{fileName:queryFile,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
  copyFileSync(join(source,'surface/index.html'),join(output,'index.html'));
  // Remove stale generated engine projections from earlier builds.
  rmSync(join(output,'starter-preview.json'),{force:true});
  copyFileSync(join(source,'surface/surface.css'),join(output,'surface/surface.css'));
  copyFileSync(join(source,'surface/dotg-workflow-visual-style.css'),join(output,'surface/dotg-workflow-visual-style.css'));
  for(const file of ['elk.bundled.js','elk-license.md'])copyFileSync(join(source,'surface/vendor',file),join(output,'vendor',file));
  // Offline distribution uses the very same checked modules, not a second renderer.
  const boardModules=['board','cards','connections','interaction','layout','navigation','viewport'].map(name=>'src/workspace/board/'+name);
  const entries=[...modules.map(name=>'src/workspace/workflow/'+name),...boardModules,'src/synapse/query','src/workspace/ui/dock'];
  const factories=entries.map(name=>{
    const file=join(root,name+'.ts');
    const code=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    return JSON.stringify(name+'.js')+':function(require,module,exports){\n'+code+'\n}';
  });
  const runtime='(()=>{"use strict";const factories={'+factories.join(',\n')+'};const cache=Object.create(null);function load(id){if(id.endsWith("/board.css"))return {};if(cache[id])return cache[id].exports;const factory=factories[id];if(!factory)throw Error("Missing offline module "+id);const m={exports:{}};cache[id]=m;factory(spec=>{const p=id.split("/");p.pop();for(const s of spec.split("/")){if(s==="..")p.pop();else if(s&&s!==".")p.push(s);}return load(p.join("/"));},m,m.exports);return m.exports;}load("src/workspace/workflow/surface/index.js");})();';
  const inline=code=>code.replace(/<\/script/gi,'<\\/script');
  const template=readFileSync(join(source,'surface/index.html'),'utf8')
    .replace('<link rel="stylesheet" href="/amb/static/workflow/surface/surface.css">',()=>'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; worker-src blob:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'"><style>'+readFileSync(join(source,'surface/surface.css'),'utf8')+'</style>')
    .replace('<link rel="stylesheet" href="/amb/static/workflow/surface/dotg-workflow-visual-style.css">',()=>'<style>'+readFileSync(join(source,'surface/dotg-workflow-visual-style.css'),'utf8')+'</style>')
    .replace('<link rel="stylesheet" href="/amb/static/board/ui/dock.css">',()=>'<style>'+readFileSync(join(root,'src/workspace/ui/dock.css'),'utf8')+'</style>')
    .replace('<script src="/amb/static/workflow/vendor/elk.bundled.js"></script>',()=>'<script>'+inline(readFileSync(join(source,'surface/vendor/elk.bundled.js'),'utf8'))+'</script>')
    .replace('<script type="module" src="/amb/static/workflow/surface/index.js"></script>',()=>'<script id="workflow-export-data" type="application/json">__DOTG_EXPORT_SNAPSHOT__</script><script>'+inline(runtime)+'</script>');
  writeFileSync(join(output,'offline-template.txt'),template);
}

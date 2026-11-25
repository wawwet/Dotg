/** Stage one checked Workflow surface for both existing hosts. */
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
export function stageWorkflow(root,output,ts){
  const source=join(root,'src/workspace/workflow');
  const modules=['surface/index','surface/details','surface/layout','surface/cards','surface/ui/theme','surface/ui/glossary','surface/ui/tour','surface/ui/ask','surface/ui/recent','surface/ui/health','surface/ui/screens','core/graph-query'];
  const program=ts.createProgram(modules.map(p=>join(source,p+'.ts')),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,strict:true,noEmit:true,skipLibCheck:true,types:[],lib:['lib.es2022.d.ts','lib.dom.d.ts','lib.dom.iterable.d.ts']});
  const diagnostics=ts.getPreEmitDiagnostics(program);
  if(diagnostics.length)throw Error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCanonicalFileName:n=>n,getCurrentDirectory:()=>root,getNewLine:()=>'\n'}));
  for(const dir of ['surface','surface/ui','core','vendor'])mkdirSync(join(output,dir),{recursive:true});
  for(const module of modules){
    const file=join(source,module+'.ts'),code=readFileSync(file,'utf8');
    if(/\/\/\s*@ts-(?:ignore|nocheck)/.test(code))throw Error('Unchecked Workflow source: '+file);
    const js=ts.transpileModule(code,{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/((?:\.\.\/)+board\/)board\.js/g,'$1engine/board.js');
    writeFileSync(join(output,module+'.js'),js);
  }
  copyFileSync(join(source,'surface/index.html'),join(output,'index.html'));
  copyFileSync(join(source,'surface/surface.css'),join(output,'surface/surface.css'));
  for(const file of ['elk.bundled.js','elk-license.md'])copyFileSync(join(source,'surface/vendor',file),join(output,'vendor',file));
}

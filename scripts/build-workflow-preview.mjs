/** Build a public, read-only view from the actual checked-in Codraw starter.
 * This is a source projection, not an example work or a simulated API.
 * Only trusted analyzer modules execute at build time, never starter code.
 */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,posix} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
export function stageStarterPreview(root,output,ts){
  const core=join(root,'src/workspace/workflow/core'),cache=new Map();
  const modules=new Set(['extract','common','page-safety','resolve']);
  function load(name){
    if(cache.has(name))return cache.get(name).exports;
    if(!modules.has(name))throw Error('Unexpected preview analyzer module: '+name);
    const file=join(core,name+'.ts'),mod={exports:{}};
    cache.set(name,mod);
    const js=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
    const scoped=spec=>{
      if(spec==='node:crypto'||spec==='node:path')return require(spec);
      if(/^\.\/[a-z-]+\.js$/.test(spec))return load(spec.slice(2,-3));
      throw Error('Unexpected preview dependency: '+spec);
    };
    new Function('require','module','exports',js)(scoped,mod,mod.exports);
    return mod.exports;
  }
  const {extractSource}=load('extract'),{createResolver}=load('resolve');
  const dir=join(root,'src/codraw/starter');
  const paths=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()&&/\.(html|mjs|css)$/.test(x.name)).map(x=>x.name).sort();
  if(!paths.includes('index.html'))throw Error('Codraw starter entry unavailable');
  const sources=new Map(paths.map(p=>[p,readFileSync(join(dir,p),'utf8')]));
  const mapText=sources.get('index.html').match(/<script\s+type="importmap"\s*>([\s\S]*?)<\/script>/i)?.[1];
  const mappings=mapText?JSON.parse(mapText).imports??{}:{};
  const dependencies=Object.entries(mappings).flatMap(([name,url])=>{
    if(typeof url!=='string'||name.endsWith('/'))return [];
    const version=url.match(/@(\d+\.\d+\.\d+)(?:\/|$)/)?.[1];
    return version?[{name,version,url}]:[];
  });
  const resolve=createResolver({files:paths.map(path=>({path})),dependencies});
  const nodes=[],files=[],links=[],diagnostics=[],linked=new Map();
  const edge=(a,b,k,names=[])=>{
    if(a===b)return;
    const key=JSON.stringify([a,b,k]),old=linked.get(key);
    if(old){old.w++;old.names=[...new Set([...(old.names??[]),...names])];}
    else{const e={a,b,k,w:1,...(names.length?{names}: {})};linked.set(key,e);links.push(e);}
  };
  for(const [p,source] of sources){
    const loc=source.split('\n').length,id='starter:'+p,parsed=extractSource(source,p);
    nodes.push({id,label:p,kind:p==='index.html'?'ui':'module',summary:p==='index.html'?'Browser starter entry':'Codraw starter source module',stats:{files:1,loc}});
    files.push({p,n:id,name:posix.basename(p),loc,s:parsed.symbols.map(s=>[s.name,s.kind,s.line,!!s.default])});
    if(parsed.truncated)diagnostics.push({file:p,line:1,message:'Static extraction limit reached'});
    for(const imp of parsed.imports){
      const target=resolve(p,imp.spec);
      if('file' in target)edge('f:'+p,'f:'+target.file,imp.kind??'import',imp.names);
      else if('dependency' in target)edge('f:'+p,'n:dep:'+target.dependency,'dependency',imp.names);
      else if(diagnostics.length<128)diagnostics.push({file:p,line:imp.line,message:'Unresolved static reference: '+imp.spec.slice(0,200)});
    }
  }
  for(const d of dependencies)nodes.push({id:'dep:'+d.name,label:d.name,kind:'external',summary:d.version,stats:{files:0,loc:0}});
  writeFileSync(join(output,'starter-preview.json'),JSON.stringify({graph:{project:{name:'Codraw starter · Preview',summary:'Read-only view of the checked-in starter source. No user session or live jobs.'},nodes,files,links},diagnostics}));
}

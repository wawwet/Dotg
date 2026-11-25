/** Derived, read-only Workflow document. Canonical identities and relationships remain in Meta/Synapse. */
import type { SourceDefinition, SourceInput } from '../../../codraw/core/source.js';
import type { Link } from '../../../meta/Link.js';
import type { ResolvedReference } from '../../../synapse/References.js';
import { extractSource } from './extract.js';
import { createResolver } from './resolve.js';
import type { GraphFile, GraphLink, GraphNode, GraphProjection, GraphSymbol, GraphResource } from './graph-query.js';

export interface WorkflowSource {
  readonly definition: SourceDefinition;
  readonly source?: SourceInput;
  readonly sourceHtml: string;
  readonly sourceRevision: string;
  readonly sourceUnitId: string;
}
export interface WorkflowIdentity {
  readonly frameUnitId: string;
  readonly title: string;
  readonly workId?: string;
  readonly scopeLimited?: boolean;
  readonly resources?: readonly GraphResource[];
  readonly references: readonly ResolvedReference[];
  readonly links: readonly Link[];
}
export function projectWorkflow(source:WorkflowSource, identity:WorkflowIdentity) {
  const {definition:d}=source;
  const allowed=new Set(identity.references.map(r=>r.unitId));
  if (!allowed.has(identity.frameUnitId)||!allowed.has(source.sourceUnitId)||
      (d.assets??[]).some(id=>!allowed.has(id))) throw Error('Workflow: unavailable source reference');
  const references=identity.references.filter(r=>identity.workId!==undefined||r.unitId===identity.frameUnitId||r.unitId===source.sourceUnitId||(d.assets??[]).includes(r.unitId));
  const details=new Map((identity.resources??[]).map(r=>[r.unitId,r]));
  const ids=new Set(references.map(r=>r.unitId));
  const semanticLinks=identity.links.filter(l=>ids.has(l.from)&&ids.has(l.to));
  const resolve=createResolver(d);
  const content=new Map(source.source?.files.map(f=>[f.path,f.content])??[[d.entry,source.sourceHtml]]);
  const nodes:GraphNode[]=[];
  const files:GraphFile[]=[];
  const links=new Map<string,GraphLink>();
  const diagnostics:{file:string;line:number;message:string}[]=[];
  let truncated=identity.scopeLimited===true;
  const note=(file:string,line:number,message:string)=>{
    if(diagnostics.length<128)diagnostics.push({file,line,message});else truncated=true;
  };
  const edge=(a:string,b:string,k:string,names:readonly string[]=[])=>{
    if(a===b)return;
    const key=JSON.stringify([a,b,k]),prior=links.get(key);
    if(prior)links.set(key,{...prior,w:prior.w+1,names:[...new Set([...(prior.names??[]),...names])].slice(0,128)});
    else links.set(key,{a,b,k,w:1,...(names.length?{names:[...names].slice(0,128)}:{})});
  };
  const groups=new Map<string,GraphNode>();
  const ensureGroup=(id:string,label:string,parent?:string)=>{
    let group=groups.get(id);
    if(!group){group={id,label,kind:'module',...(parent?{parent}:{}),stats:{files:0,loc:0}};groups.set(id,group);nodes.push(group);}
    return group;
  };
  const root=ensureGroup('source','Source');
  for(const member of d.files){
    const text=content.get(member.path);
    if(text===undefined)throw Error('Workflow: unavailable source member');
    const parts=member.path.split('/'),name=parts.pop()!;
    let group=root, prefix='';
    const ancestors=[root];
    for(const part of parts){prefix=prefix?prefix+'/'+part:part;group=ensureGroup('dir:'+prefix,part,group.id);ancestors.push(group);}
    const loc=text?text.split('\n').length:0;
    for(const ancestor of ancestors){ancestor.stats.files++;ancestor.stats.loc+=loc;}
    const parsed=extractSource(text,member.path);
    if(parsed.truncated){truncated=true;note(member.path,1,'Static extraction limit reached');}
    const symbols:GraphSymbol[]=parsed.symbols.map(s=>[s.name,s.kind,s.line,!!s.default]);
    files.push({p:member.path,n:group.id,name,loc,digest:member.digest,s:symbols});
    for(const imp of parsed.imports){
      const target=resolve(member.path,imp.spec);
      if('file' in target)edge('f:'+member.path,'f:'+target.file,imp.kind??'import',imp.names);
      else if('dependency' in target)edge('f:'+member.path,'n:dep:'+target.dependency,'dependency',imp.names);
      else note(member.path,imp.line,'Unresolved source reference: '+imp.spec.slice(0,200));
    }
  }
  for(const dependency of new Map((d.dependencies??[]).map(v=>[v.name,v])).values())
    nodes.push({id:'dep:'+dependency.name,label:dependency.name,kind:'external',summary:dependency.version,stats:{files:0,loc:0}});
  for(const r of references){
    const observed=details.get(r.unitId);
    const label=r.unitId===identity.frameUnitId?identity.title:r.unitId===source.sourceUnitId?'Source revision':observed?.operation?observed.operation.kind+' · '+observed.operation.model:r.label;
    const resource=observed??{unitId:r.unitId,owner:r.resource.owner,kind:r.resource.kind};
    nodes.push({id:'ref:'+r.unitId,label,kind:'resource',summary:observed?.operation?'Media Journal · '+observed.operation.status:r.resource.owner+' / '+r.resource.kind,stats:{files:0,loc:0},
      ...('revision' in resource?{resource}:{})});
  }
  // Source membership is derived from the selected revision, not a new Meta Link.
  edge('n:ref:'+identity.frameUnitId,'n:ref:'+source.sourceUnitId,'source-revision');
  edge('n:ref:'+source.sourceUnitId,'f:'+d.entry,'entry');
  for(const id of d.assets??[])edge('n:ref:'+source.sourceUnitId,'n:ref:'+id,'source-asset');
  for(const op of d.operations??[]){
    const id="op:"+op.id;
    nodes.push({id,label:op.id,kind:"resource",summary:"Planned "+op.kind+" · "+op.model,stats:{files:0,loc:0},planned:op});
    edge("n:ref:"+source.sourceUnitId,"n:"+id,"declares-operation");
    for(const input of op.inputs)edge("assetUnitId" in input?"n:ref:"+input.assetUnitId:"n:op:"+input.operationId,"n:"+id,"planned-input");
  }
  // Keep canonical port connections separate, even when both endpoints match.
  const canonical:GraphLink[]=semanticLinks.map(l=>({a:'n:ref:'+l.from,b:'n:ref:'+l.to,k:l.relation,w:1,metaLinkId:l.id,
    ...(l.sourceHandle&&l.targetHandle?{sourceHandle:l.sourceHandle,targetHandle:l.targetHandle}:{}),...(l.order?{order:l.order}:{})}));
  const graph:GraphProjection={project:{name:identity.title},nodes,files,links:[...links.values(),...canonical]};
  return {version:1 as const,frameUnitId:identity.frameUnitId,sourceUnitId:source.sourceUnitId,
    sourceRevision:source.sourceRevision,entry:d.entry,contentKind:d.contentKind,width:d.width,height:d.height,
    ...(d.timeline?{timeline:d.timeline}:{}),parameters:d.parameters??{},values:d.values??{},
    capabilities:d.capabilities??[],dependencies:d.dependencies??[],assets:d.assets??[],operations:d.operations??[],
    ...(identity.workId?{workId:identity.workId,resourceContext:'current-work' as const}:{}),
    references,semanticLinks,graph,diagnostics,truncated};
}

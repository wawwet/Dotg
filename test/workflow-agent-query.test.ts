import {expect,test} from 'vitest';
import {parseAgentQuery,runAgentQuery,selectedContext,type QueryView} from '../src/workspace/workflow/core/agent-query.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
const digest='b'.repeat(64),revision='a'.repeat(64),code='const camera = new Camera();';
const graph:GraphProjection={project:{name:'Work'},nodes:[
 {id:'camera',label:'Camera',kind:'camera',stats:{files:0,loc:0},creative:{kind:'camera',api:'three.PerspectiveCamera',sourceUnitId:'source',sourceRevision:revision,evidence:'static-source',location:{file:'scene.js',memberDigest:digest,start:6,end:27,line:1,endLine:1}}},
 {id:'render',label:'Renderer',kind:'renderer',stats:{files:0,loc:0}}
],files:[{p:'scene.js',n:'render',name:'scene.js',loc:1,digest}],links:[{a:'n:render',b:'n:camera',k:'render-input',w:1}]};
const scope={workId:'work',frameUnitId:'frame',sourceRevision:revision,expectedRevision:2};
const view:QueryView={...scope,revision:2,currentSourceRevision:revision,sourceUnitId:'source',graph};
const run=(raw:unknown)=>runAgentQuery(parseAgentQuery(raw),view,(f,h)=>{expect(f).toBe('scene.js');expect(h).toBe(digest);return code;});
test('read operations return bounded source evidence, not write authority',()=>{
 expect(run({action:'overview',frameUnitId:'frame',length:1})).toMatchObject({expectedRevision:2,nextOffset:1,counts:{nodes:2,files:1}});
 expect(run({action:'find',search:'camera',kind:'creative',...scope})).toMatchObject({items:[{id:'n:camera'}]});
 expect(run({action:'show',id:'n:camera',...scope})).toMatchObject(selectedContext(graph,'n:camera'));
 expect(run({action:'impact',id:'n:camera',...scope})).toMatchObject({items:[{id:'n:render',via:'render-input'}]});
 expect(run({action:'read',id:'n:camera',length:4,...scope})).toMatchObject({content:code.slice(6,10),start:6,end:10,nextOffset:4});
 expect(run({action:'read',id:'n:camera',offset:4,...scope})).toMatchObject({content:code.slice(10,27),nextOffset:null});
 expect(run({action:'read',id:'f:scene.js',...scope})).toMatchObject({content:code,memberDigest:digest});
});
test('untrusted fields, stale snapshots and unknown locations fail closed',()=>{
 for(const raw of [
  {action:'overview',frameUnitId:'frame',offset:2},
  {action:'read',id:'n:camera',...scope,offset:-1},
  {action:'read',id:'n:camera',...scope,length:8193},
  {action:'read',id:'n:camera',...scope,path:'../secret'},
  {action:'edit',...scope},
  {action:'show',id:'n:camera',frameUnitId:'frame'},
 ])expect(()=>parseAgentQuery(raw)).toThrow();
 expect(()=>run({action:'show',id:'n:camera',...scope,expectedRevision:3})).toThrow(/changed/);
 expect(()=>run({action:'read',id:'f:outside.js',...scope})).toThrow(/selection/);
 expect(()=>run({action:'read',id:'n:camera',...scope,offset:99})).toThrow(/offset/);
 expect(()=>runAgentQuery(parseAgentQuery({action:'read',id:'n:camera',...scope}),{...view,sourceUnitId:'other'},()=>code)).toThrow(/location/);
});

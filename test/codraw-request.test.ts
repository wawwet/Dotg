import {test,expect} from 'vitest';
import {parseWorkflowRequest,workflowPrompt} from '../src/codraw/core/request.js';
import type {GraphProjection} from '../src/synapse/query.js';
const graph:GraphProjection={project:{name:'Work'},nodes:[{id:'node',label:'Scene',kind:'resource',stats:{files:0,loc:0}}],files:[],links:[]};
const request=parseWorkflowRequest({mode:'change',frameUnitId:'frame',sourceRevision:'source-v1',expectedRevision:3,selected:'n:node'});
const view={frameUnitId:'frame',sourceRevision:'source-v1',workId:'work',graph};
test('admission refuses other scopes, revisions and invented selection IDs',()=>{
 expect(()=>workflowPrompt(request,'Edit','other',3,view)).toThrow(/Refresh/);
 expect(()=>workflowPrompt(request,'Edit','work',4,view)).toThrow(/Refresh/);
 expect(()=>workflowPrompt({...request,selected:'missing'},'Edit','work',3,view)).toThrow(/selection/);
 expect(workflowPrompt(request,'Edit','work',3,view)).toContain('expectedRevision');
 expect(()=>parseWorkflowRequest({...request,unexpected:true})).toThrow();
});
test('selected creative element context comes from admitted owner resources', () => {
  const resource = { unitId: 'node', owner: 'library', kind: 'camera', revision: 2, implementation: 'code' as const };
  const g = { ...graph, nodes: [{ ...graph.nodes[0], resource }] };
  const prompt = workflowPrompt(request, 'Change camera', 'work', 3, { ...view, graph: g });
  expect(prompt).toContain('"element"');
  expect(prompt).toContain('"implementation":"code"');
  expect(prompt).toContain('not proof of runtime behavior');
});
test('admitted change context contains directional trace, not a client supplied plan',()=>{
 const g:GraphProjection={...graph,nodes:[...graph.nodes,{id:'other',label:'Consumer',kind:'resource',stats:{files:0,loc:0}}],links:[{a:'n:other',b:'n:node',k:'depends_on',w:1,metaLinkId:'real',impactDirection:'incoming'}]};
 const p=workflowPrompt(request,'Edit','work',3,{...view,graph:g});
 expect(p).toContain('"trace"');expect(p).toContain('"metaLinkId":"real"');
});

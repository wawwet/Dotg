import {test,expect} from 'vitest';
import {parseWorkflowRequest,workflowPrompt} from '../src/workspace/workflow/core/request.js';
import {agentRequest,eventParser,parseAnswer} from '../src/workspace/workflow/surface/ui/ask.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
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
test('uses the scoped session stream rather than a new executor or console fallback',()=>{
 const r=agentRequest({botId:'bot',conversationId:'conversation',workId:'work',frameUnitId:'frame',sourceRevision:'source-v1',revision:3},'change','Edit','n:node','request-identity');
 expect(r.url).toBe('/amb/api/sessions/work/stream?bot=bot&conversation=conversation');
 expect(r.body.workflow).toEqual(request);
});
test('SSE parser accepts fragmented events and terminal status',()=>{
 const events:unknown[]=[];const p=eventParser(e=>events.push(e));
 p.push('event: te');p.push('xt\r\ndata: {"text":"hi"}\r\n\r');p.push('\nevent: done\ndata: {"conversationId":"conversation"}\n\n');p.end();
 expect(events).toEqual([{name:'text',data:{text:'hi'}},{name:'done',data:{conversationId:'conversation'}}]);
});
test('answer references must exist and non-JSON answers are retained',()=>{
 const a=parseAnswer(JSON.stringify({answer:'hi',items:[{id:'n:node'},{id:'invented'}],steps:[{id:'invented'}],followups:['more']}),graph);
 expect(a.items.map(x=>x.id)).toEqual(['n:node']);expect(a.steps).toEqual([]);expect(parseAnswer('Plain answer',graph).answer).toBe('Plain answer');
});

test('selected creative source evidence comes from admitted graph',()=>{
 const creative={kind:'camera' as const,api:'three.PerspectiveCamera',evidence:'static-source' as const,sourceUnitId:'source',sourceRevision:'source-v1',location:{file:'scene.js',memberDigest:'digest',start:10,end:40,line:2,endLine:2}};
 const g={...graph,nodes:[{...graph.nodes[0],creative}]};
 const prompt=workflowPrompt(request,'Change camera','work',3,{...view,graph:g});
 expect(prompt).toContain('"sourceEvidence"');expect(prompt).toContain('"file":"scene.js"');expect(prompt).toContain('not proof of runtime behavior');
});

test('admitted change context contains directional trace, not a client supplied plan',()=>{
 const g:GraphProjection={...graph,nodes:[...graph.nodes,{id:'other',label:'Consumer',kind:'resource',stats:{files:0,loc:0}}],links:[{a:'n:other',b:'n:node',k:'depends_on',w:1,metaLinkId:'real',impactDirection:'incoming'}]};
 const p=workflowPrompt(request,'Edit','work',3,{...view,graph:g});
 expect(p).toContain('"trace"');expect(p).toContain('"metaLinkId":"real"');
});

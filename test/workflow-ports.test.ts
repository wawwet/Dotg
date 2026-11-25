import {test,expect} from 'vitest';
import {projectBoardGraph} from '../src/workspace/board/board.js';
import {BoardNavigation} from '../src/workspace/board/navigation.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
import {detailsHtml} from '../src/workspace/workflow/surface/details.js';
const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'a',label:'Source',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'a',revision:1,owner:'library',kind:'image',ports:{inputs:[],outputs:[{id:'image',type:'image'},{id:'preview',type:'image'}]}}},{id:'b',label:'Target',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'b',revision:1,owner:'library',kind:'scene',ports:{inputs:[{id:'reference',type:'image'},{id:'mask',type:'image'}],outputs:[]}}}],files:[],links:[{a:'n:a',b:'n:b',k:'workflow-flow',w:1,metaLinkId:'link1',sourceHandle:'image',targetHandle:'reference'},{a:'n:a',b:'n:b',k:'workflow-flow',w:1,metaLinkId:'link2',sourceHandle:'preview',targetHandle:'mask'}]};
test('canonical links stay distinct and inspector exposes their exact ports',()=>{
 const board=projectBoardGraph(graph);
 expect(board.edges.map(e=>e.metaLinkId)).toEqual(['link1','link2']);
 const navigation=new BoardNavigation(board,true);
 expect(navigation.project().edges.map(e=>e.metaLinkId).sort()).toEqual(['link1','link2']);
 const html=detailsHtml(board,graph,null,{reveal:()=>{},open:()=>{}},board.edges[1]);
 expect(html).toContain('link2');expect(html).toContain('preview');expect(html).toContain('mask');
});

import {test,expect} from 'vitest';
import {detailsHtml} from '../src/workspace/workflow/surface/details.js';
import type {BoardGraph} from '../src/workspace/board/board.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
const board:BoardGraph={title:'Scene',nodes:[{id:'n:root',label:'<Scene>',kind:'ui'},{id:'f:file.ts',label:'File',parentId:'n:root',path:'file.ts'},{id:'n:media',label:'Media'}],edges:[{id:'e',source:'f:file.ts',target:'n:media',kind:'references'}]};
const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'root',label:'<Scene>',kind:'ui',stats:{files:1,loc:5}}],files:[],links:[],recent:{tasks:[{title:'Edit'}],items:[{id:'f:file.ts',task:0,note:'Changed'}]}};
const actions={reveal:()=>{},open:()=>{},ask:()=>{}};
test('inspector keeps nested recent work, dependencies and original sections without executable labels',()=>{
 const html=detailsHtml(board,graph,'n:root',actions);
 expect(html).toContain('&lt;Scene&gt;');expect(html).not.toContain('<Scene>');
 expect(html).toContain('Recent work inside');expect(html).toContain('Depends on');
 expect(html).toContain('data-open="n:root"');
});

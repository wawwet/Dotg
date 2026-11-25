import {test,expect} from 'vitest';
import {sceneLenses} from '../src/workspace/workflow/surface/ui/screens.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
test('scene lens follows actual source references and declared assets, not unrelated session resources',()=>{
 const graph:GraphProjection={project:{name:'Scene'},nodes:['ref:frame','ref:image','ref:unrelated','source'].map(id=>({id,label:id,kind:'resource',stats:{files:0,loc:0}})),files:['index.html','scene.ts','unused.ts'].map(p=>({p,n:'source',name:p,loc:1})),links:[{a:'f:index.html',b:'f:scene.ts',k:'import',w:1},{a:'f:scene.ts',b:'f:index.html',k:'import',w:1}]};
 expect(sceneLenses(graph,'frame','index.html',['image'])[0].items.map(i=>i.id)).toEqual(['n:ref:frame','f:index.html','f:scene.ts','n:ref:image']);
 expect(sceneLenses(graph,'missing','index.html',[])).toEqual([]);
});

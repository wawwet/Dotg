import {test,expect} from 'vitest';
import {searchItems,searchMarkup,legendMarkup,flowMarkup} from '../src/workspace/workflow/surface/ui/controls.js';
import type {BoardGraph} from '../src/workspace/board/board.js';
const graph:BoardGraph={nodes:[{id:'n:a',label:'Camera',kind:'ui',type:'node'},{id:'f:a',label:'camera.ts',type:'file',parentId:'n:a'},{id:'s:a',label:'camera',type:'symbol',kind:'function',parentId:'f:a'},{id:'r:0',label:'Render',type:'route',method:'GET',path:'/render',parentId:'n:a'}],edges:[{id:'e',source:'n:a',target:'f:a',kind:'uses'}]};
test('search restores root suggestions, technical gating and original rich row structure',()=>{
 expect(searchItems(graph,'',false).map(n=>n.id)).toEqual(['n:a']);
 expect(searchItems(graph,'camera',false).map(n=>n.id)).toEqual(['n:a','f:a']);
 expect(searchItems(graph,'camera',true).some(n=>n.id==='s:a')).toBe(true);
 expect(searchItems(graph,'camera missing',true)).toEqual([]);
 expect(searchMarkup(searchItems(graph,'render',false),0)).toContain('class="method"');
 expect(searchMarkup([],0)).toContain('No matches');
 expect(searchMarkup([{id:'x',label:'<img onerror=x>'}],0)).not.toContain('<img');
});
test('connection rows retain original toggles, totals and disabled badge count',()=>{
 const v=legendMarkup(graph,new Map([['uses',false]]),false);
 expect(v.off).toBe(1);expect(v.html).toContain('class="off"');expect(v.html).toContain('class="tog"');expect(v.html).toContain('data-kind="uses"');
});
test('flow bar has named steps, dots, navigation and escaped notes',()=>{
 const flow={title:'Render',steps:[{ref:'n:a',note:'<unsafe>'},{ref:'f:a',note:'Done'}]};
 const first=flowMarkup(flow,0,graph);expect(first).toContain('Camera');expect(first).toContain('camera.ts');expect(first).toContain('class="dots"');expect(first).toContain('&lt;unsafe&gt;');expect(first).toContain('disabled');
 expect(flowMarkup(flow,1,graph)).toContain('Finish flow');
});

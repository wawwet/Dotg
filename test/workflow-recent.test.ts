import {test,expect} from 'vitest';
import {observedChanges,recentProjection,type Snapshot} from '../src/workspace/workflow/surface/ui/recent.js';
const snap=(revision:string,digest:string):Snapshot=>({workId:'work',frameUnitId:'frame',sourceRevision:revision,graph:{project:{name:'Scene'},nodes:[],files:[{p:'index.html',n:'source',name:'index.html',loc:1,digest}],links:[]}});
test('recent work compares actual content digests rather than line counts or agent claims',()=>{
 const a=snap('a','digest-a'),b=snap('b','digest-b'),diff=observedChanges(a,b)!;
 expect(diff.items).toEqual([{id:'f:index.html',task:0,note:'Committed member content changed',change:'changed'}]);
 expect(recentProjection(b.graph,diff).recent?.items).toEqual(diff.items);
 expect(b.graph.recent).toBeUndefined();
 expect(observedChanges(b,b)).toBeUndefined();
 expect(observedChanges(a,{...b,workId:'other'})).toBeUndefined();
});
test('incomplete projection does not claim missing source members were deleted',()=>{
 const a=snap('a','digest-a'),b={...snap('b','digest-b'),truncated:true,graph:{...a.graph,files:[]}};
 expect(observedChanges(a,b)?.removed).toEqual([]);
});

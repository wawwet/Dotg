import {test,expect} from 'vitest';
import {sourcePatch,type EditorView} from '../src/workspace/workflow/surface/ui/blueprint.js';
const view:EditorView={scope:{botId:'b',conversationId:'c',workId:'w',frameUnitId:'f',sourceRevision:'s',revision:1},graph:{project:{name:'scene'},nodes:[{id:'ref:img',label:'Image',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'img',revision:1,owner:'library',kind:'image',preview:{assetId:'asset',kind:'image'}}}],files:[],links:[]},parameters:{light:{type:'number',default:1,min:0,max:2},show:{type:'boolean',default:true}},values:{light:1,show:true},assets:[]};
test('draft computes only changed values and admitted Library references',()=>{
 expect(sourcePatch(view,{light:1,show:true},[])).toEqual({});
 expect(sourcePatch(view,{light:0,show:false},['img'])).toEqual({parameterValues:{light:0,show:false},assetReferences:['img']});
 expect(()=>sourcePatch(view,{light:3},[])).toThrow(/Invalid parameter/);
 expect(()=>sourcePatch(view,{missing:1},[])).toThrow(/Unknown parameter/);
 expect(()=>sourcePatch(view,{},['unknown'])).toThrow(/Invalid source references/);
 expect(sourcePatch({...view,assets:['img']},{},[])).toEqual({assetReferences:[]});
});

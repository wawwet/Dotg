import {test,expect} from 'vitest';
import {operationOutputs,cardPreview} from '../src/workspace/workflow/surface/cards.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
const image=(id:string)=>({id,label:id,kind:'resource',stats:{files:0,loc:0},resource:{unitId:id,revision:0,owner:'files',kind:'image',preview:{assetId:id+'-asset',kind:'image' as const}}});
const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'op',label:'Operation',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'op',revision:0,owner:'media',kind:'image-operation',operation:{kind:'image',model:'model',status:'done',updatedAt:'2026-01-01'}}},image('input'),image('output'),image('fake')],files:[],links:[{a:'n:op',b:'n:input',k:'uses',w:1,metaLinkId:'input-link'},{a:'n:op',b:'n:fake',k:'produces',w:1},{a:'n:op',b:'n:output',k:'produces',w:1,metaLinkId:'output-link'}]};
test('operation preview comes only from an actual canonical output, never the input or an inferred edge',()=>{
 expect(operationOutputs(graph,'n:op').map(x=>x.id)).toEqual(['n:output']);
 expect(cardPreview(graph,{id:'n:op',label:'Operation'})).toEqual({assetId:'output-asset',kind:'image'});
 expect(cardPreview({...graph,links:graph.links.slice(0,2)},{id:'n:op',label:'Operation'})).toBeUndefined();
});

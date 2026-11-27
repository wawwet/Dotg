import {test,expect} from 'vitest';
import {operationOutputs,cardPreview,creativeRows,creativePortPoint,creativeCardWidth,creativeCardKind,creativePortConnections,modelSettings} from '../src/workspace/workflow/surface/cards.js';
import type {GraphProjection} from '../src/synapse/query.js';
const image=(id:string)=>({id,label:id,kind:'resource',stats:{files:0,loc:0},resource:{unitId:id,revision:0,owner:'files',kind:'image',preview:{assetId:id+'-asset',kind:'image' as const}}});
const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'op',label:'Operation',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'op',revision:0,owner:'media',kind:'image-operation',operation:{kind:'image',model:'model',status:'done',updatedAt:'2026-01-01'}}},image('input'),image('output'),image('fake')],files:[],links:[{a:'n:op',b:'n:input',k:'uses',w:1,metaLinkId:'input-link'},{a:'n:op',b:'n:fake',k:'produces',w:1},{a:'n:op',b:'n:output',k:'produces',w:1,metaLinkId:'output-link'}]};
test('operation preview comes only from an actual canonical output, never the input or an inferred edge',()=>{
 expect(operationOutputs(graph,'n:op').map(x=>x.id)).toEqual(['n:output']);
 expect(cardPreview(graph,{id:'n:op',label:'Operation'})).toEqual({assetId:'output-asset',kind:'image'});
 expect(cardPreview({...graph,links:graph.links.slice(0,2)},{id:'n:op',label:'Operation'})).toBeUndefined();
});


test('creative sockets use declared row positions and model fields use only catalog choices',()=>{
  const item = {id:'ref:film',label:'Film',kind:'resource',stats:{files:0,loc:0},
    resource:{unitId:'film',revision:1,owner:'library',kind:'video',
      implementation:'model' as const,configurable:true,
      configuration:{implementation:'model' as const},
      ports:{inputs:[{id:'prompt',type:'text'},{id:'start',type:'image'},{id:'end',type:'image'}],
        outputs:[{id:'result',type:'video'}]}}};
  const g:GraphProjection={project:{name:'Film'},nodes:[item],files:[],links:[]};
  const position={id:'n:ref:film',x:400,y:100,width:300,height:800};
  expect(creativeRows(item)?.find(row=>row.kind==='preview')?.height).toBe(216);
  const start=creativePortPoint(g,position.id,'start','input',position)!;
  const end=creativePortPoint(g,position.id,'end','input',position)!;
  expect(start.x).toBe(400);
  const prompt = creativePortPoint(g, position.id, 'prompt', 'input', position)!;
  expect(prompt.y).toBe(458);
  expect(end.y-start.y).toBe(34);
  expect(creativePortPoint(g,position.id,'result','output',position)?.x).toBe(700);
  expect(creativePortPoint(g,position.id,'missing','input',position)).toBeUndefined();
  expect(modelSettings({id:'actual',declared:{ratios:['16:9'],seconds:[5,10]}}))
    .toEqual([{key:'ratio',label:'Aspect ratio',options:['16:9']},{key:'seconds',label:'Duration',options:[5,10]}]);
  expect(modelSettings(undefined)).toEqual([]);
});


test('reference card widths and anchors remain tied to actual resource types', () => {
  const input = { ...image('input'), resource: { ...image('input').resource,
    implementation: 'asset' as const, ports: { inputs: [], outputs: [{ id: 'image', type: 'image' }] } } };
  const g: GraphProjection = { project: { name: 'Cards' }, nodes: [input], files: [], links: [] };
  expect(creativeCardKind(input)).toBe('image');
  expect(creativeCardWidth(input)).toBe(148);
  const position = { id: 'n:input', x: 100, y: 200, width: 148, height: 205 };
  expect(creativePortPoint(g, position.id, 'image', 'output', position))
    .toEqual({ x: 248, y: 315, type: 'image' });
  const text = { ...input, resource: { ...input.resource, kind: 'text', preview: undefined,
    ports: { inputs: [], outputs: [{ id: 'text', type: 'text' }] } } };
  expect(creativeCardWidth(text)).toBe(220);
  expect(creativeRows(text)?.some(row => row.kind === 'preview')).toBe(false);
});


test('port connection counts use canonical links and the exact endpoint', () => {
  const g: GraphProjection = {
    project: { name: 'Sockets' },
    nodes: [],
    files: [],
    links: [
      { a: 'n:a', b: 'n:b', k: 'workflow-flow', w: 1, metaLinkId: 'one', sourceHandle: 'result', targetHandle: 'prompt' },
      { a: 'n:a', b: 'n:c', k: 'workflow-flow', w: 1, metaLinkId: 'two', sourceHandle: 'result', targetHandle: 'reference' },
      { a: 'n:a', b: 'n:b', k: 'workflow-flow', w: 1, sourceHandle: 'result', targetHandle: 'prompt' },
      { a: 'n:a', b: 'n:b', k: 'uses', w: 1, metaLinkId: 'legacy' }
    ]
  };
  expect(creativePortConnections(g, 'n:a', 'result', 'output')).toBe(2);
  expect(creativePortConnections(g, 'n:b', 'prompt', 'input')).toBe(1);
  expect(creativePortConnections(g, 'n:b', 'reference', 'input')).toBe(0);
  expect(creativePortConnections(g, 'n:a', 'result', 'input')).toBe(0);
});

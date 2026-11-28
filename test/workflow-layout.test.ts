import {test} from 'vitest';
import assert from 'node:assert/strict';
import {layoutRequest,arrangeWorkflow,routeWorkflowPort,routeWorkflowConnection} from '../src/workspace/workflow/surface/layout.js';
import {connectionPath} from '../src/workspace/board/connections.js';
import type {BoardNode,BoardEdge} from '../src/workspace/board/board.js';
const nodes:BoardNode[]=[{id:'a',label:'A',type:'connector',connectorSide:'in'},{id:'b',label:'B'},{id:'c',label:'C',kind:'external'}];
const edges:BoardEdge[]=[{id:'ab',source:'a',target:'b'},{id:'bc',source:'b',target:'c'}];
const measure=(_n:BoardNode,d:number)=>({width:300,height:128+d});
test('original layered options, connector constraints and measured degrees are retained',()=>{
  const g=layoutRequest(nodes,edges,measure);
  assert.equal(g.layoutOptions['elk.layered.nodePlacement.strategy'],'NETWORK_SIMPLEX');
  assert.equal(g.layoutOptions['elk.layered.spacing.nodeNodeBetweenLayers'],'130');
  assert.equal(g.children[0].layoutOptions?.['elk.layered.layering.layerConstraint'],'FIRST_SEPARATE');
  assert.equal(g.children[2].layoutOptions?.['elk.layered.layering.layerConstraint'],'LAST');
  assert.equal(g.children[1].height,130);
  assert.deepEqual(g.edges.map(e=>e.id),['ab','bc']);
});
test('layout transforms only presentation coordinates and edge sections',async()=>{
  const result=await arrangeWorkflow({layout:async g=>({...g,children:g.children.map((n,i)=>({...n,x:i*450,y:40})),edges:g.edges.map(e=>({...e,sections:[{startPoint:{x:300,y:40},bendPoints:[{x:375,y:40}],endPoint:{x:450,y:40}}]}))})},nodes,edges,measure);
  assert.equal(result.nodes[1].x,450);
  assert.equal(result.edges[0].points.length,2);
  assert.equal(result.edges[0].curve,'cubic');
  assert.equal(result.edges[0].portType,undefined);
  assert.equal(result.bounds.w,1200);
  assert.equal(nodes[1].x,undefined);
});


test('typed edges use exact named port anchors, not ELK card centers',async()=>{
  const typed=[{id:'ab',source:'a',target:'b',sourceHandle:'result',targetHandle:'reference'}];
  const result=await arrangeWorkflow({layout:async g=>({...g,
    children:g.children.map((n,i)=>({...n,x:i*450,y:40})),
    edges:g.edges.map(e=>({...e,sections:[{startPoint:{x:0,y:0},endPoint:{x:0,y:0}}]}))
  })},nodes.slice(0,2),typed,measure,(id,_port,direction,position)=>({
    x:position.x+(direction==='output'?position.width:0),
    y:position.y+(id==='a'?20:60),type:'image'
  }));
  assert.equal(result.edges[0].curve,'cubic');
  assert.deepEqual(result.edges[0].points,[{x:300,y:60,type:'image'},{x:450,y:100,type:'image'}]);
});


test('moving a card retains exact typed sockets and the unaffected endpoint', () => {
  const edge = { id: 'ab', source: 'a', target: 'b', sourceHandle: 'result', targetHandle: 'reference' };
  const positions = new Map([
    ['a', { id: 'a', x: 20, y: 30, width: 300, height: 200 }],
    ['b', { id: 'b', x: 450, y: 80, width: 300, height: 200 }]
  ]);
  const anchor: Parameters<typeof routeWorkflowPort>[2] = (_id, _port, direction, position) => ({
    x: position.x + (direction === 'output' ? position.width : 0),
    y: position.y + (direction === 'output' ? 25 : 110),
    type: 'image'
  });
  const before = routeWorkflowPort(edge, positions, anchor)!;
  positions.set('a', { ...positions.get('a')!, x: -40, y: 150 });
  const after = routeWorkflowPort(edge, positions, anchor)!;
  assert.equal(after.curve, 'cubic');
  assert.deepEqual(after.points[0], { x: 260, y: 175, type: 'image' });
  assert.deepEqual(after.points[1], before.points[1]);
});


test('legacy relationships use a neutral curve and move with the cards without fabricated sockets', () => {
  const edge = { id: 'ab', source: 'a', target: 'b' };
  const positions = new Map([
    ['a', { id: 'a', x: 0, y: 0, width: 100, height: 80 }],
    ['b', { id: 'b', x: 200, y: 40, width: 100, height: 80 }]
  ]);
  const before = routeWorkflowConnection(edge, positions)!;
  assert.deepEqual(before.points, [{ x: 100, y: 40 }, { x: 200, y: 80 }]);
  assert.equal(before.portType, undefined);
  assert.equal(connectionPath(before), 'M100,40 C150,40 150,80 200,80');
  positions.set('b', { ...positions.get('b')!, x: 110 });
  const near = routeWorkflowConnection(edge, positions)!;
  assert.equal(connectionPath(near), 'M100,40 C144,40 66,80 110,80');
  positions.set('b', { ...positions.get('b')!, x: -200 });
  const reversed = routeWorkflowConnection(edge, positions)!;
  assert.equal(connectionPath(reversed), 'M100,40 C250,40 -350,80 -200,80');
  assert.equal(routeWorkflowConnection({ ...edge, target: 'a' }, positions), null);
});

import {test,expect} from 'vitest';
import {tourSteps} from '../src/workspace/workflow/surface/ui/tour.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'source',label:'Source',kind:'module',stats:{files:2,loc:30}},{id:'asset',label:'Image',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'asset',revision:1,owner:'library',kind:'image'}},{id:'dep',label:'Dependency',kind:'external',stats:{files:0,loc:0}}],files:[],links:[],flows:[{title:'Declared flow',steps:[{ref:'n:source',note:'Source'}]}]};
test('tour navigates canonical projection items without inventing an execution trace',()=>{
  const steps=tourSteps(graph);
  expect(steps[0].ref).toBe('root');
  expect(steps.some(s=>s.ref==='n:asset')).toBe(true);
  expect(steps.at(-1)?.note).toContain('not an execution trace');
});

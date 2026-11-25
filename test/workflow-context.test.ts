import {test} from 'vitest';
import assert from 'node:assert/strict';
import {createUnit} from '../src/meta/Unit.js';
import {createFacet} from '../src/meta/Facet.js';
import {resourcePorts} from '../src/workspace/workflow/core/context.js';

test('existing Meta ports are projected with their real IDs and types',()=>{
  const unit=createUnit('resource','bot:one',{'graph-ports':createFacet(1,{inputs:{reference:{type:'image',multiple:true},bad:{type:17}},outputs:{result:{type:'image'}}})});
  assert.deepEqual(resourcePorts(unit),{inputs:[{id:'reference',type:'image',multiple:true}],outputs:[{id:'result',type:'image'}]});
  assert.equal(resourcePorts(createUnit('other','bot:one')),undefined);
});

import {test,expect} from 'vitest';
import {validateOperations} from '../src/codraw/core/operations.js';
import {normalizeBundle} from '../src/codraw/core/source.js';
const asset='r:'+'a'.repeat(40);
const image={id:'image',kind:'image',model:'example-image',prompt:'Build a house',inputs:[{assetUnitId:asset,kind:'image'}]};
const video={id:'video',kind:'video',model:'example-video',prompt:'Animate',inputs:[{operationId:'image'}]};
test('validates declarations without invoking any model',()=>{
 expect(()=>validateOperations([image,video],[asset],()=> 'image')).not.toThrow();
 expect(()=>validateOperations([image,video],[],()=> 'image')).toThrow(/asset reference/);
 expect(()=>validateOperations([image,video],[asset],()=> 'audio')).toThrow(/asset reference/);
 expect(()=>validateOperations([video])).toThrow(/unknown upstream/);
 expect(()=>validateOperations([image,image])).toThrow(/declaration/);
 expect(()=>validateOperations([{...image,inputs:[{operationId:'video'}]},video])).toThrow(/cycle/);
});
test('source revisions retain declarations and member bytes separately',()=>{
 const composition={width:32,height:32,contentKind:'2d' as const};
 const source={entry:'index.html',files:[{path:'index.html',content:'<canvas></canvas>'}],assets:[asset],operations:[image,video]};
 const a=normalizeBundle(composition,'canvas2d',source,{asset:()=>true,assetKind:()=> 'image'});
 expect(a.definition.operations).toEqual(source.operations);
 expect(a.source.operations).toEqual(source.operations);
 expect(a.definition.files[0].bytes).toBe(17);
});

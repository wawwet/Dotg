import {test,expect} from 'vitest';
import {extractCreative} from '../src/workspace/workflow/core/creative.js';
const three=(s:string)=>s==='three';
const run=(s:string,file='scene.js')=>extractCreative(s,file,'digest',three);
test('recognizes only admitted Three imports and direct constructor arguments',()=>{
 const r=run('import {Mesh as M, BoxGeometry} from "three"; const g=new BoxGeometry(); const mesh=new M(g); const fake=new Other.Mesh(g);');
 expect(r.components.map(x=>[x.name,x.kind])).toEqual([['g','geometry'],['mesh','object']]);
 expect(r.relations.map(x=>x.kind)).toEqual(['creative-dependency']);
 expect(extractCreative('import {Mesh} from "three"; const mesh=new Mesh();','scene.js','digest',()=>false).components).toEqual([]);
});
test('inline canvas evidence preserves positions and multiple bindings',()=>{
 const html='<html>\n<script>\nconst c=document.querySelector("canvas"),g=c.getContext("2d");\ng.fillRect(0,0,10,10);\n</script></html>';
 const r=run(html,'index.html');
 expect(r.components.map(x=>[x.name,x.kind,x.location.line])).toEqual([['c','canvas',3],['g','context',3],['fillRect','draw',4]]);
 expect(r.relations.map(x=>x.kind)).toEqual(['canvas-context','draw-target']);
 expect(html.slice(r.components[2].location.start,r.components[2].location.end)).toBe('g.fillRect(0,0,10,10)');
});
test('comments, strings, nested scopes and unsupported lexical expressions are not nodes',()=>{
 const r=run('import * as T from "three"; // const ghost=new T.Mesh();\nconst s="const ghost=new T.Scene()"; function f(){const hidden=new T.Mesh();} const real=new T.Scene(); const rx=/const bogus=new T.Mesh()/; const later=new T.Mesh();');
 expect(r.components.map(x=>x.name)).toEqual(['real']);expect(r.partial).toBe(true);
});
test('unknown arguments and incomplete constructors are not inferred',()=>{
 const r=run('import * as T from "three"; const scene=new T.Scene(); const renderer=new T.WebGLRenderer(); renderer.render(scene,unknown); const unfinished=new T.Mesh(');
 expect(r.components.map(x=>x.name)).toEqual(['scene','renderer']);
 expect(r.relations.map(x=>x.kind)).toEqual(['render-input']);expect(r.partial).toBe(true);
});

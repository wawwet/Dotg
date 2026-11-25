import {test,expect} from 'vitest';
import {extractCreative} from '../src/workspace/workflow/core/creative.js';
import {astAvailable} from '../src/workspace/workflow/core/ast.js';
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

test('SVG and HTML retain actual source positions and local fragment dependencies',()=>{
 const html='<html><script>const text="<svg><path/></svg>";</script><!-- <svg><path/></svg> --><svg id="stage"><defs><linearGradient id="paint"/></defs><g id="hero"><rect id="body" fill="url(#paint)"/><animate attributeName="x"/></g><image href="./portrait.png"/></svg><video src="clip.mp4"></video></html>';
 const r=run(html,'index.html');
 const body=r.components.find(x=>x.name==='body')!,paint=r.components.find(x=>x.name==='paint')!;
 expect(html.slice(body.location.start,body.location.end)).toBe('<rect id="body" fill="url(#paint)"/>');
 expect(r.relations.some(x=>x.from===body.key&&x.to===paint.key&&x.kind==='svg-reference')).toBe(true);
 expect(r.components.filter(x=>x.api==='svg.svg')).toHaveLength(1);
 expect(r.components.some(x=>x.kind==='motion')).toBe(true);
 expect(r.references.map(x=>x.value)).toEqual(['./portrait.png','clip.mp4']);
});
test('direct declared React and p5 patterns are distinguished from unrelated names',()=>{
 const code='import React from "react"; import P from "p5"; const icon=React.createElement("svg",{}); const sketch=new P(()=>{}); sketch.rect(0,0,10,10); const fake=Other.createElement("svg");';
 const r=extractCreative(code,'scene.js','digest',three,()=>undefined,(s,n)=>s===n);
 expect(r.components.map(x=>x.api)).toEqual(['react.createElement(svg)','p5.instance','p5.rect']);
 expect(r.relations.map(x=>x.kind)).toEqual(['draw-target']);
 expect(run(code).components).toEqual([]);
});
test('direct Codraw bridge lookups retain only literal binding evidence',()=>{
 const r=run('import {MeshStandardMaterial} from "three"; const color=window.CODRAW_PARAMETERS.color; const mat=new MeshStandardMaterial({color:color}); const img=new Image(); img.src=window.CODRAW_ASSETS["r:asset"];');
 expect(r.references.map(x=>[x.kind,x.value])).toEqual([['parameter','color'],['asset','r:asset']]);
});

test('Three texture loader chains retain real asset evidence',()=>{
 const r=run('import * as T from "three"; const tex=new T.TextureLoader().load(window.CODRAW_ASSETS["r:asset"]); const mat=new T.MeshStandardMaterial(); mat.map=tex;');
 expect(r.components.map(x=>x.api)).toEqual(['three.TextureLoader.load','three.MeshStandardMaterial']);
 expect(r.references.map(x=>[x.kind,x.value])).toEqual([['asset','r:asset']]);
 expect(r.relations.map(x=>x.kind)).toEqual(['creative-property']);
});
test('only directly registered simple callbacks gain motion evidence',()=>{
 const code='import * as T from "three"; const scene=new T.Scene(); const camera=new T.PerspectiveCamera(); const renderer=new T.WebGLRenderer(); function tick(){renderer.render(scene,camera);} function unrelated(){renderer.render(scene,camera);} renderer.setAnimationLoop(tick);';
 const r=run(code);
 const callback=r.components.find(x=>x.name==='tick')!;
 expect(callback.kind).toBe('motion');expect(r.components.some(x=>x.name==='unrelated')).toBe(false);
 expect(r.relations.some(x=>x.to===callback.key&&x.kind==='animation-registration')).toBe(true);
 expect(r.relations.filter(x=>x.kind==='render-input')).toHaveLength(2);
});
test('a registered function with local shadow bindings is not analyzed as motion',()=>{
 const r=run('import * as T from "three"; const renderer=new T.WebGLRenderer(); function tick(){const renderer=other;renderer.render(scene,camera);} renderer.setAnimationLoop(tick);');
 expect(r.components.map(x=>x.name)).toEqual(['renderer']);
});

test('CSS keyframes preserve source spans and only explicit animation-name rules',()=>{
 const css='/* @keyframes fake {to{}} */\n@keyframes rise { from {opacity:0;} 50%, to { opacity:1; } } #hero {animation-name: rise;} #other {content:"animation-name: ghost;";}';
 const r=run(css,'motion.css');
 expect(r.components.map(x=>x.name)).toEqual(['rise','from','50%, to']);
 expect(r.relations).toHaveLength(2);expect(r.styleBindings).toHaveLength(1);
 expect(r.styleBindings[0]).toMatchObject({id:'hero',name:'rise'});
 const l=r.styleBindings[0].location;expect(css.slice(l.start,l.end)).toBe('animation-name: rise');
 expect(run('@media(x){@keyframes ghost{to{}}}','motion.css').components).toEqual([]);
 expect(run('@keyframes x {to{opacity:1;}','motion.css').components).toEqual([]);
 expect(run('#hero {animation-name: var(--name);}','motion.css').styleBindings).toEqual([]);
});
test('inline stylesheet offsets refer to original HTML',()=>{
 const html='<html><style>@keyframes fade {to{opacity:0}} #hero{animation-name:fade}</style><svg><rect id="hero"/></svg></html>';
 const r=run(html,'index.html'),k=r.components.find(x=>x.api==='css.keyframes')!;
 expect(html.slice(k.location.start,k.location.end)).toBe('@keyframes fade {to{opacity:0}}');
 expect(r.components.find(x=>x.name==='hero')?.markupId).toBe('hero');
});

test('AST identifies JSX components, nested elements and direct bridge bindings',()=>{
 expect(astAvailable()).toBe(true);
 const code='function Hero(){return <svg><rect id="body" fill={window.CODRAW_PARAMETERS.tint}/></svg>;} const view=<div><Hero/><img src={window.CODRAW_ASSETS["r:asset"]}/></div>; const fake="<svg><path/></svg>";';
 const r=run(code,'scene.jsx');
 const hero=r.components.find(x=>x.api==='jsx.component')!,use=r.components.find(x=>x.api==='jsx.Hero')!,body=r.components.find(x=>x.name==='body')!;
 expect(hero.name).toBe('Hero');expect(body.kind).toBe('geometry');
 expect(r.relations.some(x=>x.from===use.key&&x.to===hero.key&&x.kind==='jsx-component')).toBe(true);
 expect(r.references.map(x=>[x.kind,x.value])).toEqual([['parameter','tint'],['asset','r:asset']]);
 expect(r.components.some(x=>x.api==='jsx.path')).toBe(false);
 expect(code.slice(body.location.start,body.location.end)).toBe('<rect id="body" fill={window.CODRAW_PARAMETERS.tint}/>');
});
test('AST binds direct p5 instance lifecycle calls to actual receiver',()=>{
 const code='import P from "p5"; const sketch=new P(s=>{s.setup=()=>{s.createCanvas(100,100);};s.draw=()=>{s.rect(0,0,10,10);other.rect(1,2,3,4);};});';
 const r=extractCreative(code,'scene.js','digest',three,()=>undefined,(s,n)=>s===n);
 expect(r.components.filter(x=>x.api==='p5.instance')).toHaveLength(1);
 const draw=r.components.find(x=>x.api==='p5.draw')!,rect=r.components.find(x=>x.api==='p5.rect')!;
 expect(r.components.filter(x=>x.api==='p5.rect')).toHaveLength(1);
 expect(r.relations.some(x=>x.from===draw.key&&x.to===rect.key&&x.kind==='scene-member')).toBe(true);
});
test('JSX shadowed global and invalid syntax do not grant bridge access',()=>{
 const r=run('function Hero(window){return <img src={window.CODRAW_ASSETS["r:asset"]}/>;}','scene.jsx');
 expect(r.references).toEqual([]);
 expect(run('const broken=<svg><rect/></div>','scene.jsx').components).toEqual([]);
});

test('a shadowed JSX component name does not create a false definition edge',()=>{
 const r=run('function Hero(){return <rect/>;} function Other(Hero){return <Hero/>;}','scene.jsx');
 expect(r.relations.filter(x=>x.kind==='jsx-component')).toEqual([]);
});
test('reassigned p5 instance parameter is not traced as the imported instance',()=>{
 const r=extractCreative('import P from "p5"; const sketch=new P(s=>{s=other;s.draw=()=>{s.rect(1,2,3,4);};});','scene.js','digest',three,()=>undefined,(s,n)=>s===n);
 expect(r.components.some(x=>x.api==='p5.rect')).toBe(false);
});

test('literal browser media elements retain source bindings and Three video texture dependencies', () => {
  const code = [
    'import * as THREE from "three";',
    'const video = document.createElement("video");',
    'video.src = window.CODRAW_ASSETS["r:video"];',
    'const texture = new THREE.VideoTexture(video);',
    'const audio = document.createElement("audio");',
    'audio.src = window.CODRAW_ASSETS["r:audio"];',
    'const image = document.createElement("img");',
    'image.src = window.CODRAW_ASSETS["r:image"];',
    'const dynamic = document.createElement(tag);',
    'const unknown = document.querySelector("video");'
  ].join('\n');
  const result = run(code);
  expect(result.components.map(item => [item.name, item.kind])).toEqual([
    ['video', 'video'],
    ['texture', 'texture'],
    ['audio', 'audio'],
    ['image', 'image']
  ]);
  expect(result.references.map(ref => [ref.kind, ref.value])).toEqual([
    ['asset', 'r:video'],
    ['asset', 'r:audio'],
    ['asset', 'r:image']
  ]);
  const video = result.components.find(item => item.name === 'video')!;
  const texture = result.components.find(item => item.name === 'texture')!;
  expect(result.relations.some(link =>
    link.from === texture.key &&
    link.to === video.key &&
    link.kind === 'creative-dependency'
  )).toBe(true);
});

test('ordinary arithmetic and comparisons do not truncate later creative components', () => {
  const code = [
    'import * as THREE from "three";',
    'const camera = new THREE.PerspectiveCamera(42, 1280 / 720, 0.1, 100);',
    'const floor = new THREE.Mesh();',
    'floor.rotation.x = -Math.PI / 2;',
    'const light = new THREE.DirectionalLight(0xffffff, 2);',
    'for (let i = 0; i < 3; i++) { floor.position.x = i; }',
    'const texture = new THREE.TextureLoader().load(window.CODRAW_ASSETS["r:background"]);',
    'const rx = /const fake = new THREE.Mesh()/;',
    'const later = new THREE.Mesh();'
  ].join('\n');
  const result = run(code);
  expect(result.components.map(item => [item.name, item.kind])).toEqual([
    ['camera', 'camera'],
    ['floor', 'object'],
    ['light', 'light'],
    ['texture', 'texture']
  ]);
  expect(result.references.map(ref => ref.value)).toContain('r:background');
  expect(result.partial).toBe(true);
});

test('a division operator is admitted even when a regex elsewhere contains fake code', () => {
  const code = 'import * as T from "three"; const camera = new T.PerspectiveCamera(40, 16 / 9); const rx = /new T.Mesh()/; const fake = new T.Mesh();';
  const result = run(code);
  expect(result.components.map(item => item.name)).toEqual(['camera']);
  expect(result.partial).toBe(true);
});

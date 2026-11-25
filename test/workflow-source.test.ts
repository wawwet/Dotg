import {test} from 'vitest';
import assert from 'node:assert/strict';
import {projectWorkflow,type WorkflowSource,type WorkflowIdentity} from '../src/workspace/workflow/core/source.js';
import {createGraphQuery,creativeProjection} from '../src/workspace/workflow/core/graph-query.js';
const contents=[{path:'index.html',content:'<script type="module" src="./scene.js"></script>'},{path:'scene.js',content:'import {Mesh} from "three";\nexport function draw() {}'},{path:'shader.glsl',content:'void main() {}'}];
const source:WorkflowSource={sourceRevision:'a'.repeat(64),sourceUnitId:'source',sourceHtml:contents[0].content,
  source:{entry:'index.html',files:contents},definition:{version:1,entry:'index.html',files:contents.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)})),width:80,height:60,contentKind:'3d',dependencies:[{name:'three',version:'0.180.0'}],assets:['media']}};
const identity:WorkflowIdentity={frameUnitId:'frame',title:'Scene',references:['frame','source','media'].map(unitId=>({unitId,label:unitId,resource:{owner:'library',entityId:unitId,kind:'scene'}})),links:[{id:'edge',from:'frame',to:'media',relation:'references'},{id:'hidden',from:'frame',to:'outside',relation:'references'}]};
test('projection is revision-bound with real resource IDs and read-only derived member edges',()=>{
  const w=projectWorkflow(source,identity);
  assert.equal(w.sourceRevision,source.sourceRevision);
  assert.equal(w.frameUnitId,'frame');
  assert.deepEqual(w.semanticLinks,[identity.links[0]]);
  assert.ok(w.graph.links.some(l=>l.a==='f:index.html'&&l.b==='f:scene.js'));
  assert.ok(w.graph.links.some(l=>l.a==='f:scene.js'&&l.b==='n:dep:three'));
  assert.equal(createGraphQuery(w.graph).exists('s:scene.js#0'),true);
  assert.equal(w.graph.files.length,3);
  assert.deepEqual(w,projectWorkflow(source,identity));
});
test('unavailable resources or source members fail closed',()=>{
  assert.throws(()=>projectWorkflow(source,{...identity,references:identity.references.slice(0,2)}),/unavailable source reference/);
  assert.throws(()=>projectWorkflow({...source,source:{entry:'index.html',files:contents.slice(0,1)}},identity),/unavailable source member/);
});

test('the same graph carries authorized work resources and distinct canonical port links',()=>{
  const ref={unitId:'step',label:'Image generation',resource:{owner:'library',entityId:'step',kind:'image'}};
  const detail={unitId:'step',revision:4,owner:'library',kind:'image',ports:{inputs:[{id:'reference',type:'image'}],outputs:[{id:'result',type:'image'}]}};
  const w=projectWorkflow(source,{...identity,workId:'work:1',references:[...identity.references,ref],resources:[detail],
    links:[...identity.links,{id:'flow-a',from:'media',to:'step',relation:'workflow-flow',sourceHandle:'image',targetHandle:'reference'},{id:'flow-b',from:'media',to:'step',relation:'workflow-flow',sourceHandle:'preview',targetHandle:'reference2'}]});
  assert.equal(w.workId,'work:1');
  assert.equal(w.resourceContext,'current-work');
  assert.equal(w.graph.links.filter(l=>l.k==='workflow-flow').length,2);
  const q=createGraphQuery(w.graph);
  assert.equal(q.find('Image generation','resource')[0]?.id,'n:ref:step');
  assert.deepEqual(q.show('n:ref:step').resource,detail);
  assert.equal(q.path('n:ref:media','n:ref:step').found,true);
  assert.ok(!w.semanticLinks.some(l=>l.id==='hidden'));
});

test('creative nodes are revision-bound with exact evidence and separate from canonical links',()=>{
 const code='import * as T from "three";\nconst scene=new T.Scene();\nconst geo=new T.BoxGeometry();\nconst mat=new T.MeshStandardMaterial();\nconst hero=new T.Mesh(geo,mat);\nconst camera=new T.PerspectiveCamera();\nconst renderer=new T.WebGLRenderer();\nscene.add(hero);\nrenderer.render(scene,camera);';
 const list=[{path:'index.html',content:'<script type="module" src="./scene.js"></script>'},{path:'scene.js',content:code}];
 const w=projectWorkflow({...source,source:{entry:'index.html',files:list},definition:{...source.definition,files:list.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)})),timeline:{durationSeconds:10,fps:24}}},identity);
 const c=(label:string)=>w.graph.nodes.find(n=>n.creative&&n.label===label)!;
 const l=c('hero').creative!.location!;
 assert.equal(code.slice(l.start,l.end),'hero=new T.Mesh(geo,mat)');
 assert.equal(l.line,5);
 assert.equal(c('hero').creative?.sourceRevision,source.sourceRevision);
 assert.equal(c('hero').resource,undefined);
 assert.equal(c('Timeline').creative?.field,'timeline');
 const e=w.graph.links.find(l=>l.a==='n:'+c('hero').id&&l.b==='n:'+c('mat').id&&l.k==='creative-dependency')!;
 assert.ok(e.evidence?.length);assert.equal(e.metaLinkId,undefined);
 assert.ok(w.graph.links.some(l=>l.a==='n:'+c('scene').id&&l.b==='n:'+c('hero').id&&l.k==='scene-member'));
 assert.ok(w.graph.links.some(l=>l.a==='n:'+c('renderer').id&&l.b==='n:'+c('camera').id&&l.k==='render-input'));
 assert.deepEqual(w.semanticLinks,[identity.links[0]]);
 assert.equal(createGraphQuery(w.graph).find('hero','creative')[0]?.id,'n:'+c('hero').id);
 assert.equal(createGraphQuery(w.graph).path('n:'+c('hero').id,'n:'+c('mat').id).found,true);
 const lens=creativeProjection(w.graph,false);assert.equal(lens.files.length,0);
 assert.ok(lens.nodes.some(n=>n.id===c('hero').id));assert.ok(lens.nodes.some(n=>n.id==='ref:frame'));
 assert.ok(lens.links.every(l=>lens.nodes.some(n=>'n:'+n.id===l.a)&&lens.nodes.some(n=>'n:'+n.id===l.b)));
 assert.equal(creativeProjection(w.graph,true),w.graph);assert.equal(w.graph.files.length,2);
});

test('explicit named imports connect creative components across committed source members',()=>{
 const list=[
  {path:'index.html',content:'<script type="module" src="./scene.js"></script>'},
  {path:'scene.js',content:'import {Scene,Mesh,WebGLRenderer,PerspectiveCamera} from "three"; import {geometry as shape,material} from "./parts.js"; const scene=new Scene(); const hero=new Mesh(shape,material); const camera=new PerspectiveCamera(); const renderer=new WebGLRenderer(); scene.add(hero); renderer.render(scene,camera); hero.material=material;'},
  {path:'parts.js',content:'import {BoxGeometry,MeshStandardMaterial} from "three"; export const geometry=new BoxGeometry(); export const material=new MeshStandardMaterial(); const privateShape=new BoxGeometry();'},
 ];
 const w=projectWorkflow({...source,source:{entry:'index.html',files:list},definition:{...source.definition,files:list.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)}))}},identity);
 const id=(label:string)=>'n:'+w.graph.nodes.find(n=>n.creative&&n.label===label)!.id;
 assert.ok(w.graph.links.some(l=>l.a===id('hero')&&l.b===id('geometry')&&l.k==='creative-dependency'&&l.evidence?.[0].file==='scene.js'));
 assert.ok(w.graph.links.some(l=>l.a===id('hero')&&l.b===id('material')&&l.k==='creative-property'));
 const q=createGraphQuery(w.graph),impact=q.trace(id('material'),'impact');
 assert.deepEqual(impact.items.map(x=>x.id),[id('hero'),id('scene'),id('renderer')]);
 assert.ok(!impact.items.some(x=>x.id===id('camera')||x.id===id('privateShape')));
 assert.ok(q.trace(id('renderer'),'lineage').items.some(x=>x.id===id('material')));
 assert.equal(q.trace(id('material'),'impact',1).limited,true);
 assert.equal(q.trace(id('material'),'impact',4,1).limited,true);
});
test('impact respects canonical direction and does not confuse membership with causality',()=>{
 const w=projectWorkflow(source,{...identity,links:[{id:'depends',from:'frame',to:'media',relation:'depends_on'},{id:'references',from:'source',to:'media',relation:'references'}]});
 const t=createGraphQuery(w.graph).trace('n:ref:media','impact');
 assert.ok(t.items.some(i=>i.id==='n:ref:frame'&&i.metaLinkId==='depends'));
 assert.ok(!t.items.some(i=>i.metaLinkId==='references'));
});

test('creative bridge bindings resolve only declared and admitted assets and parameters',()=>{
 const code='import {MeshStandardMaterial} from "three"; const material=new MeshStandardMaterial({color:window.CODRAW_PARAMETERS.tint}); const image=new Image(); image.src=window.CODRAW_ASSETS["media"]; const other=new Image(); other.src=window.CODRAW_ASSETS["outside"];';
 const list=[{path:'index.html',content:'<script type="module" src="./scene.js"></script>'},{path:'scene.js',content:code}];
 const w=projectWorkflow({...source,source:{entry:'index.html',files:list},definition:{...source.definition,files:list.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)})),parameters:{tint:{type:'color',default:'#ffffff'}}}},identity);
 const id=(label:string)=>'n:'+w.graph.nodes.find(n=>n.creative&&n.label===label)!.id;
 assert.ok(w.graph.links.some(l=>l.a===id('image')&&l.b==='n:ref:media'&&l.k==='asset-binding'&&!l.metaLinkId));
 assert.ok(w.graph.links.some(l=>l.a===id('material')&&l.b===id('tint')&&l.k==='parameter-binding'));
 assert.ok(!w.graph.links.some(l=>l.a===id('other')&&l.k==='asset-binding'));
 assert.ok(createGraphQuery(w.graph).trace(id('tint'),'impact').items.some(x=>x.id===id('material')));
 assert.deepEqual(w.semanticLinks,[identity.links[0]]);
});

test('CSS animation dependencies use only document-linked stylesheets and unique names',()=>{
 const list=[
  {path:'index.html',content:'<link rel="stylesheet" href="./style.css"><svg><rect id="hero"/></svg>'},
  {path:'style.css',content:'@import "./motion.css"; #hero {animation-name: rise;}'},
  {path:'motion.css',content:'@keyframes rise {from{opacity:0}to{opacity:1}}'},
  {path:'unlinked.css',content:'@keyframes rise {to{opacity:0}} #hero {animation-name: rise;}'}
 ];
 const make=(files:typeof list)=>projectWorkflow({...source,source:{entry:'index.html',files},definition:{...source.definition,files:files.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)}))}},identity);
 const w=make(list),hero=w.graph.nodes.find(n=>n.label==='hero')!,motion=w.graph.nodes.find(n=>n.creative?.location?.file==='motion.css'&&n.creative.api==='css.keyframes')!;
 const e=w.graph.links.filter(l=>l.k==='css-animation');
 assert.equal(e.length,1);assert.equal(e[0].a,'n:'+hero.id);assert.equal(e[0].b,'n:'+motion.id);assert.equal(e[0].evidence?.[0].file,'style.css');
 assert.ok(createGraphQuery(w.graph).trace('n:'+motion.id,'impact').items.some(x=>x.id==='n:'+hero.id));
 const ambiguous=make(list.map(f=>f.path==='style.css'?{...f,content:f.content+' @keyframes rise {to{opacity:0}}'}:f));
 assert.equal(ambiguous.graph.links.filter(l=>l.k==='css-animation').length,0);
 assert.deepEqual(w.semanticLinks,[identity.links[0]]);
});

test('named JSX component imports use committed member bindings rather than tag spelling',()=>{
 const list=[
  {path:'index.html',content:'<script type="module" src="./scene.jsx"></script>'},
  {path:'scene.jsx',content:'import {Hero as Character} from "./hero.jsx"; const view=<svg><Character/><Unknown/></svg>;'},
  {path:'hero.jsx',content:'export function Hero(){return <g><rect id="body"/></g>;} function Private(){return <circle/>;}'}
 ];
 const w=projectWorkflow({...source,source:{entry:'index.html',files:list},definition:{...source.definition,files:list.map(f=>({path:f.path,digest:'b'.repeat(64),bytes:Buffer.byteLength(f.content)}))}},identity);
 const hero=w.graph.nodes.find(n=>n.label==='Hero'&&n.creative?.api==='jsx.component')!;
 const use=w.graph.nodes.find(n=>n.label==='Character'&&n.creative?.api==='jsx.Character')!;
 const edge=w.graph.links.find(l=>l.k==='jsx-component'&&l.a==='n:'+use.id&&l.b==='n:'+hero.id)!;
 assert.equal(edge.evidence?.[0].file,'scene.jsx');
 assert.equal(hero.creative?.location?.file,'hero.jsx');
 assert.ok(createGraphQuery(w.graph).trace('n:'+hero.id,'impact').items.some(x=>x.id==='n:'+use.id));
 assert.equal(w.graph.links.filter(l=>l.k==='jsx-component').length,1);
 assert.deepEqual(w.semanticLinks,[identity.links[0]]);
});

/** Static creative evidence only: no source execution or persistent identities. */
import {scriptBlocks} from './page-safety.js';
import type {CreativeKind,GraphSourceLocation} from './graph-query.js';

interface Token {text:string;start:number;end:number;kind:'word'|'string'|'punct'|'literal';depth:number}
export interface Component {key:string;name:string;kind:CreativeKind;api:string;location:GraphSourceLocation}
interface Relation {from:string;to:string;kind:'creative-dependency'|'scene-member'|'render-input'|'canvas-context'|'draw-target'|'creative-property';location:GraphSourceLocation}
export interface CreativeExtraction {components:Component[];relations:Relation[];exports:Component[];partial:boolean}
type ImportedComponent=(spec:string,name:string)=>Component|undefined;
const LIMIT=128;
const constructors:Readonly<Record<string,CreativeKind>>={
 Scene:'scene',Group:'group',Object3D:'group',Mesh:'object',SkinnedMesh:'object',InstancedMesh:'object',Points:'object',Line:'object',Sprite:'object',
 BoxGeometry:'geometry',SphereGeometry:'geometry',PlaneGeometry:'geometry',CylinderGeometry:'geometry',ConeGeometry:'geometry',TorusGeometry:'geometry',BufferGeometry:'geometry',CircleGeometry:'geometry',ExtrudeGeometry:'geometry',
 MeshBasicMaterial:'material',MeshStandardMaterial:'material',MeshPhysicalMaterial:'material',MeshPhongMaterial:'material',MeshLambertMaterial:'material',ShaderMaterial:'effect',RawShaderMaterial:'effect',PointsMaterial:'material',LineBasicMaterial:'material',SpriteMaterial:'material',
 PerspectiveCamera:'camera',OrthographicCamera:'camera',AmbientLight:'light',DirectionalLight:'light',PointLight:'light',SpotLight:'light',HemisphereLight:'light',
 WebGLRenderer:'renderer',WebGPURenderer:'renderer',Texture:'texture',CanvasTexture:'texture',VideoTexture:'texture',AnimationMixer:'motion',AnimationClip:'motion',NumberKeyframeTrack:'motion',VectorKeyframeTrack:'motion',QuaternionKeyframeTrack:'motion',ColorKeyframeTrack:'motion',Fog:'effect',FogExp2:'effect',
};
const drawMethods=new Set(['fillRect','strokeRect','clearRect','drawImage','fillText','strokeText','fill','stroke','putImageData']);
/** Conservative lexical subset. Unsupported slash/template/JSX syntax stops
 * the affected script, rather than interpreting strings or regex as code. */
function lex(src:string):{tokens:Token[];partial:boolean}{
 const tokens:Token[]=[],stack:string[]=[];
 const word=/[A-Za-z_$][\w$]*/y,number=/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
 let i=0,partial=false;
 const push=(text:string,start:number,end:number,kind:Token['kind'])=>tokens.push({text,start,end,kind,depth:stack.length});
 while(i<src.length){
  if(tokens.length>=32000){partial=true;break;}
  const c=src[i],start=i;
  if(/\s/.test(c)){i++;continue;}
  if(src.startsWith('//',i)){const end=src.indexOf('\n',i+2);i=end<0?src.length:end+1;continue;}
  if(src.startsWith('/*',i)){const end=src.indexOf('*/',i+2);if(end<0){partial=true;break;}i=end+2;continue;}
  if(c==='/'||c==='<'||c.charCodeAt(0)===96){partial=true;break;}
  if(c==='"'||c==="'"){
   let plain=true,closed=false;i++;
   while(i<src.length){const ch=src[i++];if(ch===c){closed=true;break;}if(ch==='\\'){plain=false;i++;}else if(ch==='\n'||ch==='\r')break;}
   if(!closed){partial=true;break;}push(plain?src.slice(start+1,i-1):'',start,i,'string');continue;
  }
  word.lastIndex=i;const w=word.exec(src);if(w){i=word.lastIndex;push(w[0],start,i,'word');continue;}
  number.lastIndex=i;const n=number.exec(src);if(n){i=number.lastIndex;push(n[0],start,i,'literal');continue;}
  if(c==='('||c==='['||c==='{'){push(c,start,++i,'punct');stack.push(c);continue;}
  if(c===')'||c===']'||c==='}'){
   if(stack.pop()!==({')':'(',']':'[','}':'{'} as Record<string,string>)[c]){partial=true;break;}
   push(c,start,++i,'punct');continue;
  }
  if(!/[.;,:=+\-*%!?&|^~>]/.test(c)){partial=true;break;}
  push(c,start,++i,'punct');
 }
 return {tokens,partial:partial||stack.length>0};
}
function scan(src:string,base:number,file:string,loc:(a:number,b:number)=>GraphSourceLocation,isThree:(spec:string)=>boolean,resolveImported:ImportedComponent):CreativeExtraction{
 const {tokens:t,partial}=lex(src);
 const components:Component[]=[],relations:Relation[]=[],exports:Component[]=[];
 const bindings=new Map<string,Component>(),namespaces=new Set<string>(),imported=new Map<string,string>();
 const tok=(i:number)=>t[i]?.kind==='string'?'':t[i]?.text??'';
 const str=(i:number)=>t[i]?.kind==='string'?t[i].text:undefined;
 const word=(i:number)=>t[i]?.kind==='word';
 const top=(i:number)=>t[i]?.depth===0;
 for(let i=0;i<t.length;i++){
  if(!top(i)||tok(i)!=='import'||tok(i+1)==='type')continue;
  if(tok(i+1)==='*'&&tok(i+2)==='as'&&word(i+3)&&tok(i+4)==='from'&&isThree(str(i+5)??'')){namespaces.add(tok(i+3));continue;}
  if(tok(i+1)!=='{')continue;
  let j=i+2;const names:[string,string][]=[];
  while(j<t.length&&t[j].depth===1&&word(j)){
   const original=tok(j++);if(original==='type')break;let local=original;
   if(tok(j)==='as'&&word(j+1)){local=tok(j+1);j+=2;}
   names.push([local,original]);if(tok(j)!==',')break;j++;
  }
  if(tok(j)==='}'&&tok(j+1)==='from'&&str(j+2)!==undefined){
   const spec=str(j+2)!;
   for(const [local,original] of names){
    if(isThree(spec))imported.set(local,original);
    else {const target=resolveImported(spec,original);if(target)bindings.set(local,target);}
   }
  }
 }
 const close=(open:number)=>{if(tok(open)!=='(')return -1;for(let j=open+1;j<t.length;j++)if(tok(j)===')'&&t[j].depth===t[open].depth)return j;return -1;};
 const args=(open:number,end:number)=>{const out:Token[][]=[[]];for(let j=open+1;j<end;j++)if(tok(j)===','&&t[j].depth===t[open].depth+1)out.push([]);else out[out.length-1].push(t[j]);return out;};
 const nameOf=(a:Token[])=>a.length===1&&a[0].kind==='word'?a[0].text:undefined;
 const position=(a:number,b:number)=>loc(base+t[a].start,base+t[b].end);
 const add=(name:string,kind:CreativeKind,api:string,a:number,b:number)=>{
  const location=position(a,b),item={key:file+':'+location.start,name,kind,api,location};components.push(item);return item;
 };
 const rel=(from:Component,to:Component,kind:Relation['kind'],a:number,b:number)=>{
  if(from!==to&&relations.length<LIMIT*4)relations.push({from:from.key,to:to.key,kind,location:position(a,b)});
 };
 const available=(item:Component,offset:number)=>item.location.file!==file||item.location.start<base+offset;
 const nextLine=(a:number,b:number)=>!!t[a]&&!!t[b]&&src.slice(t[a].end,t[b].start).includes('\n');
 const boundary=(end:number)=>end>=0&&(!t[end+1]||tok(end+1)===';'||tok(end+1)===','||
   (nextLine(end,end+1)&&word(end+1)&&tok(end+1)!=='in'&&tok(end+1)!=='instanceof'));
 for(let i=0;i<t.length&&components.length<LIMIT;i++){
  if(!top(i)||tok(i)!=='const'||tok(i-1)==='.')continue;
  let j=i+1;
  while(word(j)&&top(j)&&tok(j+1)==='='&&components.length<LIMIT){
   const name=tok(j),p=j+2;let open=-1,kind:CreativeKind|undefined,api='',receiver:Component|undefined;
   if(tok(p)==='new'&&word(p+1)){
    const qualified=tok(p+2)==='.';
    const ctor=qualified&&namespaces.has(tok(p+1))?tok(p+3):!qualified?imported.get(tok(p+1)):undefined;
    if(ctor&&Object.hasOwn(constructors,ctor)){open=qualified?p+4:p+2;kind=constructors[ctor];api='three.'+ctor;}
   }else if(tok(p)==='document'&&tok(p+1)==='.'&&['createElement','querySelector'].includes(tok(p+2))&&str(p+4)==='canvas'&&tok(p+5)===')'){
    open=p+3;kind='canvas';api='document.'+tok(p+2);
   }else if(word(p)&&tok(p+1)==='.'&&tok(p+2)==='getContext'&&str(p+4)==='2d'&&tok(p+5)===')'){
    receiver=bindings.get(tok(p));if(receiver?.kind==='canvas'){open=p+3;kind='context';api='canvas.getContext';}
   }
   const end=close(open);if(!kind||!boundary(end)||bindings.has(name))break;
   const item=add(name,kind,api,j,end);
   if(receiver)rel(item,receiver,'canvas-context',j,end);
   else if(api.startsWith('three.'))for(const arg of args(open,end)){const n=nameOf(arg),target=n&&bindings.get(n);if(target)rel(item,target,'creative-dependency',j,end);}
   bindings.set(name,item);
   if(tok(i-1)==='export')exports.push(item);
   if(tok(end+1)!==',')break;j=end+2;
  }
 }
 for(let i=0;i<t.length&&components.length<LIMIT;i++){
  if(!top(i)||!word(i)||tok(i+1)!=='.'||tok(i-1)==='.')continue;
  if(i>0&&![';','}'].includes(tok(i-1))&&!nextLine(i-1,i))continue;
  const owner=bindings.get(tok(i)),method=tok(i+2);
  if(!owner||!available(owner,t[i].start))continue;
  // Explicit object-property bindings, not arbitrary assignments or guessed data flow.
  if(tok(i+3)==='='&&word(i+4)&&boundary(i+4)){
   const target=bindings.get(tok(i+4));
   const valid=target&&((owner.kind==='object'&&method==='material'&&['material','effect'].includes(target.kind))||
    (owner.kind==='object'&&method==='geometry'&&target.kind==='geometry')||
    (['material','effect'].includes(owner.kind)&&['map','normalMap','roughnessMap','metalnessMap','alphaMap','emissiveMap'].includes(method)&&target.kind==='texture')||
    (owner.kind==='scene'&&['background','environment'].includes(method)&&target.kind==='texture')||
    (owner.kind==='scene'&&method==='fog'&&target.kind==='effect'));
   if(valid&&target&&available(target,t[i].start))rel(owner,target,'creative-property',i,i+4);
   continue;
  }
  const end=close(i+3);
  if(!boundary(end))continue;
  if((['scene','group','object'].includes(owner.kind)&&method==='add')||(owner.kind==='renderer'&&method==='render')){
   for(const arg of args(i+3,end)){const n=nameOf(arg),target=n&&bindings.get(n);
    if(target&&available(target,t[i].start)&&(method==='add'||['scene','camera'].includes(target.kind)))rel(owner,target,method==='add'?'scene-member':'render-input',i,end);
   }
  }else if(owner.kind==='context'&&drawMethods.has(method))rel(add(method,'draw','canvas.'+method,i,end),owner,'draw-target',i,end);
 }
 return {components,relations,exports,partial:partial||components.length>=LIMIT||relations.length>=LIMIT*4};
}
export function extractCreative(src:string,file:string,digest:string,isThree:(spec:string)=>boolean,resolveImported:ImportedComponent=()=>undefined):CreativeExtraction{
 const lines=[0];for(let i=0;i<src.length;i++)if(src.charCodeAt(i)===10)lines.push(i+1);
 const line=(offset:number)=>{let lo=0,hi=lines.length;while(lo+1<hi){const mid=(lo+hi)>>1;if(lines[mid]<=offset)lo=mid;else hi=mid;}return lo+1;};
 const loc=(start:number,end:number):GraphSourceLocation=>({file,memberDigest:digest,start,end,line:line(start),endLine:line(Math.max(start,end-1))});
 const out:CreativeExtraction={components:[],relations:[],exports:[],partial:false};
 const run=(body:string,base:number,exportable:boolean)=>{const r=scan(body,base,file,loc,isThree,resolveImported);out.components.push(...r.components);out.relations.push(...r.relations);if(exportable)out.exports.push(...r.exports);out.partial||=r.partial;};
 if(/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file))run(src,0,true);
 else if(/\.html?$/i.test(file))for(const block of scriptBlocks(src)){
  const type=/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(block.attrs);
  const mime=(type?.[1]??type?.[2]??type?.[3]??'').toLowerCase();
  if(/(?:^|\s)src\s*=/i.test(block.attrs)||!['','module','text/javascript','application/javascript','text/typescript','text/jsx','text/babel'].includes(mime))continue;
  if(out.components.length>=LIMIT){out.partial=true;break;}run(block.body,block.open,false);
 }
 if(out.components.length>LIMIT||out.relations.length>LIMIT*4)out.partial=true;
 out.components=out.components.slice(0,LIMIT);
 const keys=new Set(out.components.map(c=>c.key));out.exports=out.exports.filter(c=>keys.has(c.key));
 // The work projection validates both local and imported endpoints against its admitted members.
 out.relations=out.relations.slice(0,LIMIT*4);
 return out;
}

/** Direct browser surface, not a separate owner, iframe or execution host. */
import {mountBoard,projectBoardGraph,type BoardGraph,type BoardHandle,type BoardEdge} from '../../board/board.js';
import {mediaPresentation} from './cards.js';
import {mountTheme} from './ui/theme.js';
import {mountGlossary} from './ui/glossary.js';
import {mountTour} from './ui/tour.js';
import {mountAsk,type WorkflowAnswer,type Scope} from './ui/ask.js';
import {mountRecent,observedChanges,recentProjection,type ObservedChanges} from './ui/recent.js';
import {mountHealth} from './ui/health.js';
import {mountScreens,sceneLenses} from './ui/screens.js';
import {mountExport,type ExportSnapshot} from './ui/export.js';
import {mountOpenWork} from './ui/open-work.js';
import {mountSourceEditor,type EditorView,type Parameter,type Value,type PlannedOperation} from './ui/blueprint.js';
import {createGraphQuery,type GraphProjection,type GraphResource} from '../core/graph-query.js';
import {arrangeWorkflow,type ElkEngine} from './layout.js';
import {renderDetails,h} from './details.js';
type SourceView={graph:GraphProjection;frameUnitId:string;sourceRevision:string;workId?:string;entry?:string;assets?:readonly string[];operations?:readonly PlannedOperation[];parameters?:Readonly<Record<string,Parameter>>;values?:Readonly<Record<string,Value>>;diagnostics?:readonly {file:string;line:number;message:string}[];truncated?:boolean};
interface InspectResult {result?:{workflow?:SourceView;revision?:number;source?:unknown}}
const $=<T extends HTMLElement=HTMLElement>(id:string)=>{const e=document.getElementById(id);if(!e)throw Error('Missing surface element: '+id);return e as T;};
const exportedData=document.getElementById('workflow-export-data');
const exported=!!exportedData;
if(exported)document.body.classList.add('exported');
const params=new URLSearchParams(location.search);
const botId=params.get('botId'),conversationId=params.get('conversationId'),frameUnitId=params.get('frameUnitId');
const previewMode=!exported&&!(botId&&conversationId&&frameUnitId);
const root=$('workflow-app'),panel=$('panel'),ask=$<HTMLInputElement>('ask-input'),askForm=$<HTMLFormElement>('ask-form');
let graph:GraphProjection={project:{name:'Workflow'},nodes:[],files:[],links:[]},board:BoardGraph={nodes:[],edges:[],title:'Workflow'};
let handle:BoardHandle|undefined,current='root',selected:string|null=null,sourceView:SourceView|undefined,selectionContext:string|null=null;
let refreshGeneration=0,committedRevision:number|undefined,structured=false;
let answerView=false,lastChanges:ObservedChanges|undefined,undoRevision:number|undefined;
function canUndo(changes:ObservedChanges){const current=scope();return !!current&&changes.from!==changes.to&&current.sourceRevision===changes.to&&current.revision===undoRevision;}
async function restoreSource(changes:ObservedChanges){const current=scope();if(!current||!canUndo(changes))throw Error('Refresh before restoring the source.');const res=await fetch('/amb/api/framer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({botId:current.botId,conversationId:current.conversationId,request:{operation:'edit',frameUnitId:current.frameUnitId,expectedRevision:current.revision,restoreRevision:changes.from}})});const body=await res.json();if(!res.ok||body.result?.sourceRevision!==changes.from)throw Error(body.error??'Restore was not verified');if(!await refresh())throw Error('Source restored but refresh failed');recent.open();}
const scope=():Scope|undefined=>!exported&&botId&&conversationId&&frameUnitId&&sourceView?.workId&&committedRevision!==undefined?{botId,conversationId,frameUnitId,workId:sourceView.workId,sourceRevision:sourceView.sourceRevision,revision:committedRevision}:undefined;
const editorView=():EditorView|undefined=>{const s=scope();return s&&structured&&sourceView?{scope:s,graph,parameters:sourceView.parameters??{},values:sourceView.values??{},assets:sourceView.assets??[],operations:sourceView.operations??[]}:undefined;};
const editor=exported||previewMode?undefined:mountSourceEditor($('modal'),{view:editorView,refresh});
const askHost=(id:string)=>{selectionContext=id; $('ask-chips').textContent=id==='root'?'Current view':id;ask.focus();};
const glossary=mountGlossary(root,panel,$('context'));
const details=(id:string|null,edge?:BoardEdge)=>{renderDetails(panel,board,graph,id??(current==='root'?null:current),{
  reveal:id=>handle?.reveal(id),open:id=>handle?.go(id),...(!exported&&!previewMode?{ask:askHost,change:(id:string)=>{askHost(id);agent.change();}}:{}),
  ...(editorView()&&editor?{editSource:()=>editor.open(),editOperation:(id?:string)=>editor.openOperation(id),frameId:'n:ref:'+frameUnitId}:{}),
  preview:(resource:GraphResource)=>resource.preview?'/amb/api/library/'+encodeURIComponent(resource.preview.assetId)+'/file':undefined,
},edge);queueMicrotask(()=>glossary.refresh());};
function setPanel(open:boolean){document.body.classList.toggle('no-panel',!open);$('btn-panel').setAttribute('aria-expanded',String(open));}
$('btn-panel').onclick=()=>setPanel(document.body.classList.contains('no-panel'));
if(matchMedia('(max-width: 700px)').matches)setPanel(false);
const grip=$('panel-resize');
grip.onpointerdown=e=>{if(e.button!==0)return;grip.setPointerCapture(e.pointerId);document.body.classList.add('resizing');};
grip.onpointermove=e=>{if(!grip.hasPointerCapture(e.pointerId))return;document.documentElement.style.setProperty('--panel-w',Math.max(280,Math.min(600,innerWidth-e.clientX-16))+'px');};
grip.onlostpointercapture=()=>document.body.classList.remove('resizing');
const palette=$('palette'),search=$<HTMLInputElement>('search'),results=$('results');
let matches:ReturnType<ReturnType<typeof createGraphQuery>['find']>=[],active=0;
const searchRun=()=>{matches=createGraphQuery(graph).find(search.value);active=0;drawSearch();};
function drawSearch(){results.innerHTML=matches.map((r,i)=>r?'<div class="r'+(i===active?' active':'')+'" data-i="'+i+'"><div class="rn">'+h(r.name)+'</div><div class="rd">'+h(r.description||r.path||r.type)+'</div></div>':'').join('');results.querySelector('.active')?.scrollIntoView({block:'nearest'});}
function pick(i:number){const r=matches[i];if(!r)return;palette.classList.remove('open');handle?.reveal(r.id);setPanel(true);}
const openSearch=()=>{palette.classList.add('open');search.value='';searchRun();search.focus();};
$('search-btn').onclick=openSearch;search.oninput=searchRun;
results.onclick=e=>{const el=(e.target as Element).closest<HTMLElement>('[data-i]');if(el)pick(Number(el.dataset.i));};
search.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();active=Math.max(0,Math.min(matches.length-1,active+(e.key==='ArrowDown'?1:-1)));drawSearch();}else if(e.key==='Enter'){e.preventDefault();pick(active);}else if(e.key==='Escape')palette.classList.remove('open');};
palette.onclick=e=>{if(e.target===palette)palette.classList.remove('open');};
document.addEventListener('keydown',e=>{if((e.key==='k'&&(e.ctrlKey||e.metaKey))||e.key==='/'&&!(e.target instanceof HTMLInputElement)){e.preventDefault();openSearch();}else if(e.key.toLowerCase()==='p'&&!(e.target instanceof HTMLInputElement))setPanel(document.body.classList.contains('no-panel'));});
const legend=$('legend'),flowmenu=$('flowmenu'),flowbar=$('flowbar');
$('filters-btn').onclick=()=>legend.classList.toggle('open');
$('flows-btn').onclick=()=>flowmenu.classList.toggle('open');
document.addEventListener('pointerdown',e=>{if(e.target instanceof Element&&!e.target.closest('#legend,#filters-btn'))legend.classList.remove('open');if(e.target instanceof Element&&!e.target.closest('#flowmenu,#flows-btn'))flowmenu.classList.remove('open');});
const connectionVisibility=new Map<string,boolean>();let technical=false;
function buildMenus(){
  legend.innerHTML='<label class="mi"><input id="technical" type="checkbox" '+(technical?'checked':'')+'> Show technical detail</label>'+[...new Set(graph.links.map(l=>l.k))].map(k=>'<label class="mi"><input type="checkbox" data-kind="'+h(k)+'" '+(connectionVisibility.get(k)===false?'':'checked')+'> '+h(k)+'</label>').join('');
  $<HTMLInputElement>('technical').onchange=e=>{technical=(e.target as HTMLInputElement).checked;glossary.setTechnical(technical);handle?.setTechnical(technical);};
  legend.querySelectorAll<HTMLInputElement>('[data-kind]').forEach(el=>el.onchange=()=>{connectionVisibility.set(el.dataset.kind!,el.checked);handle?.setConnectionVisible(el.dataset.kind!,el.checked);});
  flowmenu.innerHTML=(graph.flows??[]).map((f,i)=>'<div class="r" role="button" tabindex="0" data-flow="'+i+'"><b>'+h(f.title)+'</b><span>'+f.steps.length+' steps</span></div>').join('')||'<div class="r">No declared flows yet</div>';
  flowmenu.querySelectorAll<HTMLElement>('[data-flow]').forEach(el=>{const run=()=>{flowmenu.classList.remove('open');startFlow(Number(el.dataset.flow));};el.onclick=run;el.onkeydown=e=>{if(e.key==='Enter')run();};});
}
function startFlow(i:number){const flow=graph.flows?.[i];if(flow)playFlow(flow);}
function playFlow(flow:{title:string;steps:readonly {ref:string;note:string}[]}){
  if(!flow.steps.length)return;let step=0;
  const draw=()=>{const s=flow.steps[step];flowbar.hidden=false;flowbar.innerHTML='<button class="btn" data-prev>‹</button> '+h(flow.title)+' · '+(step+1)+' / '+flow.steps.length+' · '+h(s.note)+' <button class="btn" data-next>›</button><button class="btn" data-stop>×</button>';handle?.reveal(s.ref);flowbar.querySelector<HTMLElement>('[data-prev]')!.onclick=()=>{step=Math.max(0,step-1);draw();};flowbar.querySelector<HTMLElement>('[data-next]')!.onclick=()=>{step=Math.min(flow.steps.length-1,step+1);draw();};flowbar.querySelector<HTMLElement>('[data-stop]')!.onclick=()=>flowbar.hidden=true;};draw();
}
const ext=$('hdr-ext');
function tool(label:string,path:string,run:()=>void){const b=document.createElement('button');b.className='btn';b.title=label;b.setAttribute('aria-label',label);b.innerHTML='<svg class="i" viewBox="0 0 24 24"><path d="'+path+'"/></svg><span class="bl">'+h(label)+'</span>';b.onclick=run;ext.append(b);}
const health=mountHealth(ext,panel,{view:()=>sourceView,openPanel:()=>setPanel(true),reveal:revealWork,...(!exported&&!previewMode?{fix:(id:string,text:string)=>{askHost(id);agent.change();ask.value=text;}}:{})});
const recent=mountRecent(ext,panel,{openPanel:()=>setPanel(true),graph:()=>graph,reveal:revealWork,back:restoreBoard,canUndo,undo:restoreSource,show:ids=>showAnswerBoard({title:'Recent work',answer:'Observed changes',items:ids.map(id=>({id,note:lastChanges?.items.find(i=>i.id===id)?.note??''})),steps:[],followups:[]})});
const screens=mountScreens(root,ext,{lenses:()=>sourceView?.entry?sceneLenses(graph,sourceView.frameUnitId,sourceView.entry,sourceView.assets??[]):[],show:lens=>showAnswerBoard({title:lens.name,answer:lens.limited?'Bounded source and resource relationships':'Source and direct resource relationships',items:[...lens.items],steps:[],followups:[]})});
screens.sync();
const openWork=exported?undefined:mountOpenWork(ext,$('modal'),botId);
if(!exported&&!previewMode){tool('Refresh','M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7',()=>void refresh());tool('New operation','M12 5v14M5 12h14',()=>{if(editorView())editor?.openOperation();else alert('Open a structured source revision first.');});}
const disposeTheme=mountTheme(ext,root);
const tour=mountTour(root,ext,()=>graph,{overview:()=>handle?.go('root'),reveal:id=>handle?.reveal(id),flow:startFlow,fit:()=>handle?.fit(true),toast:text=>{const t=$('toast');t.textContent=text;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),2500);}});
let exportView:ExportSnapshot|undefined;
const exporter=exported?undefined:mountExport(ext,$('modal'),()=>exportView);
exporter?.sync();
function restoreBoard(){if(answerView){answerView=false;handle?.setGraph(board);}handle?.go('root');}
function revealWork(id:string){if(answerView)restoreBoard();handle?.reveal(id);}
function showAnswerBoard(answer:WorkflowAnswer){
  const ids=new Set(answer.items.map(i=>i.id));
  const nodes=board.nodes.filter(n=>ids.has(n.id)).map(n=>({...n,parentId:'root',note:{n:answer.items.findIndex(i=>i.id===n.id)+1,text:answer.items.find(i=>i.id===n.id)?.note??''}}));
  if(!nodes.length)return;
  answerView=true;handle?.setGraph({...board,title:answer.title,nodes,edges:board.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))});handle?.go('root');
}
const agent=mountAsk(askForm,ask,$('ask-sheet'),$<HTMLButtonElement>('ask-send'),$('ask-engine'),{
  scope,graph:()=>graph,selected:()=>selectionContext??selected,refresh,reveal:revealWork,answerBoard:showAnswerBoard,back:restoreBoard,
  walkthrough:a=>{restoreBoard();playFlow({title:a.title,steps:a.steps.map(s=>({ref:s.id,note:s.note}))});},
});
agent.sync();
const engineConstructor=(globalThis as unknown as {ELK?:new()=>ElkEngine}).ELK;
if(engineConstructor){
  const elk=new engineConstructor();
  handle=mountBoard(root,board,{presentation:mediaPresentation(()=>graph),arrange:(ns,es,m)=>arrangeWorkflow(elk,ns,es,m),toolbar:false,readOnlyGeometry:true,onSelect:n=>{selected=n?.id??null;details(selected);if(n)setPanel(true);},onEdgeSelect:e=>{details(null,e);setPanel(true);},onNavigate:id=>{current=id;selected=null;details(null);},...(!exported&&!previewMode?{onAsk:askHost}:{}),onSearch:openSearch});
}
async function refresh():Promise<boolean>{
  const empty=$('empty'),generation=++refreshGeneration;
  if(!engineConstructor){empty.hidden=false;empty.textContent='Layout engine unavailable';return false;}
  if(exported)return false;
  if(!botId||!conversationId||!frameUnitId){empty.hidden=false;empty.textContent='Open Workflow from a committed scene (botId, conversationId, frameUnitId).';return false;}
  try{
    const response=await fetch('/amb/api/framer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({botId,conversationId,request:{operation:'inspect',frameUnitId}})});
    const result=await response.json() as InspectResult;
    if(generation!==refreshGeneration)return false;
    if(!response.ok||!result.result?.workflow||typeof result.result.revision!=='number')throw Error('Committed workflow unavailable');
    const next=result.result.workflow,previous=sourceView;
    if(previous){const diff=observedChanges(previous,next);if(previous.workId!==next.workId||previous.frameUnitId!==next.frameUnitId){lastChanges=undefined;undoRevision=undefined;}else if(diff){lastChanges=diff;undoRevision=diff.from!==diff.to?result.result.revision:undefined;}}
    sourceView=next;structured=!!result.result.source;committedRevision=result.result.revision;graph=lastChanges?recentProjection(next.graph,lastChanges):next.graph;board=projectBoardGraph(graph);answerView=false;
    recent.sync(lastChanges);health.sync();screens.sync();exportView={graph,diagnostics:next.diagnostics,truncated:next.truncated};exporter?.sync();
    if(selectionContext&&selectionContext!=='root'&&!createGraphQuery(graph).exists(selectionContext)){selectionContext=null;$('ask-chips').textContent='';}
    $('proj-name').textContent=graph.project.name;handle?.setGraph(board);buildMenus();details(selected);agent.sync();return true;
  }catch(e){if(generation!==refreshGeneration)return false;sourceView=undefined;structured=false;committedRevision=undefined;lastChanges=undefined;undoRevision=undefined;graph={project:{name:'Workflow'},nodes:[],files:[],links:[]};board=projectBoardGraph(graph);answerView=false;selected=null;selectionContext=null;$('ask-chips').textContent='';handle?.setGraph(board);recent.sync(undefined);health.sync();screens.sync();exportView=undefined;exporter?.sync();buildMenus();details(null);agent.sync();empty.hidden=false;empty.textContent=e instanceof Error?e.message:String(e);return false;}
}
details(null);buildMenus();
if(exported){
  try{
    const data=JSON.parse(exportedData!.textContent??'') as ExportSnapshot;
    if(!data.graph||!Array.isArray(data.graph.nodes)||!Array.isArray(data.graph.files)||!Array.isArray(data.graph.links))throw Error('Invalid offline snapshot');
    sourceView={graph:data.graph,frameUnitId:'',sourceRevision:'',diagnostics:data.diagnostics,truncated:data.truncated};
    graph=data.graph;board=projectBoardGraph(graph);$('proj-name').textContent=graph.project.name;handle?.setGraph(board);buildMenus();details(null);health.sync();
  }catch(e){$('empty').hidden=false;$('empty').textContent=e instanceof Error?e.message:String(e);}
}else if(previewMode){
  $('proj-name').textContent='Workflow';
  $('ask-input').setAttribute('readonly','');$('ask-input').setAttribute('placeholder','Open a work to ask or change its source…');
  void (async()=>{
    try{
      if(!engineConstructor)throw Error('Layout engine unavailable');
      const response=await fetch('/amb/static/workflow/starter-preview.json');
      if(!response.ok)throw Error('Starter preview unavailable');
      const data=await response.json() as ExportSnapshot;
      graph=data.graph;sourceView={graph,frameUnitId:'',sourceRevision:'',diagnostics:data.diagnostics,truncated:data.truncated};board=projectBoardGraph(graph);
      $('proj-name').textContent=graph.project.name;handle?.setGraph(board);buildMenus();details(null);health.sync();
      exportView=data;exporter?.sync();
    }catch(e){$('empty').hidden=false;$('empty').textContent=e instanceof Error?e.message:String(e);}
  })();
}else void refresh();
window.addEventListener('pagehide',()=>{++refreshGeneration;handle?.dispose();glossary.dispose();disposeTheme();tour.dispose();agent.dispose();recent.dispose();health.dispose();screens.dispose();exporter?.dispose();editor?.dispose();openWork?.dispose();},{once:true});

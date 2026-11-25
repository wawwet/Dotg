/** Draft edits are ephemeral, and only Framer commits them. */
import type {GraphProjection} from '../../core/graph-query.js';
import type {Scope} from './ask.js';
import {h} from '../details.js';
export type Value=string|number|boolean;
export type Parameter=
  | {type:'number';default:number;min?:number;max?:number}
  | {type:'boolean';default:boolean}
  | {type:'string';default:string;maxLength?:number}
  | {type:'color';default:string}
  | {type:'enum';default:string;choices:readonly string[]};
export interface EditorView {scope:Scope;graph:GraphProjection;parameters:Readonly<Record<string,Parameter>>;values:Readonly<Record<string,Value>>;assets:readonly string[]}
export interface SourcePatch {parameterValues?:Record<string,Value>;assetReferences?:string[]}
export function sourcePatch(view:EditorView,values:Readonly<Record<string,Value>>,assets:readonly string[]):SourcePatch{
  const patch:Record<string,Value>=Object.create(null);
  for(const [id,value] of Object.entries(values)){
    if(!Object.hasOwn(view.parameters,id))throw Error('Unknown parameter: '+id);
    const p=view.parameters[id];
    const valid=p.type==='number'?typeof value==='number'&&Number.isFinite(value)&&(p.min===undefined||value>=p.min)&&(p.max===undefined||value<=p.max):
      p.type==='boolean'?typeof value==='boolean':
      p.type==='enum'?typeof value==='string'&&p.choices.includes(value):
      p.type==='color'?typeof value==='string'&&/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value):
      typeof value==='string'&&value.length<=(p.maxLength??4096);
    if(!valid)throw Error('Invalid parameter: '+id);
    if(value!==(view.values[id]??p.default))patch[id]=value;
  }
  const allowed=new Set([...view.assets,...view.graph.nodes.flatMap(n=>n.resource?.preview?[n.resource.unitId]:[])]);
  if(assets.length>64||new Set(assets).size!==assets.length||assets.some(id=>!allowed.has(id)))throw Error('Invalid source references');
  return {...(Object.keys(patch).length?{parameterValues:patch}:{}),...(JSON.stringify(assets)!==JSON.stringify(view.assets)?{assetReferences:[...assets]}:{})};
}
const sameScope=(a:Scope,b:Scope)=>a.botId===b.botId&&a.conversationId===b.conversationId&&a.workId===b.workId&&a.frameUnitId===b.frameUnitId&&a.sourceRevision===b.sourceRevision&&a.revision===b.revision;
export function mountSourceEditor(modal:HTMLElement,actions:{view():EditorView|undefined;refresh():Promise<boolean>}){
  const ctl=new AbortController();let busy=false;
  const close=()=>{if(!busy)modal.classList.remove('open');};
  const box=()=>modal.querySelector<HTMLElement>('.box')!;
  function open(){
    const initial=actions.view();if(!initial||busy)return;
    const values:Record<string,Value>=Object.create(null);
    const ids=Object.keys(initial.parameters);
    for(const id of ids)values[id]=initial.values[id]??initial.parameters[id].default;
    const selected=new Set(initial.assets);
    const resources=new Map(initial.graph.nodes.flatMap(n=>n.resource?.preview?[[n.resource.unitId,n.label] as const]:[]));
    for(const id of initial.assets)if(!resources.has(id))resources.set(id,initial.graph.nodes.find(n=>n.resource?.unitId===id)?.label??id);
    const fields=ids.map((id,i)=>{
      const p=initial.parameters[id],v=values[id],attr=' data-param="'+i+'"';
      const control=p.type==='boolean'?'<input type="checkbox"'+attr+(v?' checked':'')+'>':
        p.type==='enum'?'<select'+attr+'>'+p.choices.map(c=>'<option'+(c===v?' selected':'')+'>'+h(c)+'</option>').join('')+'</select>':
        '<input'+attr+' type="'+(p.type==='number'?'number':'text')+'" value="'+h(v)+'"'+(p.type==='number'?' step="any"'+(p.min!==undefined?' min="'+h(p.min)+'"':'')+(p.max!==undefined?' max="'+h(p.max)+'"':''):' maxlength="'+(p.type==='color'?9:p.maxLength??4096)+'"')+'>';
      return '<label class="wf-edit-field"><span>'+h(id)+'</span>'+control+'</label>';
    }).join('');
    const assets=[...resources];
    const node=box();
    node.innerHTML='<h2>Edit source</h2><div class="mb"><p>Change declared parameters and existing Library references. Source files remain unchanged.</p><h3>Parameters</h3>'+(fields||'<p>No declared parameters.</p>')+'<h3>Library references</h3><p>Only media already available in this work. Removing a reference does not delete the asset.</p><div class="wf-edit-assets">'+assets.map(([id,label],i)=>'<label class="wf-edit-field"><span>'+h(label)+'</span><input type="checkbox" data-asset="'+i+'"'+(selected.has(id)?' checked':'')+'></label>').join('')+'</div><p class="xp-err" hidden></p></div><div class="ma"><button class="btn soft" data-close>Cancel</button><button class="btn primary" data-review>Review changes</button></div>';
    modal.classList.add('open');
    node.querySelector<HTMLElement>('[data-close]')!.onclick=close;
    node.querySelector<HTMLElement>('[data-review]')!.onclick=()=>{
      try{
        node.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-param]').forEach(el=>{
          const id=ids[Number(el.dataset.param)],p=initial.parameters[id];
          values[id]=p.type==='boolean'?(el as HTMLInputElement).checked:p.type==='number'?(el as HTMLInputElement).valueAsNumber:el.value;
        });
        const refs=[...initial.assets.filter(id=>{const i=assets.findIndex(a=>a[0]===id);return node.querySelector<HTMLInputElement>('[data-asset="'+i+'"]')?.checked;}),...assets.filter(([id],i)=>!selected.has(id)&&node.querySelector<HTMLInputElement>('[data-asset="'+i+'"]')?.checked).map(a=>a[0])];
        const patch=sourcePatch(initial,values,refs);if(!Object.keys(patch).length)throw Error('No changes to review');
        review(initial,patch);
      }catch(e){const error=node.querySelector<HTMLElement>('.xp-err')!;error.hidden=false;error.textContent=e instanceof Error?e.message:String(e);}
    };
  }
  function review(initial:EditorView,patch:SourcePatch){
    const node=box(),entries=Object.entries(patch.parameterValues??{}).map(([id,v])=>id+': '+String(initial.values[id]??initial.parameters[id].default)+' → '+String(v));
    if(patch.assetReferences){
      const names=new Map(initial.graph.nodes.flatMap(n=>n.resource?[[n.resource.unitId,n.label] as const]:[]));
      for(const id of patch.assetReferences.filter(id=>!initial.assets.includes(id)))entries.push('Add reference: '+(names.get(id)??id));
      for(const id of initial.assets.filter(id=>!patch.assetReferences!.includes(id)))entries.push('Remove reference: '+(names.get(id)??id));
    }
    node.innerHTML='<h2>Blueprint <span class="bp-pill">Proposed</span></h2><div class="mb"><p>Not committed. Review these proposed changes to the current source revision.</p><div class="wf-draft"><ul class="bp-list">'+entries.map(e=>'<li>'+h(e)+'</li>').join('')+'</ul></div><p class="xp-err" hidden></p></div><div class="ma"><button class="btn soft" data-close>Cancel</button><button class="btn primary" data-apply>Apply to source</button></div>';
    node.querySelector<HTMLElement>('[data-close]')!.onclick=close;
    node.querySelector<HTMLButtonElement>('[data-apply]')!.onclick=async()=>{
      if(busy)return;const current=actions.view(),error=node.querySelector<HTMLElement>('.xp-err')!;
      if(!current||!sameScope(current.scope,initial.scope)){error.hidden=false;error.textContent='Source changed. Close and reopen the editor.';return;}
      busy=true;const buttons=[...node.querySelectorAll<HTMLButtonElement>('button')];buttons.forEach(b=>b.disabled=true);
      try{
        const s=initial.scope,response=await fetch('/amb/api/framer',{method:'POST',headers:{'content-type':'application/json'},signal:ctl.signal,body:JSON.stringify({botId:s.botId,conversationId:s.conversationId,request:{operation:'edit',frameUnitId:s.frameUnitId,expectedRevision:s.revision,...patch}})});
        const body=await response.json();if(!response.ok||body.result?.frameUnitId!==s.frameUnitId||typeof body.result?.sourceRevision!=='string')throw Error(body.error??'Source commit not verified');
        const committed=body.result.sourceRevision;
        if(!await actions.refresh()||actions.view()?.scope.sourceRevision!==committed)throw Error('Commit returned, but current revision could not be verified. Refresh before retrying.');
        modal.classList.remove('open');
      }catch(e){error.hidden=false;error.textContent=e instanceof Error?e.message:String(e);}
      finally{busy=false;buttons.forEach(b=>b.disabled=false);}
    };
  }
  return {open,dispose(){ctl.abort();}};
}

/** The existing Media Journal owns execution state; Meta stores only identity/relations. */
import {createHash} from 'node:crypto';
import {MediaJournal,type MediaReceipt,type MediaWorkScope} from './journal.js';
import type {Session} from '../../session/session.js';
import type {Library} from '../../library/Library.js';
import {resourceNodeId,synapseActor} from '../../synapse/Integration.js';
import {assertToken} from '../../meta/Contract.js';

export interface MediaOperation {
  readonly kind:'image'|'video'; readonly model:string;
  readonly status:'submitting'|'pending'|'done'|'failed';
  readonly updatedAt:string;
  readonly progress?:number;
}
export function mediaEntity(botId:string,requestId:string):string{
  const id=botId+':'+requestId;
  assertToken(botId,'bot');assertToken(id,'media receipt ID');
  if(botId.includes(':')||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(requestId))throw Error('Invalid media receipt ID');
  return id;
}
function split(id:string){const i=id.indexOf(':');if(i<1)throw Error('Invalid media receipt identity');const botId=id.slice(0,i),requestId=id.slice(i+1);mediaEntity(botId,requestId);return {botId,requestId};}
export function mediaReceipt(workspace:(botId:string)=>string,entityId:string):MediaReceipt|undefined{
  try{const {botId,requestId}=split(entityId);const r=new MediaJournal(workspace(botId),requestId,false).read();return r?.work?r:undefined;}catch{return undefined;}
}
export function mediaOperation(workspace:(botId:string)=>string,entityId:string,botId:string,scope:MediaWorkScope):MediaOperation|undefined{
  try{
    if(split(entityId).botId!==botId)return;
    const r=mediaReceipt(workspace,entityId);
    if(!r||r.work?.workId!==scope.workId||r.work.conversationId!==scope.conversationId||(r.kind!=='image'&&r.kind!=='video'))return;
    return {kind:r.kind,model:r.model,status:r.status,updatedAt:r.updatedAt,...(typeof r.video?.progress==='number'&&Number.isFinite(r.video.progress)?{progress:r.video.progress}:{})};
  }catch{return undefined;}
}
export function workspaceReferences(body:unknown):string[]{
  const refs=new Set<string>();
  const walk=(v:unknown,depth=0)=>{if(depth>24||refs.size>=64)return;if(typeof v==='string'){const m=/^workspace(?:-base64)?:(.+)$/.exec(v);if(m)refs.add(m[1].trim());}else if(Array.isArray(v))v.forEach(x=>walk(x,depth+1));else if(v&&typeof v==='object')Object.values(v).forEach(x=>walk(x,depth+1));};
  walk(body);return [...refs];
}
export class MediaWork {
  constructor(private readonly session:Session,private readonly library:Library,private readonly workspace:(botId:string)=>string){
    const admitted=(id:string)=>{try{return !!session.store.getBot(split(id).botId)&&!!mediaReceipt(workspace,id);}catch{return false;}};
    const owns=(actor:string,id:string)=>{try{return actor==='bot:'+split(id).botId&&admitted(id);}catch{return false;}};
    session.synapse.registerProvider({owner:'media',exists:admitted,canRead:owns,canWrite:owns});
  }
  /** Invoked after the real receipt write, never in response to a graph action. */
  observe(botId:string,requestId:string,receipt:MediaReceipt,inputs:readonly string[]){
    const work=receipt.work;if(!work)return;
    const stored=mediaReceipt(this.workspace,mediaEntity(botId,requestId));
    if(!stored||stored.fingerprint!==receipt.fingerprint||stored.work?.workId!==work.workId||stored.work.conversationId!==work.conversationId||stored.status!==receipt.status)return;
    if(this.session.current(botId,work.conversationId).id!==work.workId)return;
    const entityId=mediaEntity(botId,requestId),unitId=resourceNodeId('media',entityId),actor=synapseActor(botId),graph=this.session.store.graph;
    // Session.attach and Library.index already own transactions. Never nest
    // Store.transaction; partial graph observation is idempotent on recovery.
    if(!graph.unit(unitId,actor))this.session.synapse.registerResource(unitId,actor.scopes[0],{owner:'media',entityId,kind:receipt.kind+'-operation'},actor);
      this.session.attach(botId,work.conversationId,{unitId,label:'Media operation'});
      const link=(target:string,relation:string)=>{
        const id='l:'+createHash('sha256').update(JSON.stringify([unitId,target,relation])).digest('hex').slice(0,40);
        if(!graph.link(id,actor))this.session.synapse.link(id,unitId,target,relation,actor);
      };
      for(const relative of inputs){
        // Look up the existing catalog ID without indexing a new input or
        // treating a path string as a grant to a different work's asset.
        // Shared Library files hash the path alone; workspace files (legacy)
        // hash the bot id with it.
        const id='a:'+createHash('sha256').update(relative).digest('hex').slice(0,40);
        const legacy='a:'+createHash('sha256').update(botId).update('\0').update(relative).digest('hex').slice(0,40);
        const item=this.library.get(id)??this.library.get(legacy);
        if(item&&this.session.hasResource(botId,work.conversationId,item.unitId))link(item.unitId,'uses');
      }
      if(receipt.status==='done'&&typeof receipt.result==='string'){
        const pattern=receipt.kind==='image'?/media\/[\w.-]+\.(?:png|jpg|jpeg|gif|webp)/g:/media\/[\w.-]+\.(?:mp4|webm|mov|m4v)/g;
        for(const relative of new Set(receipt.result.match(pattern)??[])){
          // Shared Library first (the canonical home for produced files);
          // a receipt from an older producer may still point at a workspace file.
          const item=this.library.index(relative) ?? this.library.index(relative, botId);if(!item)continue;
          this.session.attach(botId,work.conversationId,{unitId:item.unitId,label:item.name});link(item.unitId,'produces');
        }
      }
  }
}

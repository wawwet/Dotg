/** Immutable source declarations, not jobs, provider requests or executable code. */
export type MediaKind='image'|'video';
export type ReferenceKind=MediaKind|'audio';
export type OperationInput=
  | {readonly assetUnitId:string;readonly kind:ReferenceKind}
  | {readonly operationId:string};
export interface SourceOperation {
  readonly id:string;
  readonly kind:MediaKind;
  readonly model:string;
  readonly prompt:string;
  readonly inputs:readonly OperationInput[];
}
const fail=(why:string):never=>{throw Error('Codraw Source: invalid operation '+why);};
function record(v:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null))return fail('record');
  for(const k of Reflect.ownKeys(v))if(typeof k!=='string'||!keys.includes(k)||!Object.hasOwn(Object.getOwnPropertyDescriptor(v,k)!,'value'))fail('field');
  return v as Record<string,unknown>;
}
const token=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(v)&&!['constructor','prototype'].includes(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&v.trim().length>0&&!v.includes('\0');
export function validateOperations(input:unknown,assets?:readonly string[],assetKind?:(id:string)=>string|undefined):asserts input is readonly SourceOperation[]{
  if(!Array.isArray(input)||input.length>32)fail('list');
  const byId=new Map<string,SourceOperation>();
  for(const raw of input as unknown[]){
    const r=record(raw,['id','kind','model','prompt','inputs']);
    if(!token(r.id)||byId.has(r.id)||!(r.kind==='image'||r.kind==='video')||!text(r.model,200)||/[\r\n]/.test(r.model)||!text(r.prompt,8192)||!Array.isArray(r.inputs)||r.inputs.length>16)fail('declaration');
    const seen=new Set<string>();
    for(const item of r.inputs as unknown[]){
      const x=record(item,['assetUnitId','kind','operationId']);
      let key:string;
      if(Object.hasOwn(x,'assetUnitId')){
        if(Object.hasOwn(x,'operationId')||typeof x.assetUnitId!=='string'||!/^r:[a-f0-9]{40}$/.test(x.assetUnitId)||!(x.kind==='image'||x.kind==='video'||x.kind==='audio')||
          (assets&&!assets.includes(x.assetUnitId))||(assetKind&&assetKind(x.assetUnitId)!==x.kind))fail('asset reference');
        key='asset:'+x.assetUnitId;
      }else{
        if(Object.hasOwn(x,'kind')||!token(x.operationId))fail('upstream reference');
        key='operation:'+x.operationId;
      }
      if(seen.has(key))fail('duplicate input');seen.add(key);
    }
    byId.set(r.id as string,raw as SourceOperation);
  }
  const visiting=new Set<string>(),done=new Set<string>();
  function visit(id:string){
    if(done.has(id))return;
    if(visiting.has(id))fail('cycle');
    const op=byId.get(id);if(!op)return fail('unknown upstream');
    visiting.add(id);
    for(const x of op.inputs)if('operationId' in x)visit(x.operationId);
    visiting.delete(id);done.add(id);
  }
  for(const id of byId.keys())visit(id);
}

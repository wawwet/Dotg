/** Navigate to an authorized frame through existing bot/session/Library reads. */
interface Bot {id:string;name?:string}
interface Work {id:string;conversationId:string;title?:string;current?:boolean}
interface Resource {unitId:string;owner:string;entityId:string;kind:string}
export function frameUrl(botId:string,conversationId:string,frameUnitId:string){
  return '/workflow/?'+new URLSearchParams({botId,conversationId,frameUnitId});
}
export function mountOpenWork(header:HTMLElement,modal:HTMLElement,botHint:string|null){
  const button=document.createElement('button');button.className='btn';button.id='open-work';button.title='Open work';button.setAttribute('aria-label','Open work');button.innerHTML='<svg class="i" viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 9h18"/></svg><span class="bl">Open work</span>';header.append(button);
  let controller:AbortController|undefined;
  async function json<T>(path:string,signal:AbortSignal):Promise<T>{
    const response=await fetch('/amb/api'+path,{signal,headers:{accept:'application/json'}});
    if(!response.ok)throw Error(response.status===503?'No connected backend. The starter preview is still available.':'Unable to load work ('+response.status+').');
    return response.json() as Promise<T>;
  }
  const close=()=>{controller?.abort();modal.classList.remove('open');};
  button.onclick=async()=>{
    controller?.abort();controller=new AbortController();const {signal}=controller;
    const box=modal.querySelector<HTMLElement>('.box')!;
    box.innerHTML='<h2>Open work</h2><div class="mb"><p>Choose a current session and committed scene.</p><div data-choices class="list"></div><p class="pd" data-status>Loading bots…</p></div><div class="ma"><button class="btn soft" data-close>Close</button></div>';
    modal.classList.add('open');box.querySelector<HTMLElement>('[data-close]')!.onclick=close;
    const host=box.querySelector<HTMLElement>('[data-choices]')!,status=box.querySelector<HTMLElement>('[data-status]')!;
    const rows=(items:readonly {label:string;sub?:string;run():void}[])=>{
      host.replaceChildren(...items.map(item=>{const b=document.createElement('button');b.className='btn soft';b.style.width='100%';b.style.textAlign='left';b.textContent=item.label+(item.sub?' · '+item.sub:'');b.onclick=item.run;return b;}));
    };
    const fail=(e:unknown)=>{if(!signal.aborted)status.textContent=e instanceof Error?e.message:String(e);};
    const sessions=async(bot:Bot)=>{
      rows([]);status.textContent='Loading current sessions…';
      try{
        const data=await json<{sessions:Work[];nextCursor?:string}>('/sessions?bot='+encodeURIComponent(bot.id)+'&limit=100',signal);
        if(signal.aborted)return;
        const active=(data.sessions??[]).filter(w=>w.current&&w.id&&w.conversationId);
        rows(active.map(w=>({label:w.title||'Untitled session',run:()=>void frames(bot,w)})));
        status.textContent=active.length?(data.nextCursor?'Showing current sessions from the first 100 records.':'Choose a session.'):'No current session found.';
      }catch(e){fail(e);}
    };
    const frames=async(bot:Bot,work:Work)=>{
      rows([]);status.textContent='Loading admitted scenes…';
      try{
        const query=new URLSearchParams({bot:bot.id,conversation:work.conversationId});
        const data=await json<{resources:Resource[]}>('/sessions/'+encodeURIComponent(work.id)+'/state?'+query,signal);
        if(signal.aborted)return;
        const admitted=(data.resources??[]).filter(r=>r.kind==='scene'&&r.unitId&&r.entityId);
        const choices=await Promise.all(admitted.map(async r=>{
          let label=r.entityId;
          try{const a=await json<{item?:{name?:string;unitId?:string}}>('/library/assets/'+encodeURIComponent(r.entityId)+'?bot='+encodeURIComponent(bot.id),signal);if(a.item?.unitId===r.unitId&&a.item.name)label=a.item.name;}catch{}
          return {label,run:()=>location.assign(frameUrl(bot.id,work.conversationId,r.unitId))};
        }));
        if(signal.aborted)return;
        rows(choices);status.textContent=choices.length?'Choose a committed scene.':'No scene is attached to this session.';
      }catch(e){fail(e);}
    };
    try{
      const data=await json<{bots:Bot[]}>('/bots',signal);
      if(signal.aborted)return;
      const bots=(data.bots??[]).filter(b=>b.id);
      const hinted=bots.find(b=>b.id===botHint);
      if(hinted||bots.length===1){await sessions(hinted??bots[0]);return;}
      rows(bots.map(b=>({label:b.name||b.id,run:()=>void sessions(b)})));
      status.textContent=bots.length?'Choose a bot.':'No bots available.';
    }catch(e){fail(e);}
  };
  return {dispose(){controller?.abort();button.remove();}};
}

import {describe,it,expect,vi} from 'vitest';
import worker from '../web/_worker.js';
describe('Workflow Pages route',()=>{
  it.each(['/workflow','/workflow/','/workflow/index.html'])('passes %s unchanged to static assets',async path=>{
    const request=new Request('https://dotg.pages.dev'+path+'?frameUnitId=frame');
    const assetFetch=vi.fn(async()=>new Response('Workflow',{status:200}));
    const response=await worker.fetch(request,{ASSETS:{fetch:assetFetch}});
    expect(response.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledWith(request);
  });
});

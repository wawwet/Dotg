import {describe,it,expect,vi} from 'vitest';
import worker from '../web/_worker.js';
describe('Workflow Pages route',()=>{
  it.each([
    '/workflow',
    '/workflow/',
    '/workflow/index.html',
    '/workflow/demo',
    '/workflow/demo/',
    '/workflow/demo/index.html'
  ])('passes %s unchanged to static assets',async path=>{
    const request=new Request('https://dotg.pages.dev'+path+'?frameUnitId=frame');
    const assetFetch=vi.fn(async()=>new Response('Workflow',{status:200}));
    const response=await worker.fetch(request,{ASSETS:{fetch:assetFetch}});
    expect(response.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledWith(request);
  });
});

describe('Workflow independent static resources',()=>{
  it.each([
    '/amb/static/workflow/surface/index.js',
    '/amb/static/workflow/surface/surface.css',
    '/amb/static/workflow/surface/dotg-workflow-visual-style.css',
    '/amb/static/workflow/demo/city.png',
    '/amb/static/workflow/demo/signal.webm',
    '/amb/static/workflow/demo/scene/index.html'
  ])('serves %s with no backend configured',async path=>{
    const request=new Request('https://dotg.pages.dev'+path);
    const fetch=vi.fn(async()=>new Response('static',{status:200}));
    expect((await worker.fetch(request,{ASSETS:{fetch}})).status).toBe(200);
    expect(fetch).toHaveBeenCalledWith(request);
  });
});

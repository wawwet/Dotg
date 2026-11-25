import { describe, expect, it } from "vitest";
import http from "node:http";
import { once } from "node:events";
import { validateCapturedPng, browserDocumentSource, browserDocumentMember, browserDependencyUrls, browserAssetIds, browserParameterValues, browserTimeline, validateCapturedWebm, browserVideoExportAvailable } from "../src/codraw/core/output.js";
import { sceneDocumentHeaders, FilePreviews } from "../web/src/file-previews.js";
import { sourceDigest } from "../src/codraw/core/source.js";
import { FRAMER_DOCUMENT_HEADERS, framerDocumentHtml, framerDocumentUrl } from "../web/src/routes/framer.js";

// A real 1x1 PNG; this test checks container structure, not pixel decoding.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9uoAAAAASUVORK5CYII=","base64");
describe("Codraw output validation",()=>{
  it("accepts the PNG container with the expected dimensions",()=>{
    expect(()=>validateCapturedPng(png,1,1)).not.toThrow();
  });
  it("rejects truncated, mismatched and trailing data",()=>{
    for(const bytes of [png.subarray(0,33),png.subarray(0,png.length-1),Buffer.concat([png,Buffer.from([0])])])
      expect(()=>validateCapturedPng(bytes,1,1)).toThrow(/PNG/);
    expect(()=>validateCapturedPng(png,2,1)).toThrow(/PNG/);
  });
});

describe("Codraw standalone browser document",()=>{
  const source='<!doctype html><canvas></canvas><script>window.renderFrame=()=>{};</script>';
  const preview={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",
    dependencies:[],assets:[],files:[{path:"index.html",content:source,bytes:Buffer.byteLength(source),digest:sourceDigest(source)}]};
  it("passes intact self-contained stills and reuses existing hooks",()=>{
    expect(browserDocumentSource(preview)).toBe(source);
    const document=framerDocumentHtml(source);
    expect(document.startsWith("<!doctype html><script>")).toBe(true);
    expect(document).toContain("window.renderFrame(0)");
    expect(document).toContain(source.slice("<!doctype html>".length));
    expect(framerDocumentHtml("<canvas/>")).toMatch(/^<!doctype html>/);
  });
  it("does not advertise unsupported source delivery or mismatched bytes",()=>{
    for(const change of [{frame:1},{timeline:{durationSeconds:0,fps:24}},
      {parameterState:{mode:"transient",values:{a:1}}},{dependencies:[{}]},{assets:["r:1"]},
      {files:[...preview.files,preview.files[0]]},{files:[{...preview.files[0],digest:"bad"}]},
      {entry:"other.html"},{rendered:true}])
      expect(browserDocumentSource({...preview,...change})).toBeUndefined();
  });
  it("uses an opaque HTTP sandbox and an encoded revision-specific route",()=>{
    const csp=FRAMER_DOCUMENT_HEADERS["content-security-policy"];
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(FRAMER_DOCUMENT_HEADERS["cache-control"]).toContain("no-store");
    const url=new URL(framerDocumentUrl("one","one:web:console","r:1","a".repeat(64)),"https://example.test");
    expect(url.pathname).toBe("/amb/api/framer/document");
    expect(url.searchParams.get("conversationId")).toBe("one:web:console");
  });
});

describe("Codraw multi-file browser source",()=>{
  const member=(path:string,content:string)=>({path,content,bytes:Buffer.byteLength(content),digest:sourceDigest(content)});
  const source={version:1,execution:"browser-only",rendered:false,frame:0,entry:"scene/index.html",dependencies:[],assets:[],
    files:[member("scene/index.html",'<script type="module" src="../lib/draw.js"></script>'),
      member("lib/draw.js","export const draw=()=>1;"),member("scene/style.css","canvas{display:block}"),
      member("scene/data.json",'{"x":1}')]};
  it("selects exact declared revision members and browser MIME types",()=>{
    expect(browserDocumentSource(source)).toBe(source.files[0].content);
    expect(browserDocumentMember(source,"lib/draw.js")).toMatchObject({mime:"text/javascript; charset=utf-8",entry:false});
    expect(browserDocumentMember(source,"scene/style.css")?.mime).toBe("text/css; charset=utf-8");
    expect(browserDocumentMember(source,"scene/data.json")?.mime).toBe("application/json; charset=utf-8");
    for(const name of ["../lib/draw.js","lib/Draw.js","scene/secret.json","/scene/index.html"])
      expect(browserDocumentMember(source,name)).toBeUndefined();
    expect(browserDocumentSource({...source,files:[...source.files,member("other.html","<script/>")]})).toBeUndefined();
    expect(browserDocumentSource({...source,files:[...source.files,member("LIB/draw.js","x")]})).toBeUndefined();
  });
  it("reuses the bounded preview grant with exact path scoped CSP",()=>{
    const previews=new FilePreviews();
    const grant=previews.sceneGrant(source,async()=>source)!;
    expect(grant).toMatch(/^\/amb\/file-preview\/[\w-]+\/scene\/index\.html$/);
    expect(previews.renew(grant)).toBe(false);
    const key=grant.split("/")[3];
    const headers=sceneDocumentHeaders("https://dotg.example",key,"text/html; charset=utf-8");
    const csp=headers["content-security-policy"];
    expect(csp).toContain("https://dotg.example/amb/file-preview/"+key+"/");
    expect(csp).not.toContain("allow-same-origin");
    expect(headers["access-control-allow-origin"]).toBe("*");
  });
});

describe("Codraw on-demand browser dependencies",()=>{
  const three={name:"three",version:"0.180.0",url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js"};
  const core={...three,url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.core.js"};
  const p5={name:"p5",version:"1.11.3",url:"https://unpkg.com/p5@1.11.3/lib/p5.min.js"};
  it("accepts explicit npm script members, including declared transitive modules",()=>{
    expect(browserDependencyUrls([])).toEqual([]);
    expect(browserDependencyUrls([three,core,p5])).toEqual([three.url,core.url,p5.url].sort());
    const content='<script type="module">import * as THREE from "'+three.url+'";</script>';
    expect(browserDocumentSource({version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",
      dependencies:[three,core],assets:[],files:[{path:"index.html",content,bytes:Buffer.byteLength(content),digest:sourceDigest(content)}]})).toBe(content);
  });
  it("rejects missing, floating, mismatched or unsafe declarations",()=>{
    for(const dep of [{...three,url:undefined},{...three,version:"latest"},
      {...three,url:three.url.replace("@0.180.0","@latest")},
      {...three,url:three.url.replace("three@","other@")},
      {...three,url:three.url+"?x=1"},{...three,url:three.url+"#x"},
      {...three,url:three.url.replace("build/","../")},
      {...three,url:three.url.replace("build/","%2e%2e/")},
      {...three,url:three.url.replace(".js",".json")},
      {...three,url:three.url.replace("cdn.jsdelivr.net","example.com")},
      {...three,url:three.url.replace("https:","http:")},
      {...three,url:"https://cdn.jsdelivr.net.evil/npm/three@0.180.0/build/three.module.js"}])
      expect(browserDependencyUrls([dep])).toBeUndefined();
    expect(browserDependencyUrls([three,three])).toBeUndefined();
    expect(browserDependencyUrls([three,{...three,version:"0.179.0",url:three.url.replace("0.180.0","0.179.0")}])).toBeUndefined();
  });
  it("extends only script-src, without a CDN wildcard, fetch or app access",()=>{
    const headers=sceneDocumentHeaders("https://dotg.example","test","text/html; charset=utf-8",[three,p5]);
    const csp=headers["content-security-policy"];
    const scripts=csp.split("; ").find(s=>s.startsWith("script-src "))!;
    expect(scripts).toContain(three.url);
    expect(scripts).toContain(p5.url);
    expect(scripts.split(" ")).not.toContain("https:");
    expect(scripts.split(" ")).not.toContain("https://cdn.jsdelivr.net");
    expect(csp.split("; ").find(s=>s.startsWith("connect-src "))).toBe("connect-src https://dotg.example/amb/file-preview/test/");
    expect(csp).not.toContain("allow-same-origin");
    expect(sceneDocumentHeaders("https://dotg.example","test","text/html")["content-security-policy"]).not.toContain("cdn.jsdelivr.net");
    expect(()=>sceneDocumentHeaders("https://dotg.example","test","text/html",[{...three,url:"https://example.com/evil.js"}])).toThrow();
  });
});

describe("Codraw session-linked browser media",()=>{
  const id="r:"+"a".repeat(40),other="r:"+"b".repeat(40);
  const content="<canvas></canvas>";
  const source={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",dependencies:[],assets:[id],
    files:[{path:"index.html",content,bytes:Buffer.byteLength(content),digest:sourceDigest(content)}]};
  it("admits stable resource IDs only and emits no workspace path",()=>{
    expect(browserAssetIds([id])).toEqual([id]);
    for(const invalid of [[id,id],["../secret"],["a:"+"a".repeat(40)]])
      expect(browserAssetIds(invalid)).toBeUndefined();
    expect(browserDocumentSource(source)).toBe(content);
    const previews=new FilePreviews();
    expect(previews.sceneGrant(source,async()=>source)).toBeUndefined();
    expect(previews.sceneGrant(source,async()=>source,()=>undefined)).toBeUndefined();
    const grant=previews.sceneGrant(source,async()=>source,unit=>unit===id?{absolute:"/private/media/a.png",size:50,mime:"image/png"}:undefined)!;
    const url=grant.slice(0,grant.lastIndexOf("/")+1)+"__codraw_assets/"+encodeURIComponent(id);
    const html=framerDocumentHtml(content,{[id]:url});
    expect(html).toContain("window.CODRAW_ASSETS=Object.freeze(");
    expect(html).toContain(url);
    expect(html).not.toContain("/private/media/");
    expect(html).not.toContain(other);
    const csp=sceneDocumentHeaders("https://dotg.example","test","text/html")["content-security-policy"];
    expect(csp).toContain("img-src data: blob: https://dotg.example/amb/file-preview/test/");
    expect(csp).toContain("media-src data: blob: https://dotg.example/amb/file-preview/test/");
  });
});

describe("Codraw browser parameter inputs",()=>{
  const source='<canvas></canvas><script>window.renderFrame=()=>window.CODRAW_PARAMETERS.light;</script>';
  const values={light:0.4,visible:false,label:"</script><script>throw Error('injected')</script>",color:"#fff"};
  const parameterState={mode:"transient",values,digest:sourceDigest(JSON.stringify(values))};
  const preview={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",
    dependencies:[],assets:[],files:[{path:"index.html",content:source,bytes:Buffer.byteLength(source),digest:sourceDigest(source)}]};
  it("accepts verified committed or transient values without modifying the source",()=>{
    expect(browserParameterValues(undefined)).toEqual({});
    expect(browserParameterValues(parameterState)).toEqual(values);
    expect(Object.isFrozen(browserParameterValues(parameterState))).toBe(true);
    expect(browserDocumentSource({...preview,parameterState})).toBe(source);
    expect(browserDocumentSource({...preview,parameterState:{...parameterState,mode:"committed"}})).toBe(source);
    const html=framerDocumentHtml(source,{},parameterState);
    expect(html.indexOf("window.CODRAW_PARAMETERS=Object.freeze(")).toBeLessThan(html.indexOf("<canvas>"));
    expect(html).toContain(source);
    expect(html).not.toContain(values.label);
    expect(html).toContain("\\u003c/script>");
    const boot=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
    const target={addEventListener(){}};
    new Function("window",boot)(target);
    expect((target as any).CODRAW_PARAMETERS).toEqual(values);
    expect(Object.isFrozen((target as any).CODRAW_PARAMETERS)).toBe(true);
  });
  it("rejects invalid transfer data rather than silently substituting defaults",()=>{
    for(const state of [{...parameterState,digest:"bad"},{...parameterState,mode:"unknown"},
      {...parameterState,values:{light:Infinity}},{...parameterState,values:{nested:{a:1}}},
      {...parameterState,values:JSON.parse('{"__proto__":true}')}]) {
      expect(browserParameterValues(state)).toBeUndefined();
      expect(browserDocumentSource({...preview,parameterState:state})).toBeUndefined();
      expect(()=>framerDocumentHtml(source,{},state)).toThrow(/parameter state/);
    }
  });
});

describe("Codraw browser timeline",()=>{
  const timeline={durationSeconds:2,fps:4};
  function harness(initial=2){
    const page=framerDocumentHtml("<canvas/>",{},undefined,timeline,initial);
    const boot=page.slice(page.indexOf("<script>")+8,page.indexOf("</script>"));
    const listeners=new Map<string,()=>unknown>();
    const raf=new Map<number,(now:number)=>Promise<void>>();
    const frames:number[]=[];
    let now=0,seq=0;
    const target={READY:Promise.resolve(),renderFrame:async(index:number)=>{frames.push(index);},
      addEventListener:(event:string,fn:()=>unknown)=>listeners.set(event,fn),
      requestAnimationFrame:(fn:(now:number)=>Promise<void>)=>{raf.set(++seq,fn);return seq;},
      cancelAnimationFrame:(id:number)=>raf.delete(id),performance:{now:()=>now},console};
    new Function("window",boot)(target);
    const api=(target as any).CODRAW_TIMELINE;
    return {api,frames,raf,listeners,load:async()=>{await listeners.get("load")!();await api.ready;},
      tick:async(time:number)=>{now=time;const job=raf.entries().next().value;if(job){raf.delete(job[0]);await job[1](time);}}};
  }
  it("keeps the requested frame, duration and fps inside existing bounds",()=>{
    expect(browserTimeline(timeline,7)).toEqual({frame:7,timeline:{...timeline,frameCount:8}});
    expect(browserTimeline(undefined,0)).toEqual({frame:0});
    for(const frame of [-1,8,1.5,NaN])expect(browserTimeline(timeline,frame)).toBeUndefined();
    for(const value of [{durationSeconds:0,fps:4},{durationSeconds:601,fps:4},{durationSeconds:1,fps:121},{durationSeconds:0.01,fps:1}])
      expect(browserTimeline(value,0)).toBeUndefined();
    const url=new URL(framerDocumentUrl("one","conv","r:1","a".repeat(64),7),"https://example.test");
    expect(url.searchParams.get("frame")).toBe("7");
  });
  it("renders the initial frame, plays by elapsed time, pauses, seeks and ends without looping",async()=>{
    const h=harness();
    await h.load();
    expect(h.frames).toEqual([2]);
    expect(h.api.playing).toBe(false);
    await h.api.play();
    await h.tick(100);
    expect(h.frames).toEqual([2]);
    await h.tick(500);
    expect(h.frames).toEqual([2,4]);
    h.api.pause();
    await h.tick(1000);
    expect(h.frames).toEqual([2,4]);
    expect(h.raf.size).toBe(0);
    await h.api.seek(1);
    expect(h.api.frame).toBe(1);
    await expect(h.api.seek(8)).rejects.toThrow(/outside timeline/);
    await h.api.play();
    await h.tick(2500);
    expect(h.api.frame).toBe(7);
    expect(h.api.playing).toBe(false);
    expect(h.raf.size).toBe(0);
    expect(h.frames).toEqual([2,4,1,7]);
  });
  it("cancels queued playback when the document is left",async()=>{
    const h=harness(0);
    await h.load();await h.api.play();
    h.listeners.get("pagehide")!();
    expect(h.api.playing).toBe(false);
    expect(h.raf.size).toBe(0);
  });
});

describe("Codraw explicit PNG export",()=>{
  const content="<canvas></canvas>";
  const source={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",width:1,height:1,
    dependencies:[],assets:[],documentAvailable:true,
    files:[{path:"index.html",content,bytes:Buffer.byteLength(content),digest:sourceDigest(content)}]};
  it("does not install capture on ordinary previews and sends PNG without credentials",async()=>{
    const normal=framerDocumentHtml(content);
    expect(normal).not.toContain("window.CODRAW_EXPORT");
    const page=framerDocumentHtml(content,{},undefined,undefined,0,"/amb/file-preview/key/__codraw_export");
    const boot=page.slice(page.indexOf("<script>")+8,page.indexOf("</script>"));
    const handlers=new Map<string,()=>unknown>();
    let posted:RequestInit|undefined;
    const target={Blob,atob,READY:Promise.resolve(),captureFrame:()=>new Blob([png],{type:"image/png"}),
      addEventListener:(event:string,fn:()=>unknown)=>handlers.set(event,fn),document:{title:""},
      fetch:async(_url:string,init:RequestInit)=>{posted=init;return new Response('{"unitId":"r:test"}',{status:201});},console};
    new Function("window",boot)(target);
    await handlers.get("load")!();
    expect(await (target as any).CODRAW_EXPORT).toEqual({unitId:"r:test"});
    expect(posted).toMatchObject({method:"POST",credentials:"omit",headers:{"content-type":"application/octet-stream"}});
    expect(Buffer.from(await (posted!.body as Blob).arrayBuffer())).toEqual(png);
  });
  it("uses one short-lived export capability, never writes through a read grant",async()=>{
    const previews=new FilePreviews();
    let writes=0;
    const regular=previews.sceneGrant(source,async()=>source)!;
    const authorized=previews.sceneGrant(source,async()=>source,undefined,async bytes=>{
      validateCapturedPng(bytes,1,1);writes++;return {unitId:"r:test"};
    })!;
    const endpoint=(url:string)=>url.slice(0,url.lastIndexOf("/")+1)+"__codraw_export";
    const server=http.createServer((req,res)=>{
      if(!previews.serve(req,res,new URL(req.url!,"http://localhost")))res.writeHead(404).end();
    });
    server.listen(0,"127.0.0.1");await once(server,"listening");
    const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
    const post=(url:string,originHeader="null")=>fetch(origin+endpoint(url),{method:"POST",headers:{origin:originHeader,
      "content-type":"application/octet-stream"},body:new Uint8Array(png)});
    try{
      expect((await post(regular)).status).toBe(404);
      expect((await post(authorized,"https://other.example")).status).toBe(404);
      const preflight=await fetch(origin+endpoint(authorized),{method:"OPTIONS",headers:{origin:"null",
        "access-control-request-method":"POST","access-control-request-headers":"content-type"}});
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("null");
      const saved=await post(authorized);
      expect(saved.status).toBe(201);expect(await saved.json()).toEqual({unitId:"r:test"});
      expect((await post(authorized)).status).toBe(404);
      expect(writes).toBe(1);
    }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
  });
});

describe("Codraw WebM export",()=>{
  it("checks WebM metadata and dimensions; does not decode frames",()=>{
    const elem=(id:string,payload:Buffer)=>Buffer.concat([Buffer.from(id,"hex"),Buffer.from([128+payload.length]),payload]);
    const concat=(...parts:Buffer[])=>Buffer.concat(parts);
    const bytes=concat(elem("1a45dfa3",elem("4282",Buffer.from("webm"))),
      elem("18538067",concat(elem("1654ae6b",elem("ae",concat(elem("83",Buffer.from([1])),
        elem("86",Buffer.from("V_VP8")),elem("e0",concat(elem("b0",Buffer.from([80])),elem("ba",Buffer.from([60]))))))),
        elem("1f43b675",Buffer.from([0xe7,0x81,0])))));
    expect(()=>validateCapturedWebm(bytes,80,60)).not.toThrow();
    expect(()=>validateCapturedWebm(bytes,81,60)).toThrow(/WebM/);
    expect(()=>validateCapturedWebm(bytes.subarray(0,bytes.length-1),80,60)).toThrow(/WebM/);
    expect(()=>validateCapturedWebm(png,80,60)).toThrow(/WebM/);
    const streaming=Buffer.from(bytes);
    streaming[streaming.indexOf(Buffer.from("18538067","hex"))+4]=255;
    expect(()=>validateCapturedWebm(streaming,80,60)).not.toThrow();
  });
  it("bounds recording and only includes recorder in explicit video export",()=>{
    expect(browserVideoExportAvailable({durationSeconds:60,fps:60},0,1920,1080)).toBe(true);
    expect(browserVideoExportAvailable({durationSeconds:61,fps:30},0,80,60)).toBe(false);
    expect(browserVideoExportAvailable({durationSeconds:1,fps:61},0,80,60)).toBe(false);
    expect(browserVideoExportAvailable({durationSeconds:1,fps:30},1,80,60)).toBe(false);
    expect(browserVideoExportAvailable(undefined,0,80,60)).toBe(false);
    const content="<canvas></canvas>",timeline={durationSeconds:1,fps:24};
    const source={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",width:80,height:60,
      timeline,dependencies:[],assets:[],files:[{path:"index.html",content,bytes:Buffer.byteLength(content),digest:sourceDigest(content)}]};
    const previews=new FilePreviews();
    expect(previews.sceneGrant(source,async()=>source,undefined,async()=>({}),"webm")).toBeTruthy();
    expect(previews.sceneGrant({...source,timeline:undefined},async()=>source,undefined,async()=>({}),"webm")).toBeUndefined();
    const page=framerDocumentHtml(content,{},undefined,timeline,0,"/amb/file-preview/key/__codraw_export","webm");
    expect(page).toContain("captureStream(0)");
    expect(page).toContain("requestFrame()");
    const boot=page.slice(page.indexOf("<script>")+8,page.indexOf("</script>"));
    expect(()=>new Function("window",boot)).not.toThrow();
    expect(framerDocumentHtml(content)).not.toContain("MediaRecorder");
  });
});

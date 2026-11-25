import { describe, expect, it } from "vitest";
import { LoadedSource, pinnedDependencyUrl, fixtureIsolationPreflight, runIsolatedFixture, decodeFixtureEnvelope } from "../src/codraw/runtime.js";
import { normalizeBundle, sourceDigest, type CreativeData, type sourceStore } from "../src/codraw/source.js";
import { CodrawRuntime } from "../src/codraw/runtime.js";

const revision = "a".repeat(64);
const html = '<script type="module" src="nested/draw.js"></script>';
const code = "throw new Error('must not be executed by the host')";
const composition = {width:80,height:60,contentKind:"2d" as const};
function snapshot(temporal = false) {
  return {
    ...normalizeBundle(temporal ? {...composition,timeline:{durationSeconds:2,fps:24}} : composition,
      "canvas2d",{entry:"index.html",files:[{path:"index.html",content:html},{path:"nested/draw.js",content:code}],
      capabilities:temporal ? ["render","play","seek"] : ["render"]}),
    sourceRevision:revision,sourcePath:"unused",sourceUnitId:"unit",
    artifact:{assetId:"asset",revision,digest:sourceDigest(html),mediaType:"text/html"},
  };
}
describe("Codraw verified revision runtime foundation",()=>{
  it("loads data through the scoped store and resolves only exact declared members",()=>{
    const value=snapshot();
    const data={sourceRevision:revision,revisions:[revision]} as CreativeData;
    let opened=0;
    const store={open(d:CreativeData,r:string){
      expect(d).toBe(data);expect(r).toBe(revision);opened++;return value;
    }} as unknown as ReturnType<typeof sourceStore>;
    const loaded=CodrawRuntime.loadSource(store,data,revision);
    expect(opened).toBe(1);
    expect(loaded.member("index.html")).toBe(html);
    expect(loaded.member("nested/draw.js")).toBe(code);
    const transfer=loaded.fixtureResources();
    expect(transfer).toMatchObject({sourceRevision:revision,entry:"index.html",width:80,height:60});
    expect(transfer.files).toHaveLength(2);
    expect(transfer.files.find(f=>f.path==="nested/draw.js")?.content).toBe(code);
    expect(JSON.stringify(transfer)).not.toContain("sourcePath");
    for(const p of ["../other.js","/index.html","nested//draw.js","missing.js","INDEX.HTML"])
      expect(()=>loaded.member(p)).toThrow();
    (value.source.files[0] as {content:string}).content="mutated";
    expect(loaded.member("index.html")).toBe(html);
    const copy=loaded.readSource();
    copy.sourceHtml="mutated";
    expect(loaded.member("index.html")).toBe(html);
    expect(loaded.inspect()).toMatchObject({state:"loaded",verified:[],execution:"unavailable"});
    expect(()=>loaded.requireExecution("render")).toThrow(/authorized revision runtime/);
    expect(()=>loaded.requireExecution("seek")).toThrow(/static Source/);
    expect(()=>loaded.legacyCapturePlan("unit",0,"out","out/000000.png")).toThrow(/authorized revision runtime/);
    loaded.dispose();loaded.dispose();
    expect(loaded.inspect()).toMatchObject({state:"disposed",available:[]});
    expect(()=>loaded.member("index.html")).toThrow(/disposed/);
  });
  it("distinguishes temporal declarations from runtime support and bounds frames",()=>{
    const loaded=new LoadedSource(snapshot(true));
    expect(loaded.inspect().declared).toContain("play");
    expect(loaded.inspect().verified).toEqual([]);
    expect(loaded.frameCount()).toBe(48);
    const transfer=loaded.fixtureResources();
    expect(transfer.timeline).toEqual({durationSeconds:2,fps:24});
    expect(transfer.temporalCapabilities).toEqual(["play","seek"]);
    expect(loaded.inspect().verified).toEqual([]);
    expect(()=>loaded.assertFrame(47)).not.toThrow();
    for(const frame of [-1,48,0.5,NaN]) expect(()=>loaded.assertFrame(frame)).toThrow(/outside timeline/);
    expect(()=>loaded.requireExecution("play")).toThrow(/authorized revision runtime/);
    loaded.dispose();
  });
  it("checks member bytes rather than trusting a manifest declaration",()=>{
    const value=snapshot();
    const damaged={...value,source:{...value.source,files:value.source.files.map(f=>
      f.path==="nested/draw.js"?{...f,content:"tampered"}:f)}};
    const loaded=new LoadedSource(damaged);
    expect(()=>loaded.member("nested/draw.js")).toThrow(/integrity failure/);
  });
});

describe("Codraw reviewed fixture resource resolution",()=>{
  const dep={name:"three",version:"0.180.0",url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js"};
  const unitId="r:"+"b".repeat(40), assetId="a:"+"c".repeat(40);
  const image=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  const withResources=()=>{const value=snapshot();return {...value,definition:{...value.definition,dependencies:[dep],assets:[unitId]}};};
  const response=()=>new Response("export const x=1",{headers:{"content-type":"application/javascript"}});
  it("accepts only exact pinned CDN files",()=>{
    expect(pinnedDependencyUrl(dep)).toBe(dep.url);
    for(const url of ["https://unpkg.com/three@latest/build/three.module.js","https://example.org/three@0.180.0/build/three.module.js",
      dep.url+"?module",dep.url.replace("0.180.0","0.179.0"),dep.url.replace("build/","../")])
      expect(()=>pinnedDependencyUrl({...dep,url})).toThrow();
  });
  it("requires trusted approval before network access and rechecks assets",async()=>{
    let calls=0,reads=0;
    const loaded=new LoadedSource(withResources(),(id,max)=>{
      expect(id).toBe(unitId);expect(max).toBeGreaterThan(image.length);reads++;
      return {unitId,assetId,mime:"image/png",bytes:image};
    });
    const transport:typeof fetch=async()=>{calls++;return response();};
    await expect(loaded.resolveFixtureResources({approveDependency:()=>false,fetch:transport})).rejects.toThrow(/not authorized/);
    expect(calls).toBe(0);expect(reads).toBe(0);
    const pkg=await loaded.resolveFixtureResources({approveDependency:d=>d.url===dep.url,fetch:transport});
    expect(calls).toBe(1);expect(reads).toBe(1);
    expect(pkg.resources).toEqual([
      expect.objectContaining({kind:"dependency",version:dep.version,url:dep.url,digest:sourceDigest("export const x=1"),attempts:1}),
      expect.objectContaining({kind:"asset",unitId,assetId,digest:sourceDigest(image),url:"https://codraw.invalid/__codraw_assets/"+unitId.slice(2)})
    ]);
    expect(JSON.stringify(pkg)).not.toContain("sourcePath");
  });
  it("admits every dependency before any download",async()=>{
    const value=snapshot();
    const second={...dep,url:dep.url.replace("three.module.js","three.core.js")};
    const loaded=new LoadedSource({...value,definition:{...value.definition,dependencies:[dep,second]}});
    let calls=0;
    await expect(loaded.resolveFixtureResources({approveDependency:d=>d.url===dep.url,
      fetch:async()=>{calls++;return response();}})).rejects.toThrow(/not authorized/);
    expect(calls).toBe(0);
    const pkg=await loaded.resolveFixtureResources({approveDependency:()=>true,fetch:async()=>{calls++;return response();}});
    expect(calls).toBe(2);
    expect(pkg.resources.map(x=>x.url)).toEqual([dep.url,second.url]);
  });
  it("retries transient errors at most twice and refuses redirects without retries",async()=>{
    const loaded=new LoadedSource(withResources(),()=>({unitId,assetId,mime:"image/png",bytes:image}));
    let calls=0;
    await expect(loaded.resolveFixtureResources({approveDependency:()=>true,fetch:async()=>{calls++;return new Response("",{status:503});}})).rejects.toThrow(/3 attempts/);
    expect(calls).toBe(3);
    calls=0;
    await expect(loaded.resolveFixtureResources({approveDependency:()=>true,fetch:async()=>{calls++;return new Response(null,{status:302,headers:{location:"https://example.org/x.js"}});}})).rejects.toThrow(/denied/);
    expect(calls).toBe(1);
  });
});

describe("Codraw parameter execution inputs",()=>{
  function parameterSource(){
    const value=snapshot();
    return {...value,...normalizeBundle(composition,"canvas2d",{
      ...value.source,parameters:{light:{type:"number",default:1,min:0,max:2},
        label:{type:"string",default:"Sky",maxLength:10},visible:{type:"boolean",default:true}},
    })};
  }
  it("resolves committed and transient inputs without changing the revision",()=>{
    const loaded=new LoadedSource(parameterSource());
    const original=loaded.fixtureResources().parameterState!;
    expect(original.values).toEqual({light:1,label:"Sky",visible:true});
    const transient=loaded.fixtureResources({light:0,visible:false}).parameterState!;
    expect(transient.mode).toBe("transient");
    expect(transient.values).toEqual({light:0,label:"Sky",visible:false});
    expect(transient.digest).not.toBe(original.digest);
    expect(loaded.fixtureResources().parameterState).toEqual(original);
    expect(loaded.readSource().sourceRevision).toBe(revision);
    expect(()=>loaded.requireExecution("update")).toThrow(/authorized revision runtime/);
  });
  it("rejects unknown and invalid overrides atomically",()=>{
    const loaded=new LoadedSource(parameterSource());
    for(const patch of [{light:3},{light:NaN},{visible:1},{unknown:1},{label:"way too long"},{},
      JSON.parse('{"__proto__":1}'),{get light(){throw Error("getter executed")}}])
      expect(()=>loaded.fixtureResources(patch)).toThrow(/invalid/);
    expect(loaded.parameterState().values.light).toBe(1);
  });
});

describe("Codraw fail-closed host isolation",()=>{
  const policy={runtimeRoot:"/",cgroupRoot:"/sys/fs/cgroup",nodePath:"/usr/bin/node",chromePath:"/usr/bin/chromium",
    deadlineMs:60000,pidsMax:128,outputMaxBytes:1024*1024};
  it("does not admit host root, absent delegation or invalid limits",()=>{
    expect(()=>fixtureIsolationPreflight(policy)).toThrow(/isolation unavailable/);
    for(const deadlineMs of [0,-1,NaN,120001])
      expect(()=>fixtureIsolationPreflight({...policy,deadlineMs})).toThrow(/isolation unavailable/);
  });
  it("never launches a cancelled fixture or falls back without containment",async()=>{
    const fixture=new LoadedSource(snapshot()).fixtureResources();
    const abort=new AbortController();abort.abort();
    await expect(runIsolatedFixture("unused",fixture,policy,abort.signal)).rejects.toThrow(/cancelled/);
    await expect(runIsolatedFixture("unused",fixture,policy)).rejects.toThrow(/isolation unavailable/);
  });
});

describe("Codraw reviewed integration gate",()=>{
  it("rejects mismatched revisions and invalid frame before resource activity",async()=>{
    const loaded=new LoadedSource(snapshot());
    const policy={botId:"one",sessionId:"scope",sourceRevision:"b".repeat(64),
      isolation:{runtimeRoot:"/",cgroupRoot:"/sys/fs/cgroup",nodePath:"/usr/bin/node",chromePath:"/usr/bin/chromium",
        deadlineMs:60000,pidsMax:128,outputMaxBytes:1024*1024},
      resources:{approveDependency:()=>{throw Error("unexpected dependency approval");}},
      approveInputs:()=>{throw Error("unexpected input approval");}};
    await expect(loaded.renderReviewed("unused",policy,0)).rejects.toThrow(/revision mismatch/);
    await expect(loaded.renderReviewed("unused",{...policy,sourceRevision:revision},1)).rejects.toThrow(/outside timeline/);
    await expect(loaded.renderReviewed("unused",{...policy,sourceRevision:revision},0)).rejects.toThrow(/isolation unavailable/);
  });
});

describe("Codraw bounded fixture output pipe",()=>{
  const pkg=(png:string,report:unknown={state:"done"})=>Buffer.from(JSON.stringify({report,png}));
  it("preserves returned bytes",()=>{
    expect(decodeFixtureEnvelope(pkg("AQID"),3).png).toEqual(Buffer.from([1,2,3]));
  });
  it("rejects an oversized image, noncanonical encoding and empty output",()=>{
    expect(()=>decodeFixtureEnvelope(pkg("AQID"),2)).toThrow();
    expect(()=>decodeFixtureEnvelope(pkg("AQI"),4)).toThrow();
    expect(()=>decodeFixtureEnvelope(pkg(""),4)).toThrow();
  });
  it("rejects invalid JSON, unexpected fields, oversized report and invalid limits",()=>{
    expect(()=>decodeFixtureEnvelope(Buffer.from("x"),4)).toThrow();
    expect(()=>decodeFixtureEnvelope(Buffer.from(JSON.stringify({report:{},png:"AQID",path:"/tmp"})),4)).toThrow();
    expect(()=>decodeFixtureEnvelope(pkg("AQID",{detail:"a".repeat(1048576)}),4)).toThrow();
    expect(()=>decodeFixtureEnvelope(pkg("AQID"),0)).toThrow();
  });
});

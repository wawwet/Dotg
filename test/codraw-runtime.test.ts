import { describe, expect, it } from "vitest";
import { LoadedSource } from "../src/codraw/core/runtime.js";
import { normalizeBundle, sourceDigest, type CreativeData, type sourceStore } from "../src/codraw/core/source.js";
import { CodrawRuntime } from "../src/codraw/core/runtime.js";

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
    const transfer=loaded.browserSource();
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
    expect(loaded.inspect()).toMatchObject({state:"loaded",verified:[],execution:"browser-only"});
    loaded.dispose();loaded.dispose();
    expect(loaded.inspect()).toMatchObject({state:"disposed",available:[]});
    expect(()=>loaded.member("index.html")).toThrow(/disposed/);
  });
  it("distinguishes temporal declarations from runtime support and bounds frames",()=>{
    const loaded=new LoadedSource(snapshot(true));
    expect(loaded.inspect().declared).toContain("play");
    expect(loaded.inspect().verified).toEqual([]);
    expect(loaded.frameCount()).toBe(48);
    const transfer=loaded.browserSource();
    expect(transfer.timeline).toEqual({durationSeconds:2,fps:24});
    expect(transfer.temporalCapabilities).toEqual(["play","seek"]);
    expect(loaded.inspect().verified).toEqual([]);
    expect(()=>loaded.assertFrame(47)).not.toThrow();
    for(const frame of [-1,48,0.5,NaN]) expect(()=>loaded.assertFrame(frame)).toThrow(/outside timeline/);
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
    const original=loaded.browserSource().parameterState!;
    expect(original.values).toEqual({light:1,label:"Sky",visible:true});
    const transient=loaded.browserSource({light:0,visible:false}).parameterState!;
    expect(transient.mode).toBe("transient");
    expect(transient.values).toEqual({light:0,label:"Sky",visible:false});
    expect(transient.digest).not.toBe(original.digest);
    expect(loaded.browserSource().parameterState).toEqual(original);
    expect(loaded.readSource().sourceRevision).toBe(revision);
  });
  it("rejects unknown and invalid overrides atomically",()=>{
    const loaded=new LoadedSource(parameterSource());
    for(const patch of [{light:3},{light:NaN},{visible:1},{unknown:1},{label:"way too long"},{},
      JSON.parse('{"__proto__":1}'),{get light(){throw Error("getter executed")}}])
      expect(()=>loaded.browserSource(patch)).toThrow(/invalid/);
    expect(loaded.parameterState().values.light).toBe(1);
  });
});

describe("Browser source only",()=>{
  it("transfers dependency declarations without downloads or host paths",()=>{
    const value=snapshot();
    const dependency={name:"three",version:"0.180.0",url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js"};
    const source=new LoadedSource({...value,definition:{...value.definition,dependencies:[dependency]}});
    const payload=source.browserSource();
    expect(payload.dependencies).toEqual([dependency]);
    expect(payload).not.toHaveProperty("sourcePath");
    expect(payload).not.toHaveProperty("resources");
  });
});

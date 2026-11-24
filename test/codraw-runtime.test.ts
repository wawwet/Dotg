import { describe, expect, it } from "vitest";
import { LoadedSource } from "../src/codraw/runtime.js";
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
    expect(()=>loaded.fixtureResources()).toThrow(/temporal fixture/);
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

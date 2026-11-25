import { describe, expect, it } from "vitest";
import { validateSourceDefinition, sourceMemberPath, type SourceDefinition } from "../src/codraw/core/source.js";
const digest = "a".repeat(64);
const member = (path: string) => ({ path, digest, bytes: 100 });
const base: SourceDefinition = { version: 1, entry: "index.html", files: [member("index.html")],
  contentKind: "2d", width: 1920, height: 1080 };
describe("Codraw declarative Source", () => {
  it("accepts single and nested multi-file definitions without running author code", () => {
    expect(() => validateSourceDefinition(base)).not.toThrow();
    expect(() => validateSourceDefinition({ ...base, files: [...base.files,member("characters/actor.js"),
      member("shaders/atmosphere.glsl")], timeline: {durationSeconds:10,fps:24},
      parameters: {light:{type:"number",default:0.8,min:0,max:2}}, values:{light:1.2},
      capabilities:["render","seek"], dependencies:[{name:"three",version:"0.186.1"}] })).not.toThrow();
  });
  it("allows explicit modules of a single pinned package version",()=>{
    const a={name:"three",version:"0.180.0",url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js"};
    const b={...a,url:"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.core.js"};
    expect(()=>validateSourceDefinition({...base,dependencies:[a,b]})).not.toThrow();
    expect(()=>validateSourceDefinition({...base,dependencies:[a,a]})).toThrow(/dependency/);
    expect(()=>validateSourceDefinition({...base,dependencies:[a,{...b,version:"0.179.0"}]})).toThrow(/dependency/);
  });
  it("rejects invalid paths, conflicts, missing entry and budgets", () => {
    for (const path of ["../x.js","/x.js","a//b.js","a/../b.js","C:\\x.js","a%2fb.js","CON.js","a."])
      expect(sourceMemberPath(path)).toBe(false);
    for (const bad of [{...base, entry:"missing.html"},{...base,files:[...base.files,member("INDEX.HTML")]},
      {...base,files:[...base.files,member("index.html/a.js")]},{...base,width:0},
      {...base,files:[{...member("index.html"),bytes:300000}]},
      {...base,timeline:{durationSeconds:Infinity,fps:24}}])
      expect(()=>validateSourceDefinition(bad)).toThrow();
  });
  it("validates defaults and effective values; declarations cannot grant access", () => {
    const p = {...base,parameters:{light:{type:"number",default:1,min:0,max:2}}};
    for (const bad of [{...p,values:{light:3}},{...p,values:{unknown:1}},
      {...p,parameters:{light:{type:"number",default:NaN}}},{...base,capabilities:["seek"]}])
      expect(()=>validateSourceDefinition(bad)).toThrow();
    const unit = "r:"+"a".repeat(40), asset = "a:"+"b".repeat(40);
    const referenced = {...base,assets:[unit],files:[{...member("index.html"),assetId:asset}]};
    expect(()=>validateSourceDefinition(referenced)).toThrow(/unauthorized/);
    expect(()=>validateSourceDefinition(referenced,{asset:id=>id===unit,
      file:(id,d,b)=>id===asset&&d===digest&&b===100})).not.toThrow();
  });
});

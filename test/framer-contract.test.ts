import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { Library, libraryFormationOwner } from "../src/library/Library.js";
import { Formation } from "../src/formation/formation.js";
import { Session } from "../src/session/session.js";
import { UserSkills } from "../src/skills/service.js";
import { CodrawProjects } from "../src/codraw/index.js";
import { Framer, FramerCapabilities, FRAMER_SERVICE_CAPABILITIES, validateFramerRequest } from "../src/tools/framer/index.js";

const kit = path.resolve("src/codraw");
const composition = { width: 80, height: 60, contentKind: "2d" as const };
const html = (color: string) => '<canvas width="80" height="60"></canvas><script>' +
  'const c=document.querySelector("canvas"),g=c.getContext("2d");' +
  'window.READY=Promise.resolve({width:80,height:60,frames:1,fps:1,renderer:"canvas2d"});' +
  'window.renderFrame=i=>{g.fillStyle=' + JSON.stringify(color) + ';g.fillRect(0,0,80,60)};' +
  'window.captureFrame=(i,m,q)=>{window.renderFrame(i);return c.toDataURL(m,q)};</script>';
const request = { operation: "create", title: "Sketch", composition, runtime: "canvas2d", sourceHtml: html("red") };
const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-framer-"));
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const conversation = store.ensureConversation("one", "web", "console", "Framer");
  const other = store.ensureConversation("one", "web", "other", "Other");
  const foreign = store.ensureConversation("two", "web", "console", "Foreign");
  const workspace = (id: string) => path.join(root, "workspaces", id);
  const synapse = new Synapse(new Meta(store));
  const owner = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, owner, workspace);
  const session = new Session(store, synapse);
  const formation = new Formation(synapse, [libraryFormationOwner(library)]);
  const framer = new Framer(new CodrawProjects(session, library, workspace, () => kit), formation, new FramerCapabilities(() => kit));
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const invoke = (input: unknown) => framer.invoke("one", conversation.id, input);
  return { root, store, workspace, library, session, framer, conversation, other, foreign, invoke };
}

describe("Framer capability contract and real Library/Formation/Session owner", () => {
  it("declares authoring targets without claiming an installed runtime", () => {
    expect(FRAMER_SERVICE_CAPABILITIES.authoring).toEqual(["draw", "paint", "compose", "model", "animate", "effects"]);
    expect(FRAMER_SERVICE_CAPABILITIES.production.interactive).toBe("unavailable");
    expect(() => validateFramerRequest(request)).not.toThrow();
    expect(() => validateFramerRequest({ ...request, runtime: "p5", composition: { ...composition,
      timeline: { durationSeconds: 8, fps: 24 } } })).not.toThrow();
    for (const invalid of [
      { ...request, composition: { ...composition, width: 0 } },
      { ...request, composition: { ...composition, x: 2 } },
      { ...request, sourceHtml: "" }, { ...request, sourceHtml: "\uD800" },
      { ...request, runtime: "unknown" }, { ...request, botId: "two" },
      { operation: "render", frameUnitId: "r:123" },
      { operation: "edit", frameUnitId: "r:123", expectedRevision: 2 },
    ]) expect(() => validateFramerRequest(invalid)).toThrow();
  });
  it("evolves a legacy HTML scene into a verified nested Source without changing identity", async () => {
    const f = fixture();
    const first = await f.invoke(request) as any;
    const source = {entry:"index.html",files:[{path:"index.html",content:'<script type="module" src="./characters/actor.js"></script>'},
      {path:"characters/actor.js",content:"export const color = 'blue';"}],
      parameters:{light:{type:"number",default:0.8,min:0,max:2}}};
    const next = await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:first.revision,source}) as any;
    expect(next.frameUnitId).toBe(first.frameUnitId);
    expect(next.definition.values).toEqual({light:0.8});
    expect(next.definition.files).toHaveLength(2);
    expect(next.executionState).toMatchObject({state:"loaded",execution:"unavailable",verified:[]});
    expect(next.sourcePath).toMatch(/\/index\.html$/);
    const sibling = path.join(f.workspace("one"),path.dirname(next.sourcePath),"characters/actor.js");
    expect(fs.readFileSync(sibling,"utf8")).toBe(source.files[1].content);
    expect((await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision}) as any).sourceHtml).toBe(request.sourceHtml);
    const edited = await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:next.revision,sourceHtml:html("green")}) as any;
    expect(edited.definition.files).toHaveLength(2);
    expect(edited.source.files.find((x:any)=>x.path==="characters/actor.js").content).toBe(source.files[1].content);
    await expect(f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:next.revision,source})).rejects.toThrow(/stale/);
    await expect(f.invoke({operation:"prepare",frameUnitId:first.frameUnitId,sourceRevision:next.sourceRevision})).rejects.toThrow(/authorized revision runtime/);
    fs.writeFileSync(sibling,"tampered");
    await expect(f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:next.sourceRevision})).rejects.toThrow(/revision has changed/);
  });
  it("blocks explicit render and preview without mutation",async()=>{
    const f=fixture();
    const first=await f.invoke(request) as any;
    const target={frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    expect(FRAMER_SERVICE_CAPABILITIES.production.render).toBe("blocked-pending-isolation");
    for(const operation of ["render","preview"]){
      const input={operation,...target};
      expect(()=>validateFramerRequest(input)).not.toThrow();
      await expect(f.invoke(input)).rejects.toThrow(/authorized revision runtime/);
      await expect(f.framer.invoke("one",f.other.id,input)).rejects.toThrow(/unauthorized/);
    }
    await expect(f.invoke({operation:"render",...target,frame:1})).rejects.toThrow(/outside timeline/);
    await expect(f.invoke({operation:"render",...target,policy:{approved:true}})).rejects.toThrow(/unexpected field/);
    const after=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(after.revision).toBe(first.revision);
    expect(after.sourceRevision).toBe(first.sourceRevision);
    expect(after.outputs).toEqual([]);
    expect(after.lastValidOutput).toBeNull();
  });
  it("commits only declared parameter values through Formation",async()=>{
    const f=fixture();
    const source={entry:"index.html",files:[{path:"index.html",content:html("red")}],
      parameters:{light:{type:"number",default:1,min:0,max:2},visible:{type:"boolean",default:true}}};
    const first=await f.invoke({operation:"create",title:"Parameters",composition,runtime:"canvas2d",source}) as any;
    const edit={operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:first.revision};
    await expect(f.invoke({...edit,parameterValues:{light:3}})).rejects.toThrow(/parameter value/);
    await expect(f.invoke({...edit,parameterValues:{unknown:1}})).rejects.toThrow(/unknown parameter/);
    await expect(f.invoke({...edit,parameterValues:{light:0},sourceHtml:html("blue")})).rejects.toThrow(/structural/);
    const changed=await f.invoke({...edit,parameterValues:{light:0,visible:false}}) as any;
    expect(changed.frameUnitId).toBe(first.frameUnitId);
    expect(changed.sourceRevision).not.toBe(first.sourceRevision);
    expect(changed.definition.files).toEqual(first.definition.files);
    expect(changed.definition.values).toEqual({light:0,visible:false});
    const old=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision}) as any;
    expect(old.definition.values).toEqual({light:1,visible:true});
    await expect(f.invoke({...edit,parameterValues:{light:2}})).rejects.toThrow(/stale/);
    const same=await f.invoke({...edit,expectedRevision:changed.revision,parameterValues:{light:0}}) as any;
    expect(same.sourceRevision).toBe(changed.sourceRevision);
    expect(same.revision).toBe(changed.revision);
    await expect(f.framer.invoke("one",f.other.id,{...edit,parameterValues:{light:1}})).rejects.toThrow(/unauthorized/);
  });
  it("validates structured create and rejects unowned references or unsafe membership", async () => {
    const f = fixture();
    const source = {entry:"index.html",files:[{path:"index.html",content:html("red")}]};
    const input = {operation:"create",title:"Bundle",composition,runtime:"canvas2d",source};
    const first = await f.invoke(input) as any;
    expect(first.source.entry).toBe("index.html");
    await expect(f.invoke({...input,source:{...source,assets:["r:"+"a".repeat(40)]}})).rejects.toThrow(/unauthorized asset/);
    await expect(f.invoke({...input,source:{...source,files:[...source.files,{path:"../escape.js",content:"x"}]}})).rejects.toThrow();
    await expect(f.invoke({...input,sourceHtml:html("red")})).rejects.toThrow(/choose source/);
    await expect(f.framer.invoke("one",f.other.id,{operation:"inspect",frameUnitId:first.frameUnitId})).rejects.toThrow(/unauthorized/);
  });
  it("creates one scene, saves immutable source versions, preserves identity and rejects stale edits", async () => {
    const f = fixture();
    const first = await f.invoke(request) as any;
    expect(first.sourceHtml).toBe(request.sourceHtml);
    expect(first.executionState).toMatchObject({state:"loaded",execution:"unavailable",verified:[],available:["load","inspect","dispose"]});
    expect(first.sourceRevision).toMatch(/^[a-f0-9]{64}$/);
    expect(first.composition).toEqual(composition);
    expect(first.definition).toMatchObject({ version: 1, entry: "index.html", ...composition,
      files: [{ path: "index.html", assetId: first.artifact.assetId, digest: first.artifact.digest }] });
    expect(f.library.assetForUnit("one", first.frameUnitId)).toMatchObject({ kind: "scene", storage: "meta" });
    expect(f.session.hasResource("one", f.conversation.id, first.frameUnitId)).toBe(true);
    const changed = await f.invoke({ operation: "edit", frameUnitId: first.frameUnitId,
      expectedRevision: first.revision, sourceHtml: html("blue") }) as any;
    expect(changed.frameUnitId).toBe(first.frameUnitId);
    expect(changed.sourceRevision).not.toBe(first.sourceRevision);
    const prior = await f.invoke({ operation: "inspect", frameUnitId: first.frameUnitId,
      sourceRevision: first.sourceRevision }) as any;
    expect(prior.sourceHtml).toBe(html("red"));
    expect(prior.currentSourceRevision).toBe(changed.sourceRevision);
    expect(fs.readFileSync(path.join(f.workspace("one"), first.sourcePath), "utf8")).toBe(html("red"));
    await expect(f.invoke({ operation: "edit", frameUnitId: first.frameUnitId,
      expectedRevision: first.revision, sourceHtml: html("green") })).rejects.toThrow("stale");
    await expect(f.framer.invoke("one", f.other.id, { operation: "inspect", frameUnitId: first.frameUnitId })).rejects.toThrow("unauthorized");
    await expect(f.framer.invoke("two", f.foreign.id, { operation: "inspect", frameUnitId: first.frameUnitId })).rejects.toThrow("unauthorized");
    fs.writeFileSync(path.join(f.workspace("one"), first.sourcePath), html("green"));
    await expect(f.invoke({ operation: "inspect", frameUnitId: first.frameUnitId,
      sourceRevision: first.sourceRevision })).rejects.toThrow("revision has changed");
  });
  it("prepares an explicit capture without executing source or fabricating a result", async () => {
    const f = fixture();
    const first = await f.invoke(request) as any;
    const target = { frameUnitId: first.frameUnitId, sourceRevision: first.sourceRevision };
    const plan = await f.invoke({ operation: "prepare", ...target }) as any;
    expect(plan.execution).toBe("authorized-shell-required");
    expect(plan.script).toBe("scripts/capture.mjs");
    expect(plan.args).toContain(first.sourcePath);
    expect(fs.existsSync(path.join(f.workspace("one"), plan.outputPath))).toBe(false);
    await expect(f.invoke({ operation: "publish", ...target })).rejects.toThrow("unavailable");
    await expect(f.invoke({ operation: "prepare", ...target, frame: 1 })).rejects.toThrow("outside timeline");
    fs.writeFileSync(path.join(f.workspace("one"), plan.outputPath), "not a PNG");
    await expect(f.invoke({ operation: "publish", ...target })).rejects.toThrow("PNG");
  });
});

const chrome = process.env.CHROME_PATH || ["google-chrome", "chromium", "chromium-browser"].find(
  name => spawnSync(name, ["--version"], { encoding: "utf8" }).status === 0);
const p5File = process.env.FRAMER_P5_JS;
describe("Framer with the original Codraw capture process (trusted test scene only)", () => {
  it.skipIf(!chrome && process.env.FRAMER_REQUIRE_CHROME !== "1")("renders real PNG pixels, publishes once and reuses the output", async () => {
    expect(chrome).toBeTruthy();
    const f = fixture();
    const first = await f.invoke(request) as any;
    const target = { frameUnitId: first.frameUnitId, sourceRevision: first.sourceRevision };
    const plan = await f.invoke({ operation: "prepare", ...target }) as any;
    const run = spawnSync(process.execPath, [path.join(kit, plan.script), ...plan.args],
      { cwd: f.workspace("one"), env: { ...process.env, CHROME_PATH: chrome! }, encoding: "utf8", timeout: 45_000 });
    expect(run.status, run.stderr + run.stdout).toBe(0);
    const output = await f.invoke({ operation: "publish", ...target }) as any;
    expect(output.provenance).toBe("agent-reported");
    expect(output.settings).toEqual({width:80,height:60,fps:1,runtime:"canvas2d",format:"png"});
    expect(output.reused).toBe(false);
    expect(f.library.getAsset(output.assetId, "one")?.kind).toBe("image");
    const again = await f.invoke({ operation: "prepare", ...target }) as any;
    expect(again).toMatchObject({ reused: true, digest: output.digest });
    expect(again.args).toBeUndefined();
    const saved = await f.invoke({ operation: "inspect", frameUnitId: first.frameUnitId }) as any;
    expect(saved.outputs).toHaveLength(1);
    expect(saved.lastValidOutput).toMatchObject({assetId:output.assetId,sourceRevision:first.sourceRevision,current:true});
    const edited=await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:saved.revision,sourceHtml:html("blue")}) as any;
    expect(edited.lastValidOutput).toMatchObject({assetId:output.assetId,sourceRevision:first.sourceRevision,current:false});
    fs.writeFileSync(path.join(f.workspace("one"),plan.outputPath),"damaged");
    const inspected=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(inspected.lastValidOutput).toBeNull();
  }, 60_000);
  it.skipIf(!p5File && process.env.FRAMER_REQUIRE_CHROME !== "1")("p5 starter renders deterministic frames with explicit time", () => {
    expect(chrome).toBeTruthy();
    expect(p5File).toBeTruthy();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-framer-p5-"));
    cleanup.push(() => fs.rmSync(folder, { recursive: true, force: true }));
    const page = path.join(folder, "sketch.html");
    const text = fs.readFileSync(path.join(kit, "starter/p5.html"), "utf8");
    fs.writeFileSync(page, text.replace("https://cdn.jsdelivr.net/npm/p5@2.4.0/lib/p5.js", pathToFileURL(p5File!).href));
    const run = spawnSync(process.execPath, [path.join(kit, "scripts/capture.mjs"),
      "--url", page, "--params", "w=80&h=60&frames=8&fps=4", "--verify"],
      { env: { ...process.env, CHROME_PATH: chrome! }, encoding: "utf8", timeout: 45_000 });
    expect(run.status, run.stderr + run.stdout).toBe(0);
    expect(run.stdout + run.stderr).toContain("IDENTICAL");
  }, 60_000);
});

const mediaInstalled = ["python3", "ffmpeg", "ffprobe"].every(exe =>
  spawnSync(exe, [exe === "python3" ? "--version" : "-version"], { stdio: "ignore" }).status === 0);

function wav(seconds: number): Buffer {
  const rate = 16000, samples = rate * seconds;
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / rate, envelope = Math.exp(-18 * (t % 0.5));
    b.writeInt16LE(Math.round(9000 * envelope * Math.sin(2 * Math.PI * 220 * t)), 44 + i * 2);
  }
  return b;
}

describe("Framer actual Codraw audio operations", () => {
  it.skipIf(!mediaInstalled && process.env.FRAMER_REQUIRE_CHROME !== "1")("mixes PCM WAV, analyzes beats and publishes an owned audio Unit", async () => {
    expect(mediaInstalled).toBe(true);
    const f = fixture();
    const folder = path.join(f.workspace("one"), "inbox", "uploads");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "pulse.wav"), wav(4));
    const audio = f.library.index("one", "inbox/uploads/pulse.wav")!;
    expect(audio.kind).toBe("audio");
    const params = { duration: 2, layers: [{ unitId: audio.unitId, at: 0, gainDb: -3 }] };
    const request = { operation: "use", capabilityId: "sound.mix", parameters: params };
    await expect(f.invoke(request)).rejects.toThrow("input not in active session");
    f.session.attach("one", f.conversation.id, { unitId: audio.unitId, label: "pulse" });
    const mix = await f.invoke(request) as any;
    expect(mix.kind).toBe("audio-asset");
    expect(f.session.hasResource("one", f.conversation.id, mix.unitId)).toBe(true);
    expect(f.library.getAsset(mix.assetId, "one")?.kind).toBe("audio");
    const out = fs.readFileSync(path.join(f.workspace("one"), mix.path));
    expect(out.toString("ascii", 0, 4)).toBe("RIFF");
    expect(out.length).toBeGreaterThan(50000);
    const grid = await f.invoke({ operation: "use", capabilityId: "sound.beats", parameters: { unitId: audio.unitId } }) as any;
    expect(grid.kind).toBe("beat-grid");
    expect(grid.grid.bpm).toBeGreaterThan(0);
    const master = await f.invoke({ operation: "use", capabilityId: "sound.master", parameters: { unitId: mix.unitId } }) as any;
    expect(master.kind).toBe("audio-asset");
    expect(master.unitId).not.toBe(mix.unitId);
    await expect(f.framer.invoke("one", f.other.id, request)).rejects.toThrow("input not in active session");
  }, 120_000);
});

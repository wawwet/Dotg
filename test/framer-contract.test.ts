import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor } from "../src/synapse/Integration.js";
import { Library, libraryOperationOwner } from "../src/library/Library.js";
import { CollabOperations } from "../src/collab/operations.js";
import { Session } from "../src/session/session.js";
import { UserSkills } from "../src/skills/service.js";
import { CodrawProjects } from "../src/codraw/core/index.js";
import { browserAssetFile } from "../src/codraw/core/output.js";
import {MediaWork,mediaEntity,mediaOperation} from "../src/composition/media/work.js";
import {workIdentity} from "../src/session/resources.js";
import {configureWorkComponent,connectWorkComponent,createWorkComponent,LibraryTools} from "../src/composition/library/index.js";
import {projectWork} from "../src/session/projection.js";
import {sessionHistoryRoutes} from "../web/src/routes/session-history.js";
import type {WebContext} from "../web/src/http.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import {MediaJournal,type MediaReceipt} from "../src/composition/media/journal.js";
import {resourceNodeId} from "../src/synapse/Integration.js";
import { Framer, FramerCapabilities, FRAMER_SERVICE_CAPABILITIES, validateFramerRequest } from "../src/composition/framer/index.js";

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
  const library = new Library(store, owner, path.join(root, "library"), workspace);
  const session = new Session(store, synapse);
  const operations = new CollabOperations(synapse, [libraryOperationOwner(library)]);
  const framer = new Framer(new CodrawProjects(session, library, workspace, () => kit), operations, new FramerCapabilities(() => kit));
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const invoke = (input: unknown) => framer.invoke("one", conversation.id, input);
  return { root, store, workspace, library, session, framer, conversation, other, foreign, invoke };
}

describe("Framer capability contract and real Library/CollabOperations/Session owner", () => {
  it("declares authoring targets without claiming an installed runtime", () => {
    expect(FRAMER_SERVICE_CAPABILITIES.authoring).toEqual(["draw", "paint", "compose", "model", "animate", "effects"]);
    expect(FRAMER_SERVICE_CAPABILITIES.production.interactive).toBe("unavailable");
    expect(FRAMER_SERVICE_CAPABILITIES.production.video).toBe("client-reported-library-webm");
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
  it("serves only declared, currently linked browser media without copying its file",async()=>{
    const f=fixture();
    const dir=path.join(f.workspace("one"),"inbox","uploads");
    fs.mkdirSync(dir,{recursive:true});
    const file=path.join(dir,"reference.png");
    const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9uoAAAAASUVORK5CYII=","base64");
    fs.writeFileSync(file,image);
    const item=f.library.index("inbox/uploads/reference.png", "one")!;
    const owner={library:f.library,session:f.session};
    expect(browserAssetFile(owner,"one",f.conversation.id,item.unitId)).toBeUndefined();
    f.session.attach("one",f.conversation.id,{unitId:item.unitId,label:"Reference"});
    expect(browserAssetFile(owner,"one",f.conversation.id,item.unitId)).toMatchObject({size:image.length,mime:"image/png"});
    expect(browserAssetFile(owner,"one",f.other.id,item.unitId)).toBeUndefined();
    const {sourceHtml,...base}=request;
    const first=await f.invoke({...base,source:{entry:"index.html",files:[{path:"index.html",content:sourceHtml}],assets:[item.unitId]}}) as any;
    const input={operation:"preview",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    const preview=await f.invoke(input) as any;
    expect(preview).toMatchObject({assets:[item.unitId],documentAvailable:true,rendered:false});
    expect(JSON.stringify(preview)).not.toContain(f.workspace("one"));
    fs.unlinkSync(file);
    expect(browserAssetFile(owner,"one",f.conversation.id,item.unitId)).toBeUndefined();
    await expect(f.invoke(input)).rejects.toThrow(/unauthorized asset/);
  });
  it("projects committed Codraw revisions through real Meta/Synapse identities without storing another graph",async()=>{
    const f=fixture();
    const dir=path.join(f.workspace("one"),"inbox","uploads");
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"reference.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9uoAAAAASUVORK5CYII=","base64"));
    const item=f.library.index("inbox/uploads/reference.png", "one")!;
    f.session.attach("one",f.conversation.id,{unitId:item.unitId,label:"Reference"});
    const source={entry:"index.html",files:[
      {path:"index.html",content:'<script type="module" src="./scene.js"></script>'},
      {path:"scene.js",content:"export function draw() {}"}],assets:[item.unitId]};
    const first=await f.invoke({operation:"create",title:"Workflow",composition,runtime:"canvas2d",source}) as any;
    expect(first.workflow).toMatchObject({frameUnitId:first.frameUnitId,sourceUnitId:first.sourceUnitId,sourceRevision:first.sourceRevision,assets:[item.unitId]});
    expect(first.workflow.graph.files).toEqual([]);
    expect(first.workflow.graph.links).toContainEqual(expect.objectContaining({
      a: "n:ref:" + first.frameUnitId,
      b: "n:ref:" + item.unitId,
      k: "source-asset"
    }));
    expect(first.workflow.workId).toBe(f.session.current("one",f.conversation.id).id);
    const otherAsset=f.library.createAsset("one",{name:"Unrelated image",kind:"image"});
    expect(first.workflow.references.map((r:{unitId:string})=>r.unitId)).not.toContain(otherAsset.unitId);
    f.session.attach("one",f.conversation.id,{unitId:otherAsset.unitId,label:"Image"});
    const actor=synapseActor("one");
    const synapse=f.session.synapse;
    synapse.link("l:workflow-test",first.frameUnitId,item.unitId,"references",actor);
    const counts=()=>["meta_units","meta_links"].map(table=>f.store.db.prepare("SELECT COUNT(*) AS n FROM "+table).get());
    const before=counts();
    const inspect=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(inspect.workflow.semanticLinks).toContainEqual(expect.objectContaining({id:"l:workflow-test",from:first.frameUnitId,to:item.unitId}));
    expect(counts()).toEqual(before);
    expect(inspect.workflow.graph.nodes).toContainEqual(expect.objectContaining({id:"ref:"+otherAsset.unitId,resource:expect.objectContaining({unitId:otherAsset.unitId,kind:"image"})}));
    const edited=await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:first.revision,source:{...source,files:[{path:"index.html",content:html("blue")} ]}}) as any;
    expect(edited.workflow.sourceRevision).not.toBe(first.workflow.sourceRevision);
    expect(edited.workflow.frameUnitId).toBe(first.frameUnitId);
    expect(edited.workflow.sourceMembers).toHaveLength(1);
    const prior=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision}) as any;
    expect(prior.workflow.sourceMembers).toHaveLength(2);
    await expect(f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:first.revision,restoreRevision:first.sourceRevision})).rejects.toThrow(/stale/);
    await expect(f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:edited.revision,restoreRevision:"0".repeat(64)})).rejects.toThrow(/unknown committed revision/);
    const restored=await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:edited.revision,restoreRevision:first.sourceRevision}) as any;
    expect(restored.sourceRevision).toBe(first.sourceRevision);
    expect(restored.frameUnitId).toBe(first.frameUnitId);
    expect(restored.workflow.sourceMembers).toHaveLength(2);
    expect(restored.revision).toBeGreaterThan(edited.revision);
    await expect(f.framer.invoke("one",f.other.id,{operation:"inspect",frameUnitId:first.frameUnitId})).rejects.toThrow(/unauthorized/);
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
    expect(next.executionState).toMatchObject({state:"loaded",execution:"browser-only",verified:[]});
    expect(next.sourcePath).toMatch(/\/index\.html$/);
    const sibling = path.join(f.workspace("one"),path.dirname(next.sourcePath),"characters/actor.js");
    expect(fs.readFileSync(sibling,"utf8")).toBe(source.files[1].content);
    expect((await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision}) as any).sourceHtml).toBe(request.sourceHtml);
    const edited = await f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:next.revision,sourceHtml:html("green")}) as any;
    expect(edited.definition.files).toHaveLength(2);
    expect(edited.source.files.find((x:any)=>x.path==="characters/actor.js").content).toBe(source.files[1].content);
    await expect(f.invoke({operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:next.revision,source})).rejects.toThrow(/stale/);
    expect(await f.invoke({operation:"preview",frameUnitId:first.frameUnitId,sourceRevision:next.sourceRevision})).toMatchObject({execution:"browser-only",rendered:false});
    fs.writeFileSync(sibling,"tampered");
    await expect(f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:next.sourceRevision})).rejects.toThrow(/revision has changed/);
  });
  it("returns browser inputs without executing or mutating the scene",async()=>{
    const f=fixture(), first=await f.invoke(request) as any;
    const target={frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    const input={operation:"preview",...target};
    const preview=await f.invoke(input) as any;
    expect(preview).toMatchObject({execution:"browser-only",rendered:false,frame:0,documentAvailable:true});
    expect(preview.files[0].content).toBe(request.sourceHtml);
    expect(preview.sourcePath).toBeUndefined();
    await expect(f.framer.invoke("one",f.other.id,input)).rejects.toThrow(/unauthorized/);
    await expect(f.invoke({...input,frame:1})).rejects.toThrow(/outside timeline/);
    await expect(f.invoke({...input,operation:"render"})).rejects.toThrow(/operation/);
    const after=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(after.revision).toBe(first.revision);
    expect(after.outputs).toEqual([]);
  });
  it("previews a selected timeline frame without committing or executing scene code",async()=>{
    const f=fixture(),timeline={durationSeconds:2,fps:24};
    const first=await f.invoke({...request,composition:{...composition,timeline}}) as any;
    const input={operation:"preview",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    const preview=await f.invoke({...input,frame:47}) as any;
    expect(preview).toMatchObject({documentAvailable:true,frame:47,timeline,rendered:false});
    await expect(f.invoke({...input,frame:48})).rejects.toThrow(/outside timeline/);
    const after=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(after.sourceRevision).toBe(first.sourceRevision);
    expect(after.outputs).toEqual([]);
  });
  it("promotes explicit reusable components through one Library identity and Synapse graph",async()=>{
    const f=fixture(),bot="one",conv=f.conversation.id,work=f.session.current(bot,conv).id;
    const read=(conversationId=conv)=>projectWork(workIdentity(f.session,f.library,bot,conversationId,f.session.current(bot,conversationId).id,"Work"));
    expect(read().graph).toMatchObject({nodes:[],files:[],links:[]});
    const root=f.workspace(bot);fs.mkdirSync(path.join(root,"media"),{recursive:true});
    fs.writeFileSync(path.join(root,"media","hero.png"),"image");
    const image=f.library.index("media/hero.png", bot)!;
    const tools=new LibraryTools(f.library);
    const input={name:"Hero",kind:"character",dependencyUnitIds:[image.unitId]};
    expect(()=>createWorkComponent(f.library,f.session,bot,conv,work,input)).toThrow(/unavailable work dependency/);
    f.session.attach(bot,conv,{unitId:image.unitId,label:"Hero image"});
    const hero=tools.createComponent(f.session,bot,conv,work,input);
    expect(hero).toMatchObject({kind:"character",storage:"meta",dependencyUnitIds:[image.unitId],revision:0});
    expect(f.store.graph.unit(hero.unitId,synapseActor(bot))?.id).toBe(hero.unitId);
    const view=read();
    expect(view.graph.nodes).toContainEqual(expect.objectContaining({id:"ref:"+hero.unitId,resource:expect.objectContaining({unitId:hero.unitId,kind:"character",revision:0})}));
    expect(view.semanticLinks).toContainEqual(expect.objectContaining({from:hero.unitId,to:image.unitId,relation:"depends_on"}));
    expect(f.session.synapse.impact(image.unitId,synapseActor(bot)).some(m=>m.unit.id===hero.unitId)).toBe(true);
    expect(f.session.synapse.lineage(hero.unitId,synapseActor(bot)).some(m=>m.unit.id===image.unitId)).toBe(true);
    const scene=await f.invoke({...request,sourceHtml:undefined,source:{entry:"index.html",files:[{path:"index.html",content:html("red")}],assets:[hero.unitId]}}) as any;
    expect(scene.workflow.graph.nodes).toContainEqual(expect.objectContaining({id:"ref:"+hero.unitId}));
    expect(scene.workflow.graph.links).toContainEqual(expect.objectContaining({a:"n:ref:"+scene.frameUnitId,b:"n:ref:"+hero.unitId,k:"source-asset"}));
    expect(read(f.other.id).graph.nodes).toEqual([]);
    expect(()=>tools.createComponent(f.session,bot,f.other.id,work,input)).toThrow(/unavailable work/);
    f.session.attach(bot,f.other.id,{unitId:hero.unitId,label:"Hero"});
    expect(read(f.other.id).graph.nodes.map(n=>n.id)).toEqual(["ref:"+hero.unitId]);
    expect(read(f.other.id).graph.links).toEqual([]);
    f.session.attach(bot,f.other.id,{unitId:image.unitId,label:"Hero image"});
    expect(read(f.other.id).semanticLinks).toContainEqual(expect.objectContaining({from:hero.unitId,to:image.unitId,relation:"depends_on"}));
    expect(f.store.db.prepare("SELECT COUNT(*) AS n FROM meta_units WHERE id = ?").get(hero.unitId)).toMatchObject({n:1});
  });
  it("reads a real media-only work through the same scoped resource and HTTP contract without a frame",async()=>{
    const f=fixture(),owner=new MediaWork(f.session,f.library,f.workspace);
    const work={conversationId:f.conversation.id,workId:f.session.current("one",f.conversation.id).id};
    const root=f.workspace("one");fs.mkdirSync(path.join(root,"media"),{recursive:true});
    const input="media/input.png",output="media/output.png",hidden="media/hidden.png";
    for(const name of [input,output,hidden])fs.writeFileSync(path.join(root,name),name);
    const asset=f.library.index(input, "one")!,unattached=f.library.index(hidden, "one")!;
    f.session.attach("one",f.conversation.id,{unitId:asset.unitId,label:"Input"});
    f.session.attach("one",f.other.id,{unitId:unattached.unitId,label:"Other"});
    const journal=new MediaJournal(root,"media-only");
    const receipt:MediaReceipt={kind:"image",model:"actual-model",fingerprint:"fingerprint",baseUrl:"https://private.invalid",status:"done",result:"Saved: "+output,updatedAt:new Date().toISOString(),work};
    journal.write(receipt);owner.observe("one","media-only",receipt,[input]);
    const id=resourceNodeId("media",mediaEntity("one","media-only")),saved=f.library.index(output, "one")!;
    const inspect=()=>projectWork(workIdentity(f.session,f.library,"one",f.conversation.id,work.workId,"Media",f.workspace,mediaOperation));
    const before=f.store.db.prepare("SELECT total_changes() AS n").get();
    const view=inspect();
    expect(view.graph.files).toEqual([]);
    expect(view).not.toHaveProperty("frameUnitId");expect(view).not.toHaveProperty("sourceRevision");
    expect(view.graph.nodes.map(n=>n.id).sort()).toEqual([asset.unitId,id,saved.unitId].map(x=>"ref:"+x).sort());
    expect(view.graph.links).toContainEqual(expect.objectContaining({a:"n:ref:"+id,b:"n:ref:"+saved.unitId,k:"produces",metaLinkId:expect.any(String)}));
    expect(view.graph.nodes.find(n=>n.id==="ref:"+asset.unitId)?.resource?.preview?.assetId).toBe(asset.id);
    expect(JSON.stringify(view)).not.toContain("private.invalid");
    expect(f.store.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
    expect(()=>workIdentity(f.session,f.library,"one",f.other.id,work.workId,"Other",f.workspace,mediaOperation)).toThrow(/unavailable work/);
    const route=sessionHistoryRoutes({app:{store:f.store,session:f.session,library:f.library,config:{dataDir:f.root}}} as unknown as WebContext);
    const requestWork=async(bot:string,conversation:string,workId:string,method="GET")=>{
      const url=new URL("http://localhost/amb/api/sessions/"+encodeURIComponent(workId)+"/workflow?"+new URLSearchParams({bot,conversation}));
      let body="",status=0;const res={writeHead(code:number){status=code;return this;},end(value:string){body=value;return this;}} as unknown as ServerResponse;
      await route({} as IncomingMessage,res,url,["sessions",encodeURIComponent(workId),"workflow"],url.pathname,method);
      return {status,body:JSON.parse(body)};
    };
    const http=await requestWork("one",f.conversation.id,work.workId);
    expect(http.status).toBe(200);expect(http.body.workflow.graph.nodes).toEqual(view.graph.nodes);
    await expect(requestWork("two",f.conversation.id,work.workId)).rejects.toMatchObject({status:404});
    await expect(requestWork("one",f.conversation.id,work.workId,"POST")).rejects.toMatchObject({status:405});
    journal.write({...receipt,work:{conversationId:f.other.id,workId:f.session.current("one",f.other.id).id}});
    expect(inspect().graph.nodes.some(n=>n.id==="ref:"+id)).toBe(false);
    expect(inspect().graph.links.some(l=>l.a==="n:ref:"+id||l.b==="n:ref:"+id)).toBe(false);
  });
  it("projects actual media receipt nodes and Library lineage without a new workflow owner",async()=>{
    const f=fixture(),owner=new MediaWork(f.session,f.library,f.workspace);
    const first=await f.invoke(request) as any;
    const work={conversationId:f.conversation.id,workId:f.session.current("one",f.conversation.id).id};
    const root=f.workspace("one");fs.mkdirSync(path.join(root,"media"),{recursive:true});
    const input="media/input.png",output="media/output.png";
    fs.writeFileSync(path.join(root,input),"input");
    fs.writeFileSync(path.join(root,output),"output");
    const asset=f.library.index(input, "one")!;
    f.session.attach("one",f.conversation.id,{unitId:asset.unitId,label:"Input"});
    const journal=new MediaJournal(root,"actual-job");
    const receipt:MediaReceipt={kind:"image",model:"actual-model",fingerprint:"fingerprint",baseUrl:"https://private.invalid",status:"submitting",updatedAt:new Date().toISOString(),work};
    journal.write(receipt);owner.observe("one","actual-job",receipt,[input]);
    const unitId=resourceNodeId("media",mediaEntity("one","actual-job"));
    const inspect=()=>f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as Promise<any>;
    const pending=await inspect();
    expect(pending.workflow.graph.nodes).toContainEqual(expect.objectContaining({id:"ref:"+unitId,resource:expect.objectContaining({operation:expect.objectContaining({status:"submitting",model:"actual-model"})})}));
    const done:MediaReceipt={...receipt,status:"done",result:"Saved: "+output};
    journal.write(done);owner.observe("one","actual-job",done,[input]);owner.observe("one","actual-job",done,[input]);
    const saved=f.library.index(output, "one")!;
    const current=await inspect();
    expect(current.workflow.semanticLinks.filter((l:any)=>l.from===unitId&&l.relation==="produces")).toEqual([expect.objectContaining({to:saved.unitId})]);
    expect(current.workflow.semanticLinks).toContainEqual(expect.objectContaining({from:unitId,to:asset.unitId,relation:"uses"}));
    expect(f.session.hasResource("one",f.conversation.id,saved.unitId)).toBe(true);
    expect(JSON.stringify(current.workflow)).not.toContain("private.invalid");
    const other=await f.framer.invoke("one",f.other.id,{...request,title:"Other scene"}) as any;
    expect(other.workflow.graph.nodes.some((n:any)=>n.id==="ref:"+unitId)).toBe(false);
    expect(f.session.hasResource("one",f.other.id,saved.unitId)).toBe(false);
    // Even an attached operation is not projected after its receipt loses the active work binding.
    journal.write({...done,work:{conversationId:f.other.id,workId:f.session.current("one",f.other.id).id}});
    const stale=await inspect();
    expect(stale.workflow.graph.nodes.some((n:any)=>n.id==="ref:"+unitId)).toBe(false);
  });
  it("commits only declared parameter values through CollabOperations",async()=>{
    const f=fixture();
    const source={entry:"index.html",files:[{path:"index.html",content:html("red")}],
      parameters:{light:{type:"number",default:1,min:0,max:2},visible:{type:"boolean",default:true}}};
    const first=await f.invoke({operation:"create",title:"Parameters",composition,runtime:"canvas2d",source}) as any;
    const preview={operation:"preview",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    const committed=await f.invoke(preview) as any;
    expect(committed).toMatchObject({documentAvailable:true,parameterState:{mode:"committed",values:{light:1,visible:true}}});
    const transient=await f.invoke({...preview,parameterValues:{light:0,visible:false}}) as any;
    expect(transient).toMatchObject({documentAvailable:true,rendered:false,parameterState:{mode:"transient",values:{light:0,visible:false}}});
    expect(transient.sourceRevision).toBe(first.sourceRevision);
    expect(transient.parameterState.digest).not.toBe(committed.parameterState.digest);
    expect(await f.invoke(preview)).toEqual(committed);
    await expect(f.invoke({...preview,parameterValues:{light:3}})).rejects.toThrow(/parameter value/);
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
    const image=f.library.createAsset("one",{name:"Reference",kind:"image"});
    const refEdit={...edit,expectedRevision:changed.revision,assetReferences:[image.unitId]};
    await expect(f.invoke(refEdit)).rejects.toThrow(/unauthorized asset/);
    f.session.attach("one",f.conversation.id,{unitId:image.unitId,label:"Reference"});
    const linked=await f.invoke({...refEdit,parameterValues:{light:2}}) as any;
    expect(linked.definition.assets).toEqual([image.unitId]);
    expect(linked.definition.values).toEqual({light:2,visible:false});
    expect(linked.definition.files).toEqual(first.definition.files);
    expect(linked.workflow.graph.links).toContainEqual(expect.objectContaining({a:"n:ref:"+linked.frameUnitId,b:"n:ref:"+image.unitId,k:"source-asset"}));
    const cleared=await f.invoke({...refEdit,expectedRevision:linked.revision,assetReferences:[]}) as any;
    expect(cleared.definition.assets??[]).toEqual([]);
    expect(f.session.hasResource("one",f.conversation.id,image.unitId)).toBe(true);
    await expect(f.invoke({...refEdit,assetReferences:[image.unitId,image.unitId]})).rejects.toThrow(/invalid asset references/);
  });
  it("commits creative operation declarations without executing or duplicating Library identities",async()=>{
    const f=fixture();
    const source={entry:"index.html",files:[{path:"index.html",content:html("red")}]};
    const first=await f.invoke({operation:"create",title:"Planned media",composition,runtime:"canvas2d",source}) as any;
    const image=f.library.createAsset("one",{name:"Reference",kind:"image"});
    f.session.attach("one",f.conversation.id,{unitId:image.unitId,label:"Reference"});
    const operations=[{id:"image",kind:"image",model:"image-model",prompt:"Create",inputs:[{assetUnitId:image.unitId,kind:"image"}]},{id:"video",kind:"video",model:"video-model",prompt:"Animate",inputs:[{operationId:"image"}]}];
    const edit={operation:"edit",frameUnitId:first.frameUnitId,expectedRevision:first.revision,operations,assetReferences:[image.unitId]};
    const committed=await f.invoke(edit) as any;
    expect(committed.definition.operations).toEqual(operations);
    expect(committed.definition.files).toEqual(first.definition.files);
    expect(committed.frameUnitId).toBe(first.frameUnitId);
    expect(committed.sourceRevision).not.toBe(first.sourceRevision);
    expect(committed.workflow.graph.nodes).toContainEqual(expect.objectContaining({id:"op:image",planned:operations[0]}));
    expect(committed.workflow.graph.nodes.find((n:any)=>n.id==="op:image").resource).toBeUndefined();
    expect(committed.workflow.graph.links).toContainEqual(expect.objectContaining({a:"n:op:image",b:"n:op:video",k:"planned-input"}));
    expect(committed.workflow.graph.links.find((l:any)=>l.k==="planned-input").metaLinkId).toBeUndefined();
    await expect(f.invoke({...edit,expectedRevision:committed.revision,assetReferences:[]})).rejects.toThrow(/asset reference/);
    await expect(f.invoke({...edit,expectedRevision:committed.revision,operations:[operations[1]]})).rejects.toThrow(/unknown upstream/);
    await expect(f.invoke(edit)).rejects.toThrow(/stale/);
    const previous=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision}) as any;
    expect(previous.workflow.operations).toEqual([]);
    expect(previous.workflow.graph.nodes.some((n:any)=>n.id==="op:image")).toBe(false);
    expect(f.session.resources("one",f.conversation.id,100).some(r=>r.owner==="media")).toBe(false);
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
    expect(first.executionState).toMatchObject({state:"loaded",execution:"browser-only",verified:[],available:["load","inspect","dispose"]});
    expect(first.sourceRevision).toMatch(/^[a-f0-9]{64}$/);
    expect(first.composition).toEqual(composition);
    expect(first.definition).toMatchObject({ version: 1, entry: "index.html", ...composition,
      files: [{ path: "index.html", assetId: first.artifact.assetId, digest: first.artifact.digest }] });
    expect(f.library.assetForUnit(first.frameUnitId)).toMatchObject({ kind: "scene", storage: "meta" });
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
  it("associates attached WebM with the committed timeline through publish",async()=>{
    const f=fixture(),first=await f.invoke({...request,composition:{...composition,timeline:{durationSeconds:1,fps:24}}}) as any;
    const target={operation:"publish",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision,format:"webm"};
    const elem=(id:string,payload:Buffer)=>Buffer.concat([Buffer.from(id,"hex"),Buffer.from([128+payload.length]),payload]);
    const concat=(...parts:Buffer[])=>Buffer.concat(parts);
    const bytes=concat(elem("1a45dfa3",elem("4282",Buffer.from("webm"))),
      elem("18538067",concat(elem("1654ae6b",elem("ae",concat(elem("83",Buffer.from([1])),
        elem("86",Buffer.from("V_VP8")),elem("e0",concat(elem("b0",Buffer.from([80])),elem("ba",Buffer.from([60]))))))),
        elem("1f43b675",Buffer.from([0xe7,0x81,0])))));
    const folder=path.join(f.workspace("one"),"inbox","uploads");fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,"result.webm"),bytes);
    const item=f.library.index("inbox/uploads/result.webm", "one")!;
    await expect(f.invoke({...target,outputUnitId:item.unitId})).rejects.toThrow(/active session/);
    f.session.attach("one",f.conversation.id,{unitId:item.unitId,label:"Video"});
    await expect(f.invoke({...target,frame:1,outputUnitId:item.unitId})).rejects.toThrow(/frame zero/);
    expect(await f.invoke({...target,outputUnitId:item.unitId})).toMatchObject({unitId:item.unitId,settings:{format:"webm"},provenance:"client-reported"});
    expect(await f.invoke({...target,outputUnitId:item.unitId})).toMatchObject({reused:true});
    expect(await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId})).toMatchObject({lastValidOutput:{unitId:item.unitId,settings:{format:"webm"}}});
  });
  it("publishes only an attached Library image, without launching a renderer",async()=>{
    const f=fixture(),first=await f.invoke(request) as any;
    const target={operation:"publish",frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision};
    const folder=path.join(f.workspace("one"),"inbox","uploads");
    fs.mkdirSync(folder,{recursive:true});
    const file=path.join(folder,"result.png");
    // Minimal structural PNG fixture: container validation, not decoded pixels.
    const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(80,0);ihdr.writeUInt32BE(60,4);
    ihdr[8]=8;ihdr[9]=2;
    const chunk=(tag:string,bytes:Buffer)=>{
      const out=Buffer.alloc(bytes.length+12);out.writeUInt32BE(bytes.length,0);
      out.write(tag,4);bytes.copy(out,8);return out;
    };
    fs.writeFileSync(file,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ihdr),
      chunk("IDAT",Buffer.from([1])),chunk("IEND",Buffer.alloc(0))]));
    const item=f.library.index("inbox/uploads/result.png", "one")!;
    await expect(f.invoke({...target,outputUnitId:item.unitId})).rejects.toThrow(/active session/);
    f.session.attach("one",f.conversation.id,{unitId:item.unitId,label:"Result"});
    const result=await f.invoke({...target,outputUnitId:item.unitId}) as any;
    expect(result).toMatchObject({unitId:item.unitId,provenance:"client-reported",reused:false});
    expect(await f.invoke({...target,outputUnitId:item.unitId})).toMatchObject({reused:true});
    const saved=await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any;
    expect(saved.lastValidOutput).toMatchObject({unitId:item.unitId,current:true});
    expect(saved.workflow.graph.nodes).toContainEqual(expect.objectContaining({
      id: "ref:" + first.frameUnitId,
      resource: expect.objectContaining({
        implementation: "code",
        preview: { assetId: item.id, kind: "image" },
        publishedOutputUnitId: item.unitId
      })
    }));
    expect(saved.workflow.graph.links).toContainEqual(expect.objectContaining({
      a: "n:ref:" + first.frameUnitId,
      b: "n:ref:" + item.unitId,
      k: "published-output"
    }));
    fs.writeFileSync(file,"changed");
    expect((await f.invoke({operation:"inspect",frameUnitId:first.frameUnitId}) as any).lastValidOutput).toBeNull();
  });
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
  it.skipIf(!mediaInstalled)("mixes PCM WAV, analyzes beats and publishes an owned audio Unit", async () => {
    expect(mediaInstalled).toBe(true);
    const f = fixture();
    const folder = path.join(f.workspace("one"), "inbox", "uploads");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "pulse.wav"), wav(4));
    const audio = f.library.index("inbox/uploads/pulse.wav", "one")!;
    expect(audio.kind).toBe("audio");
    const params = { duration: 2, layers: [{ unitId: audio.unitId, at: 0, gainDb: -3 }] };
    const request = { operation: "use", capabilityId: "sound.mix", parameters: params };
    await expect(f.invoke(request)).rejects.toThrow("input not in active session");
    f.session.attach("one", f.conversation.id, { unitId: audio.unitId, label: "pulse" });
    const mix = await f.invoke(request) as any;
    expect(mix.kind).toBe("audio-asset");
    expect(f.session.hasResource("one", f.conversation.id, mix.unitId)).toBe(true);
    expect(f.library.getAsset(mix.assetId)?.kind).toBe("audio");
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

describe("Framer shared Workflow query",()=>{
  it("discovers current work and reads targeted source evidence without writes",async()=>{
    const f=fixture();
    const query=(workflowQuery:Record<string,unknown>)=>f.invoke({operation:"workflow",workflowQuery}) as Promise<any>;
    const empty=await query({action:"overview"});
    expect(empty.counts.nodes).toBe(0);
    expect(empty.workId).toBe(f.session.current("one",f.conversation.id).id);
    const first=await f.invoke({...request,sourceHtml:undefined,source:{entry:"index.html",files:[{path:"index.html",content:html("red")}]}}) as any;
    const before=f.store.db.prepare("SELECT total_changes() AS n").get();
    const work=await query({action:"overview"});
    expect(work.items.some((i:any)=>i.resource?.unitId===first.frameUnitId)).toBe(true);
    expect(work).not.toHaveProperty("sourceRevision");
    const frame=await query({action:"overview",frameUnitId:first.frameUnitId});
    expect(frame).toMatchObject({workId:work.workId,frameUnitId:first.frameUnitId,sourceRevision:first.sourceRevision,expectedRevision:first.revision});
    const scope={workId:frame.workId,frameUnitId:frame.frameUnitId,sourceRevision:frame.sourceRevision,expectedRevision:frame.expectedRevision};
    const id = "n:ref:" + first.frameUnitId;
    const shown = await query({ action: "show", id, ...scope });
    expect(shown.element.unitId).toBe(first.frameUnitId);
    expect(shown.element.implementation).toBe("code");
    expect(frame.sourceMembers).toHaveLength(1);
    const memberId = "f:index.html";
    const part = await query({ action: "read", id: memberId, length: 5, ...scope });
    const next = await query({ action: "read", id: memberId, offset: part.nextOffset, ...scope });
    expect(part.content + next.content).toBe(html("red"));
    expect(next.nextOffset).toBeNull();
    expect(f.store.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
    await expect(query({action:"read",id:"f:outside.html",...scope})).rejects.toThrow(/selection/);
    await expect(query({action:"show",id,...scope,expectedRevision:first.revision+1})).rejects.toThrow(/changed/);
    await expect(query({action:"show",id,...scope,workId:"other"})).rejects.toThrow(/changed/);
    await expect(f.framer.invoke("one",f.other.id,{operation:"workflow",workflowQuery:{action:"overview",frameUnitId:first.frameUnitId}})).rejects.toThrow(/unauthorized/);
    await expect(query({action:"read",id,frameUnitId:first.frameUnitId})).rejects.toThrow();
    await expect(query({action:"overview",mutation:true})).rejects.toThrow(/unexpected/);
  });
});

describe("Hybrid source edits through existing owners", () => {
  it("commits exact source spans and a completed model output without dropping the original source or identity", async () => {
    const f = fixture(),
      owner = new MediaWork(f.session, f.library, f.workspace);
    const root = f.workspace("one");
    fs.mkdirSync(path.join(root, "media"), { recursive: true });
    for (const file of ["input.png", "output.png", "unrelated.png"])
      fs.writeFileSync(path.join(root, "media", file), file);

    const input = f.library.index("media/input.png", "one")!,
      unrelated = f.library.index("media/unrelated.png", "one")!;
    const work = {
      conversationId: f.conversation.id,
      workId: f.session.current("one", f.conversation.id).id
    };
    f.session.attach("one", f.conversation.id, { unitId: input.unitId, label: "Input" });
    f.session.attach("one", f.conversation.id, { unitId: unrelated.unitId, label: "Unrelated" });

    const code = 'const img=new Image(); img.src=window.CODRAW_ASSETS["' + input.unitId + '"];';
    const files = [
      { path: "index.html", content: '<script type="module" src="./scene.js"></script>' },
      { path: "scene.js", content: code },
      { path: "style.css", content: "body{margin:0}" }
    ];
    const first = await f.invoke({
      ...request,
      sourceHtml: undefined,
      source: {
        entry: "index.html",
        files,
        assets: [input.unitId],
        parameters: {
          light: { type: "number", default: 1, min: 0, max: 2 }
        }
      }
    }) as any;

    const receipt: MediaReceipt = {
      kind: "image",
      model: "actual-model",
      fingerprint: "fingerprint",
      baseUrl: "https://private.invalid",
      status: "done",
      result: "Saved: media/output.png",
      updatedAt: new Date().toISOString(),
      work
    };
    const journal = new MediaJournal(root, "hybrid-edit");
    journal.write(receipt);
    owner.observe("one", "hybrid-edit", receipt, ["media/input.png"]);

    const operationUnitId = resourceNodeId("media", mediaEntity("one", "hybrid-edit")),
      output = f.library.index("media/output.png", "one")!;
    const start = code.indexOf(input.unitId),
      end = start + input.unitId.length,
      memberDigest = first.definition.files.find((x: any) => x.path === "scene.js").digest;
    const span = {
      file: "scene.js",
      memberDigest,
      start,
      end,
      expected: input.unitId,
      replacement: output.unitId
    };
    const patch = {
      workId: work.workId,
      sourceRevision: first.sourceRevision,
      edits: [span],
      mediaOutputs: [{
        operationUnitId,
        inputUnitId: input.unitId,
        outputUnitId: output.unitId
      }]
    };
    const edit = {
      operation: "edit",
      frameUnitId: first.frameUnitId,
      expectedRevision: first.revision,
      sourcePatch: patch
    };

    journal.write({ ...receipt, status: "pending" });
    await expect(f.invoke(edit)).rejects.toThrow(/completed media output/);
    journal.write(receipt);
    await expect(f.invoke({
      ...edit,
      sourcePatch: { ...patch, edits: [{ ...span, expected: "x".repeat(end - start) }] }
    })).rejects.toThrow(/stale source span/);
    await expect(f.invoke({
      ...edit,
      sourcePatch: { ...patch, edits: [span, span] }
    })).rejects.toThrow(/overlapping/);
    await expect(f.invoke({
      ...edit,
      sourcePatch: {
        ...patch,
        mediaOutputs: [{ ...patch.mediaOutputs[0], outputUnitId: unrelated.unitId }]
      }
    })).rejects.toThrow(/lineage/);
    await expect(f.invoke({
      ...edit,
      sourcePatch: { ...patch, workId: "other" }
    })).rejects.toThrow(/stale/);
    expect((await f.invoke({
      operation: "inspect",
      frameUnitId: first.frameUnitId
    }) as any).sourceRevision).toBe(first.sourceRevision);

    const changed = await f.invoke(edit) as any;
    expect(changed.frameUnitId).toBe(first.frameUnitId);
    expect(changed.sourceRevision).not.toBe(first.sourceRevision);
    expect(changed.definition.assets).toEqual(expect.arrayContaining([input.unitId, output.unitId]));
    expect(changed.definition.parameters).toEqual(first.definition.parameters);
    expect(changed.source.files.find((x: any) => x.path === "scene.js").content)
      .toBe(code.replace(input.unitId, output.unitId));
    expect(changed.source.files.find((x: any) => x.path === "style.css")).toEqual(files[2]);
    expect(changed.workflow.graph.links.some((l: any) =>
      l.k === "source-asset" && l.b === "n:ref:" + output.unitId
    )).toBe(true);
    expect(changed.workflow.semanticLinks).toContainEqual(expect.objectContaining({
      from: operationUnitId,
      to: output.unitId,
      relation: "produces"
    }));

    const old = await f.invoke({
      operation: "inspect",
      frameUnitId: first.frameUnitId,
      sourceRevision: first.sourceRevision
    }) as any;
    expect(old.source.files.find((x: any) => x.path === "scene.js").content).toBe(code);
    expect(old.definition.assets).toEqual([input.unitId]);
    await expect(f.invoke(edit)).rejects.toThrow(/stale/);
  });
});

it("uses the same targeted edit contract for code-only changes", async () => {
  const f = fixture(),
    code = "const color = 'red'; const size = 10;";
  const files = [
    { path: "index.html", content: '<script type="module" src="./scene.js"></script>' },
    { path: "scene.js", content: code }
  ];
  const first = await f.invoke({
    ...request,
    sourceHtml: undefined,
    source: { entry: "index.html", files }
  }) as any;
  const memberDigest = first.definition.files.find((x: any) => x.path === "scene.js").digest;
  const make = (expected: string, replacement: string) => ({
    file: "scene.js",
    memberDigest,
    start: code.indexOf(expected),
    end: code.indexOf(expected) + expected.length,
    expected,
    replacement
  });
  const patch = {
    workId: first.workflow.workId,
    sourceRevision: first.sourceRevision,
    edits: [make("red", "blue"), make("10", "200")]
  };
  const edit = {
    operation: "edit",
    frameUnitId: first.frameUnitId,
    expectedRevision: first.revision,
    sourcePatch: patch
  };
  await expect(f.invoke({
    ...edit,
    sourcePatch: {
      ...patch,
      edits: [{ ...patch.edits[0], memberDigest: "a".repeat(64) }]
    }
  })).rejects.toThrow(/stale source span/);
  await expect(f.invoke({ ...edit, sourceHtml: "<html></html>" })).rejects.toThrow(/unexpected/);
  const changed = await f.invoke(edit) as any;
  expect(changed.frameUnitId).toBe(first.frameUnitId);
  expect(changed.source.files.find((x: any) => x.path === "scene.js").content)
    .toBe("const color = 'blue'; const size = 200;");
  expect(changed.source.files.find((x: any) => x.path === "index.html")).toEqual(files[0]);
});

describe("Hybrid media adoption", () => {
  it("adds new image and video outputs in one source revision without prior source media", async () => {
    const f = fixture();
    const owner = new MediaWork(f.session, f.library, f.workspace);
    const root = f.workspace("one");
    fs.mkdirSync(path.join(root, "media"), { recursive: true });
    for (const name of ["new.png", "new.mp4", "unrelated.png"])
      fs.writeFileSync(path.join(root, "media", name), name);

    const code = "const assets = [];";
    const first = await f.invoke({
      ...request,
      sourceHtml: undefined,
      source: {
        entry: "index.html",
        files: [
          { path: "index.html", content: '<script src="./scene.js"></script>' },
          { path: "scene.js", content: code }
        ]
      }
    }) as any;
    const work = {
      conversationId: f.conversation.id,
      workId: first.workflow.workId
    };
    const adopt = (requestId: string, kind: "image" | "video", relative: string) => {
      const receipt: MediaReceipt = {
        kind,
        model: "actual-model",
        fingerprint: requestId,
        baseUrl: "https://private.invalid",
        status: "done",
        result: "Saved: " + relative,
        updatedAt: new Date().toISOString(),
        work
      };
      new MediaJournal(root, requestId).write(receipt);
      owner.observe("one", requestId, receipt, []);
      return {
        operationUnitId: resourceNodeId("media", mediaEntity("one", requestId)),
        outputUnitId: f.library.index(relative, "one")!.unitId
      };
    };
    const image = adopt("new-image", "image", "media/new.png");
    const video = adopt("new-video", "video", "media/new.mp4");
    const unrelated = f.library.index("media/unrelated.png", "one")!;
    f.session.attach("one", f.conversation.id, {
      unitId: unrelated.unitId,
      label: "Unrelated"
    });

    const replacement = 'const assets = [window.CODRAW_ASSETS["' +
      image.outputUnitId + '"], window.CODRAW_ASSETS["' +
      video.outputUnitId + '"]];';
    const patch = {
      workId: work.workId,
      sourceRevision: first.sourceRevision,
      edits: [{
        file: "scene.js",
        memberDigest: first.definition.files.find((file: any) => file.path === "scene.js").digest,
        start: 0,
        end: code.length,
        expected: code,
        replacement
      }],
      mediaOutputs: [image, video]
    };
    const edit = {
      operation: "edit",
      frameUnitId: first.frameUnitId,
      expectedRevision: first.revision,
      sourcePatch: patch
    };
    await expect(f.invoke({
      ...edit,
      sourcePatch: {
        ...patch,
        mediaOutputs: [{ ...image, outputUnitId: unrelated.unitId }, video]
      }
    })).rejects.toThrow(/lineage/);
    expect((await f.invoke({
      operation: "inspect",
      frameUnitId: first.frameUnitId
    }) as any).sourceRevision).toBe(first.sourceRevision);

    const result = await f.invoke(edit) as any;
    expect(result.frameUnitId).toBe(first.frameUnitId);
    expect(result.sourceRevision).not.toBe(first.sourceRevision);
    expect(result.definition.assets).toEqual([image.outputUnitId, video.outputUnitId]);
    expect(result.source.files.find((file: any) => file.path === "scene.js").content)
      .toBe(replacement);
    for (const item of [image, video]) {
      expect(result.workflow.semanticLinks).toContainEqual(expect.objectContaining({
        from: item.operationUnitId,
        to: item.outputUnitId,
        relation: "produces"
      }));
    }
    const original = await f.invoke({
      operation: "inspect",
      frameUnitId: first.frameUnitId,
      sourceRevision: first.sourceRevision
    }) as any;
    expect(original.source.files.find((file: any) => file.path === "scene.js").content)
      .toBe(code);
    expect(original.definition.assets ?? []).toEqual([]);
  });

  it("verifies every requested source reference through canonical uses links", async () => {
    const f = fixture();
    const owner = new MediaWork(f.session, f.library, f.workspace);
    const root = f.workspace("one");
    fs.mkdirSync(path.join(root, "media"), { recursive: true });
    const names = ["first.png", "second.png", "third.png", "result.png"];
    for (const name of names)
      fs.writeFileSync(path.join(root, "media", name), name);
    const inputs = names.slice(0, 3).map(name => {
      const item = f.library.index("media/" + name, "one")!;
      f.session.attach("one", f.conversation.id, {
        unitId: item.unitId,
        label: name
      });
      return item.unitId;
    });
    const code = 'const img = window.CODRAW_ASSETS["' + inputs[0] + '"];';
    const first = await f.invoke({
      ...request,
      sourceHtml: undefined,
      source: {
        entry: "index.html",
        files: [
          { path: "index.html", content: '<script src="./scene.js"></script>' },
          { path: "scene.js", content: code }
        ],
        assets: inputs
      }
    }) as any;
    const work = {
      conversationId: f.conversation.id,
      workId: first.workflow.workId
    };
    const receipt: MediaReceipt = {
      kind: "image",
      model: "actual-model",
      fingerprint: "multi-input",
      baseUrl: "https://private.invalid",
      status: "done",
      result: "Saved: media/result.png",
      updatedAt: new Date().toISOString(),
      work
    };
    new MediaJournal(root, "multi-input").write(receipt);
    owner.observe("one", "multi-input", receipt, [
      "media/first.png",
      "media/second.png"
    ]);
    const outputUnitId = f.library.index("media/result.png", "one")!.unitId;
    const operationUnitId = resourceNodeId("media", mediaEntity("one", "multi-input"));
    const start = code.indexOf(inputs[0]);
    const item = { operationUnitId, outputUnitId, inputUnitIds: inputs.slice(0, 2) };
    const patch = {
      workId: work.workId,
      sourceRevision: first.sourceRevision,
      edits: [{
        file: "scene.js",
        memberDigest: first.definition.files.find((file: any) => file.path === "scene.js").digest,
        start,
        end: start + inputs[0].length,
        expected: inputs[0],
        replacement: outputUnitId
      }],
      mediaOutputs: [item]
    };
    const edit = {
      operation: "edit",
      frameUnitId: first.frameUnitId,
      expectedRevision: first.revision,
      sourcePatch: patch
    };
    for (const invalid of [
      { ...item, inputUnitIds: [inputs[0], inputs[0]] },
      { ...item, inputUnitId: inputs[0] },
      { ...item, inputUnitIds: [outputUnitId] }
    ]) {
      expect(() => validateFramerRequest({
        ...edit,
        sourcePatch: { ...patch, mediaOutputs: [invalid] }
      })).toThrow(/media output reference/);
    }
    await expect(f.invoke({
      ...edit,
      sourcePatch: {
        ...patch,
        mediaOutputs: [{ ...item, inputUnitIds: [inputs[0], inputs[2]] }]
      }
    })).rejects.toThrow(/lineage/);

    const result = await f.invoke(edit) as any;
    expect(result.definition.assets).toEqual(expect.arrayContaining([...inputs, outputUnitId]));
    for (const id of inputs.slice(0, 2)) {
      expect(result.workflow.semanticLinks).toContainEqual(expect.objectContaining({
        from: operationUnitId,
        to: id,
        relation: "uses"
      }));
    }
    expect(result.source.files.find((file: any) => file.path === "scene.js").content)
      .toBe(code.replace(inputs[0], outputUnitId));
  });
});

describe("Codraw orbital city demo through real owners", () => {
  it("admits real media, commits the complete source and projects its creative relationships", async () => {
    const f = fixture();
    const demo = path.join(kit, "demo");
    const manifest = JSON.parse(fs.readFileSync(path.join(demo, "manifest.json"), "utf8"));
    const root = f.workspace("one");
    fs.mkdirSync(path.join(root, "media"), { recursive: true });
    const replacements = new Map<string, string>();

    for (const asset of manifest.assets) {
      const bytes = Buffer.from(
        fs.readFileSync(path.join(demo, asset.file + ".base64"), "utf8").trim(),
        "base64"
      );
      const relative = "media/" + asset.file;
      fs.writeFileSync(path.join(root, relative), bytes);
      const item = f.library.index(relative, "one")!;
      expect(item.kind).toBe(asset.kind);
      f.session.attach("one", f.conversation.id, {
        unitId: item.unitId,
        label: asset.name
      });
      replacements.set(asset.unitId, item.unitId);
    }
    const files = manifest.files.map((file: string) => {
      let content = fs.readFileSync(path.join(demo, file), "utf8");
      for (const [fixtureId, realId] of replacements)
        content = content.replaceAll(fixtureId, realId);
      return { path: file, content };
    });

    const result = await f.invoke({
      operation: "create",
      title: manifest.title,
      composition: manifest.composition,
      runtime: manifest.runtime,
      source: {
        entry: manifest.entry,
        files,
        dependencies: manifest.dependencies,
        parameters: manifest.parameters,
        capabilities: manifest.capabilities,
        assets: [...replacements.values()]
      }
    }) as any;
    const inspected = await f.invoke({
      operation: "inspect",
      frameUnitId: result.frameUnitId
    }) as any;

    expect(inspected.source.files).toHaveLength(files.length);
    expect(inspected.workflow.frameUnitId).toBe(result.frameUnitId);
    expect(inspected.workflow.sourceRevision).toBe(result.sourceRevision);
    expect(inspected.workflow.timeline).toEqual({ durationSeconds: 18, fps: 30 });
    const graph = inspected.workflow.graph;
    expect(graph.files).toEqual([]);
    expect(inspected.workflow.sourceMembers).toHaveLength(files.length);
    expect(graph.nodes.map((node: any) => node.id).sort()).toEqual(
      [result.frameUnitId, ...replacements.values()].map(id => "ref:" + id).sort()
    );
    expect(graph.nodes.every((node: any) => !node.creative)).toBe(true);
    for (const id of replacements.values()) {
      expect(graph.links.some((link: any) =>
        link.k === "source-asset" && link.b === "n:ref:" + id
      ), "Demo missing asset binding: " + id).toBe(true);
      expect(graph.nodes.some((node: any) =>
        node.resource?.unitId === id && node.resource.preview
      )).toBe(true);
    }
    expect(graph.links.every((link: any) => link.metaLinkId || link.k === "source-asset")).toBe(true);
  });
});

it("creates configured elements and canonical input relationships without source analysis", () => {
  const f = fixture();
  const bot = "one";
  const conversation = f.conversation.id;
  const work = f.session.current(bot, conversation).id;
  const background = createWorkComponent(f.library, f.session, bot, conversation, work, {
    name: "Background", kind: "image", implementation: "model", dependencyUnitIds: []
  });
  const character = createWorkComponent(f.library, f.session, bot, conversation, work, {
    name: "Robot", kind: "character", implementation: "code", dependencyUnitIds: []
  });
  const scene = createWorkComponent(f.library, f.session, bot, conversation, work, {
    name: "Final scene", kind: "composition", implementation: "composition",
    dependencyUnitIds: [background.unitId, character.unitId]
  });
  const view = projectWork(workIdentity(f.session, f.library, bot, conversation, work, "Creative work"));
  expect(view.graph.files).toEqual([]);
  expect(view.graph.nodes.map(node => node.resource?.implementation).sort()).toEqual([
    "code", "composition", "model"
  ]);
  expect(view.semanticLinks).toEqual(expect.arrayContaining([
    expect.objectContaining({ from: scene.unitId, to: background.unitId, relation: "depends_on" }),
    expect.objectContaining({ from: scene.unitId, to: character.unitId, relation: "depends_on" })
  ]));
  expect(view.graph.nodes.every(node => !node.resource?.preview && !node.resource?.operation)).toBe(true);
  expect(() => createWorkComponent(f.library, f.session, bot, f.other.id, work, {
    name: "Other", kind: "image", implementation: "model", dependencyUnitIds: []
  })).toThrow(/unavailable work/);
});

it("connects existing creative elements through canonical scoped inputs", () => {
  const f = fixture();
  const bot = "one";
  const conversation = f.conversation.id;
  const work = f.session.current(bot, conversation).id;
  const create = (name: string) => createWorkComponent(f.library, f.session, bot, conversation, work, {
    name, kind: "composition", implementation: "composition", dependencyUnitIds: []
  });
  const background = create("Background");
  const character = create("Character");
  const scene = create("Final scene");
  const add = (target: string, input: string) => connectWorkComponent(
    f.library, f.session, bot, conversation, work, target, { inputUnitId: input }
  );
  add(scene.unitId, background.unitId);
  add(scene.unitId, character.unitId);
  add(scene.unitId, background.unitId);
  expect(f.library.assetForUnit(scene.unitId)?.dependencyUnitIds?.slice().sort())
    .toEqual([background.unitId, character.unitId].sort());
  const view = projectWork(workIdentity(f.session, f.library, bot, conversation, work, "Work"));
  expect(view.graph.files).toEqual([]);
  expect(view.semanticLinks.filter(link => link.relation === "depends_on")).toHaveLength(2);
  expect(view.semanticLinks.every(link => link.from === scene.unitId)).toBe(true);
  expect(() => add(background.unitId, scene.unitId)).toThrow(/cyclic/);
  expect(() => add(scene.unitId, scene.unitId)).toThrow(/invalid/);
  const other = createWorkComponent(f.library, f.session, bot, f.other.id,
    f.session.current(bot, f.other.id).id, {
      name: "Other", kind: "image", implementation: "model", dependencyUnitIds: []
    });
  expect(() => add(scene.unitId, other.unitId)).toThrow(/unavailable work input/);
  expect(view.graph.nodes.every(node => !node.resource?.preview)).toBe(true);
});

it("creates named input bindings and uses the same canonical link from the agent adapter", () => {
  const f = fixture();
  const bot = "one";
  const conversation = f.conversation.id;
  const work = f.session.current(bot, conversation).id;
  const root = f.workspace(bot);
  fs.mkdirSync(path.join(root, "media"), { recursive: true });
  fs.writeFileSync(path.join(root, "media", "start.png"), "image");
  const image = f.library.index("media/start.png", bot)!;
  f.session.attach(bot, conversation, { unitId: image.unitId, label: "Start image" });
  const scene = createWorkComponent(f.library, f.session, bot, conversation, work, {
    name: "film", kind: "video", implementation: "model", dependencyUnitIds: [],
    inputPorts: [{ id: "start", type: "image" }, { id: "end", type: "image" }],
    bindings: [{ sourceUnitId: image.unitId, sourceHandle: "result", targetHandle: "start" }]
  });
  expect(scene.ports?.outputs).toEqual([{ id: "result", type: "video" }]);
  expect(f.session.synapse.resolveAlias("bot:one", "film", synapseActor(bot)).unitId).toBe(scene.unitId);
  const tools = new LibraryTools(f.library);
  tools.connectComponent(f.session, bot, conversation, work, {
    inputUnitId: image.unitId, sourceHandle: "result", targetUnitId: scene.unitId, targetHandle: "end"
  });
  const view = projectWork(workIdentity(f.session, f.library, bot, conversation, work, "Film"));
  expect(view.semanticLinks.filter(link => link.relation === "workflow-flow")).toEqual(expect.arrayContaining([
    expect.objectContaining({ from: image.unitId, to: scene.unitId, sourceHandle: "result", targetHandle: "start" }),
    expect.objectContaining({ from: image.unitId, to: scene.unitId, sourceHandle: "result", targetHandle: "end" })
  ]));
  expect(view.graph.nodes.find(node => node.resource?.unitId === scene.unitId)?.resource?.preview).toBeUndefined();
});


it("saves creative card configuration on the original Library identity", () => {
  const f = fixture();
  const bot = "one";
  const conversation = f.conversation.id;
  const work = f.session.current(bot, conversation).id;
  const item = createWorkComponent(f.library, f.session, bot, conversation, work, {
    name: "artwork", kind: "image", implementation: "model",
    dependencyUnitIds: [], inputPorts: [{ id: "reference", type: "image" }]
  });
  const configuration = {
    implementation: "model", model: "chosen-model", prompt: "Design a building",
    settings: { ratio: "16:9" }
  };
  const saved = configureWorkComponent(f.library, f.session, bot, conversation, work, item.unitId, {
    expectedRevision: item.revision, configuration
  });
  expect(saved.unitId).toBe(item.unitId);
  expect(saved.ports).toEqual(item.ports);
  expect(saved.properties).toMatchObject(configuration);
  expect(() => configureWorkComponent(f.library, f.session, bot, conversation, work, item.unitId, {
    expectedRevision: item.revision, configuration
  })).toThrow(/stale/);
  const node = projectWork(workIdentity(f.session, f.library, bot, conversation, work, "Artwork"))
    .graph.nodes.find(node => node.resource?.unitId === item.unitId)!;
  expect(node.resource?.configuration).toEqual(configuration);
  expect(node.resource?.preview).toBeUndefined();
});

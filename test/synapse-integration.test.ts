import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Session } from "../src/session/session.js";
import { Library } from "../src/library/Library.js";
import type { InboundEvent } from "../src/core/types.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); });

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-synapse-"));
  const store = new Store(":memory:");
  cleanup.push(() => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  store.createBot({ id: "ibrim", name: "ibrim" });
  store.createBot({ id: "other", name: "other" });
  const workspace = (botId: string) => path.join(dir, "workspaces", botId);
  const media = path.join(workspace("ibrim"), "media");
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, "sample-video.mp4"), "test-output");
  const skills = new UserSkills(dir, store);
  const meta = new Meta(store);
  const synapse = new Synapse(meta);
  const session = new Session(store, synapse);
  const dotg = new DotgSynapse(synapse, store, skills, workspace, session);
  const event = (references: InboundEvent["references"], text: string): InboundEvent => ({
    id: "event1", channel: "web", botId: "ibrim", conversation: { kind: "dm", id: "console" },
    sender: { id: "owner" }, parts: [{ type: "text", text }], replyHandle: {},
    receivedAt: Date.now(), ...(references === undefined ? {} : { references }),
  });
  return { dir, store, meta, synapse, dotg, workspace, event, session };
}

describe("Dotg Synapse integration over canonical Meta Store", () => {
  it("exposes only existing owner resources using persistent stable IDs", () => {
    const { dotg, meta } = fixture();
    const first = dotg.options("ibrim");
    expect(first.some(x => x.label === "@ibrim" && x.owner === "agents")).toBe(true);
    const video = first.find(x => x.label === "@sample-video.mp4");
    expect(video?.kind).toBe("video");
    expect(video?.owner).toBe("files");
    expect(dotg.options("ibrim").find(x => x.label === video?.label)?.unitId).toBe(video?.unitId);
    const count = meta.graph.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get() as { n: number };
    expect(count.n).toBe(2);
    const linkRows = meta.graph.db.prepare("SELECT relation FROM meta_links ORDER BY relation").all() as Array<{ relation: string }>;
    expect(linkRows.map(x => x.relation)).toEqual(["has-file"]);
  });

  it("passes precise selected IDs to the agent and persists them with a message", () => {
    const { dotg, store, event } = fixture();
    const refs = dotg.options("ibrim");
    const bot = refs.find(x => x.label === "@ibrim")!;
    const file = refs.find(x => x.label === "@sample-video.mp4")!;
    const text = "Use @ibrim with @sample-video.mp4";
    const prepared = dotg.prepare(event([
      { unitId: bot.unitId, label: bot.label },
      { unitId: file.unitId, label: file.label },
    ], text));
    expect(prepared.references.map(x => x.kind)).toEqual(["bot", "video"]);
    expect(prepared.references[1].location).toBe("workspace:media/sample-video.mp4");
    const conv = store.ensureConversation("ibrim", "web", "console", "Console", "dm");
    const id = store.transaction(() => {
      const saved = store.addMessage(conv.id, "user", text);
      store.graph.attachMessageRefs(saved, prepared.unitIds);
      return saved;
    });
    expect(store.graph.messageRefs(id)).toEqual([...prepared.unitIds].sort());
    expect(store.getMessage(id)?.content).toBe(text);
  });

  it("rejects unselected, unknown, unowned or stale references", () => {
    const { dotg, synapse, workspace, event } = fixture();
    const video = dotg.options("ibrim").find(x => x.kind === "video")!;
    expect(() => dotg.prepare(event([{ unitId: video.unitId, label: "@wrong" }], "No such label"))).toThrow();
    expect(() => dotg.prepare(event([{ unitId: "r:missing", label: "@missing" }], "Use @missing"))).toThrow("unavailable");
    expect(() => synapse.resolve({ unitId: video.unitId, label: video.label }, synapseActor("other"))).toThrow("unavailable");
    fs.unlinkSync(path.join(workspace("ibrim"), "media", "sample-video.mp4"));
    expect(() => dotg.prepare(event([{ unitId: video.unitId, label: video.label }], "Use @sample-video.mp4"))).toThrow("unavailable");
  });

  it("indexes the Composer's actual inbox/uploads assets with a verified stable locator", () => {
    const { dotg, workspace, event, store } = fixture();
    const uploads = path.join(workspace("ibrim"), "inbox", "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    const name = "11111111-1111-4111-8111-111111111111-reference-image.png";
    fs.writeFileSync(path.join(uploads, name), "uploaded");
    const ref = dotg.options("ibrim").find(x => x.location === "inbox/uploads/" + name);
    expect(ref?.kind).toBe("image");
    expect(ref?.display).toBe("reference-image.png");
    expect(ref?.label).toBe("@reference-image.png");
    const verified = dotg.prepare(event([{ unitId: ref!.unitId, label: ref!.label }], "Use " + ref!.label));
    expect(verified.references[0].location).toBe("workspace:inbox/uploads/" + name);
    expect(store.getKV("synapse:file:" + verified.references[0].entityId)).toBe("inbox/uploads/" + name);
    expect(dotg.options("ibrim").find(x => x.location === ref!.location)?.unitId).toBe(ref?.unitId);
  });

  it("records verified owner relations but not inferred skill invocations or derivations", () => {
    const { dotg, store } = fixture();
    dotg.options("ibrim");
    const rows = store.db.prepare("SELECT relation FROM meta_links").all() as Array<{ relation: string }>;
    expect(rows.map(r => r.relation)).toContain("has-file");
    expect(rows.some(r => r.relation === "uses" || r.relation === "derived_from")).toBe(false);
    dotg.trackSavedFile("ibrim", "media/sample-video.mp4");
    dotg.trackSavedFile("ibrim", "media/sample-video.mp4");
    const updated = store.db.prepare("SELECT relation FROM meta_links ORDER BY relation").all() as Array<{ relation: string }>;
    expect(updated.map(r => r.relation)).toEqual(["created", "has-file"]);
  });

  it("resolves manually typed @ aliases deterministically, rejecting unknown or ambiguous names", () => {
    const { dotg, workspace, event } = fixture();
    const manual = dotg.prepare(event(undefined, "Use @ibrim with @sample-video.mp4"));
    expect(manual.references.map(x => x.kind)).toEqual(["bot", "video"]);
    expect(() => dotg.prepare(event(undefined, "Use @unknown-resource"))).toThrow("unavailable");
    const inbox = path.join(workspace("ibrim"), "inbox");
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, "sample-video.mp4"), "independent-media");
    expect(() => dotg.prepare(event(undefined, "Use @sample-video.mp4"))).toThrow("ambiguous");
    // Explicit picker Unit identity remains unambiguous.
    const selected = dotg.options("ibrim").find(x => x.location === "media/sample-video.mp4")!;
    expect(dotg.prepare(event([{ unitId: selected.unitId, label: selected.label }],
      "Use @sample-video.mp4")).references[0].location).toBe("workspace:media/sample-video.mp4");
  });

  it("does not invent projects or skills that are not installed", () => {
    const { dotg, event } = fixture();
    const items = dotg.options("ibrim");
    expect(items.some(x => x.kind === "project" || x.kind === "skill")).toBe(false);
    expect(() => dotg.prepare(event([{ unitId: "project1", label: "@project1" }], "Use @project1"))).toThrow();
  });

  it("keeps numbered card references local to the Session without renaming Library assets", () => {
    const { dir, store, synapse, dotg, workspace, session, event } = fixture();
    const library = new Library(store, dotg, path.join(dir, "library"), workspace);
    const a = store.ensureConversation("ibrim", "web", "console", "First work", "dm");
    const b = store.ensureConversation("ibrim", "web", "second", "Second work", "dm");
    const first = library.createAsset("ibrim", { name: "Original artwork", kind: "image" });
    const second = library.createAsset("ibrim", { name: "Another artwork", kind: "image" });
    session.attach("ibrim", a.id, { unitId: first.unitId, label: first.name });
    session.attach("ibrim", a.id, { unitId: second.unitId, label: second.name });
    session.attach("ibrim", b.id, { unitId: second.unitId, label: second.name });
    session.attach("ibrim", b.id, { unitId: first.unitId, label: first.name });

    expect(session.referenceLabel("ibrim", a.id, first.unitId)).toBe("@img-1");
    expect(session.referenceLabel("ibrim", b.id, first.unitId)).toBe("@img-2");
    expect(dotg.options("ibrim", "img-1", a.id).map(x => x.unitId)).toEqual([first.unitId]);
    expect(dotg.prepare(event(undefined, "Use @img-1"), a.id).unitIds).toEqual([first.unitId]);
    expect(dotg.prepare(event(undefined, "Use @img-1"), b.id).unitIds).toEqual([second.unitId]);
    expect(() => dotg.prepare(event([{ unitId: first.unitId, label: "@img-1" }], "Use @img-1"), b.id))
      .toThrow("stale work reference");
    expect(() => dotg.prepare(event(undefined, "Use @img-1"))).toThrow("unavailable work reference");
    expect(() => synapse.resolveAlias("bot:ibrim", "img-1", synapseActor("ibrim"))).toThrow("unavailable");
    expect(library.assetForUnit(first.unitId)?.name).toBe("Original artwork");

    store.archiveSegment(a.id, "previous", "manual", "new work", 2000);
    expect(() => session.resolveReference("ibrim", a.id, "img-1")).toThrow("unavailable");
    session.attach("ibrim", a.id, { unitId: second.unitId, label: second.name });
    expect(session.referenceLabel("ibrim", a.id, second.unitId)).toBe("@img-1");
  });

  it("rejects invalid mention writes atomically", () => {
    const { store } = fixture();
    const conv = store.ensureConversation("ibrim", "web", "console", "Console", "dm");
    expect(() => store.transaction(() => {
      const mid = store.addMessage(conv.id, "user", "@missing");
      store.graph.attachMessageRefs(mid, ["does-not-exist"]);
    })).toThrow("missing reference Unit");
    expect(store.listMessages(conv.id)).toHaveLength(0);
  });
});

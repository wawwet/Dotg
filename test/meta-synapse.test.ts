import { describe, expect, it } from "vitest";
import { Store } from "../src/store/db.js";
import { Meta } from "../src/meta/Meta.js";
import { createUnit } from "../src/meta/Unit.js";
import { createLink } from "../src/meta/Link.js";
import { createFacet } from "../src/meta/Facet.js";
import { Synapse } from "../src/synapse/Synapse.js";
import type { AccessContext } from "../src/meta/Policy.js";

const actor: AccessContext = { actorId: "owner", scopes: ["bot:one", "project:one"] };
const guest: AccessContext = { actorId: "guest", scopes: ["bot:one", "project:one"] };

function setup() {
  const store = new Store(":memory:");
  const meta = new Meta(store);
  const synapse = new Synapse(meta);
  const known = new Set(["ibrim", "cinecode", "image1", "scene1", "video1", "project1", "secret"]);
  synapse.registerProvider({
    owner: "dotg",
    exists: id => known.has(id),
    canRead: (who, id) => who === "owner" || id !== "secret",
    canWrite: who => who === "owner",
  });
  const add = (id: string, scope: string) =>
    synapse.registerResource(id, scope, { owner: "dotg", entityId: id, kind: id }, actor);
  return { store, meta, synapse, add };
}

describe("Meta consolidation and Synapse", () => {
  it("keeps canonical Dotg Store schema and compatibility exports", () => {
    const { store, meta } = setup();
    expect(meta.store).toBe(store);
    expect(meta.graph).toBe(store.graph);
    expect(store.db.prepare("SELECT name FROM sqlite_master WHERE name = 'bots'").get()).toBeDefined();
    expect(store.db.prepare("SELECT name FROM sqlite_master WHERE name = 'tasks'").get()).toBeDefined();
    store.close();
  });

  it("persists Units, named Links and indexed graph traversal on one connection", () => {
    const { store, meta, synapse, add } = setup();
    add("ibrim", "bot:one"); add("cinecode", "bot:one"); add("scene1", "project:one"); add("video1", "project:one");
    synapse.link("edge:uses", "ibrim", "cinecode", "uses", actor);
    synapse.link("edge:creates", "cinecode", "scene1", "created", actor);
    synapse.link("edge:produces", "scene1", "video1", "produces", actor);
    expect(synapse.resolve({ unitId: "ibrim", label: "@ibrim" }, actor).resource.entityId).toBe("ibrim");
    expect(synapse.context("ibrim", actor, { maxDepth: 3 }).units.map(x => x.id)).toEqual(["ibrim", "cinecode", "scene1", "video1"]);
    expect(synapse.impact("scene1", actor).map(x => x.unit.id)).toEqual(["scene1", "video1"]);
    expect(synapse.lineage("video1", actor).map(x => x.unit.id)).toContain("scene1");
    expect(meta.graph.link("edge:produces", actor)?.relation).toBe("produces");
    store.close();
  });

  it("reads every internal link but excludes links to inaccessible resources", () => {
    const { store, synapse, add } = setup();
    add("ibrim", "bot:one"); add("scene1", "bot:one"); add("secret", "bot:one");
    synapse.link("edge:one", "ibrim", "scene1", "references", actor);
    synapse.link("edge:two", "ibrim", "scene1", "uses", actor);
    synapse.link("edge:secret", "scene1", "secret", "references", actor);
    expect(synapse.linksAmong(["ibrim", "scene1"], guest).map(e => e.id))
      .toEqual(["edge:one", "edge:two"]);
    expect(() => synapse.linksAmong(["ibrim", "secret"], guest))
      .toThrow("unavailable");
    expect(() => synapse.linksAmong(["ibrim", "ibrim"], guest))
      .toThrow("invalid");
    expect(() => synapse.linksAmong(["ibrim", "scene1"], guest, 1))
      .toThrow("limit");
    store.close();
  });

  it("permits independent cross-scope references but does not leak hidden nodes or paths", () => {
    const { store, synapse, add } = setup();
    add("ibrim", "bot:one");
    add("secret", "project:one");
    add("video1", "project:one");
    synapse.link("edge:first", "ibrim", "secret", "references", actor);
    synapse.link("edge:second", "secret", "video1", "produces", actor);
    expect(synapse.context("ibrim", guest, { maxDepth: 4 }).units.map(x => x.id)).toEqual(["ibrim"]);
    expect(() => synapse.resolve({ unitId: "secret", label: "@secret" }, guest)).toThrow("unavailable");
    expect(() => synapse.registerResource("guest-resource", "bot:one", {owner:"dotg", entityId:"ibrim", kind:"bot"}, guest)).toThrow("not writable");
    store.close();
  });

  it("enforces duplicate links, containment cycles, revisions, and disconnected deletion", () => {
    const { store, meta } = setup();
    meta.graph.createUnit(createUnit("a", "bot:one"), actor);
    meta.graph.createUnit(createUnit("b", "bot:one"), actor);
    meta.graph.createLink(createLink("contains:1", "a", "b", "contains"), actor);
    expect(() => meta.graph.createLink(createLink("contains:2", "b", "a", "contains"), actor)).toThrow("cycle");
    expect(() => meta.graph.createLink(createLink("contains:other", "a", "b", "contains"), actor)).toThrow();
    expect(() => meta.graph.deleteUnit("a", 0, actor)).toThrow("attached");
    meta.graph.deleteLink("contains:1", actor);
    meta.graph.deleteUnit("a", 0, actor);
    expect(meta.graph.unit("a", actor)).toBeUndefined();
    store.close();
  });


  it("resolves durable aliases only when unique and authorized", () => {
    const { store, synapse, add } = setup();
    add("scene1", "project:one");
    add("image1", "project:one");
    add("secret", "project:one");
    synapse.alias("project:one", "scene", "scene1", actor);
    expect(synapse.resolveAlias("project:one", "scene", guest).unitId).toBe("scene1");
    synapse.alias("project:one", "scene", "secret", actor);
    expect(synapse.resolveAlias("project:one", "scene", guest).unitId).toBe("scene1");
    synapse.alias("project:one", "scene", "image1", actor);
    expect(() => synapse.resolveAlias("project:one", "scene", guest)).toThrow("ambiguous");
    expect(() => synapse.resolveAlias("project:one", "not-found", guest)).toThrow("unavailable");
    store.close();
  });

  it("rejects duplicate resource identity even under a different graph Unit ID", () => {
    const { store, synapse, add } = setup();
    add("ibrim", "bot:one");
    expect(() => synapse.registerResource("another-id", "bot:one",
      { owner: "dotg", entityId: "ibrim", kind: "bot" }, actor)).toThrow();
    store.close();
  });

  it("keeps access scopes verified for both endpoints", () => {
    const { store, meta } = setup();
    meta.graph.createUnit(createUnit("a", "bot:one"), actor);
    meta.graph.createUnit(createUnit("b", "project:one"), actor);
    meta.graph.createLink(createLink("links", "a", "b", "references"), actor);
    const onlyOne: AccessContext = { actorId: "guest", scopes: ["bot:one"] };
    expect(meta.graph.link("links", onlyOne)).toBeUndefined();
    expect(meta.graph.traverse("a", onlyOne, { maxDepth: 3 }).map(x => x.unit.id)).toEqual(["a"]);
    store.close();
  });
});

it("connects exact creative ports through Synapse and preserves canonical lineage", () => {
  const { store, meta, synapse, add } = setup();
  add("image1", "bot:one");
  add("scene1", "bot:one");
  add("video1", "bot:one");
  const configure = (id: string, inputs: Record<string, { type: string }>, outputs: Record<string, { type: string }>) => {
    const unit = meta.graph.unit(id, actor)!;
    meta.graph.updateUnit({
      ...unit,
      revision: unit.revision + 1,
      facets: { ...unit.facets, "graph-ports": createFacet(1, { inputs, outputs }) }
    }, unit.revision, actor);
  };
  configure("image1", { reference: { type: "image" } }, { image: { type: "image" } });
  configure("scene1", { start: { type: "image" }, end: { type: "image" } }, { image: { type: "image" } });
  configure("video1", {}, { video: { type: "video" } });
  const ref = (unitId: string) => ({ unitId, label: "@" + unitId });
  const first = synapse.connect("port:start", ref("image1"), "image", ref("scene1"), "start", actor);
  expect(first).toMatchObject({ from: "image1", to: "scene1", sourceHandle: "image", targetHandle: "start" });
  expect(synapse.connect("port:duplicate", ref("image1"), "image", ref("scene1"), "start", actor).id).toBe(first.id);
  synapse.connect("port:end", ref("image1"), "image", ref("scene1"), "end", actor);
  expect(synapse.linksAmong(["image1", "scene1"], actor)).toHaveLength(2);
  expect(synapse.impact("image1", actor).map(match => match.unit.id)).toContain("scene1");
  expect(synapse.lineage("scene1", actor).map(match => match.unit.id)).toContain("image1");
  expect(() => synapse.connect("port:bad", ref("video1"), "video", ref("scene1"), "start", actor)).toThrow(/incompatible/);
  expect(() => synapse.connect("port:cycle", ref("scene1"), "image", ref("image1"), "reference", actor)).toThrow(/cyclic/);
  expect(() => synapse.connect("port:guest", ref("image1"), "image", ref("scene1"), "end", guest)).toThrow(/not authorized/);
  store.close();
});

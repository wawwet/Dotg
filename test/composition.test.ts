import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { expect, it } from "vitest";
import { defineComposition } from "../src/composition/index.js";
import { LibraryTools } from "../src/composition/library/index.js";
import { Library } from "../src/library/Library.js";
import { Meta } from "../src/meta/Meta.js";
import { Store } from "../src/meta/Store.js";
import { Session } from "../src/session/session.js";
import { workIdentity } from "../src/session/resources.js";
import { projectWork } from "../src/session/projection.js";
import { UserSkills } from "../src/skills/service.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { libraryRoutes } from "../web/src/routes/library.js";
import type { WebContext } from "../web/src/http.js";

const text = { id: "prompt", type: "text" };
const video = { id: "video", type: "video" };
const endpoint = (element: string, port: string) => ({ element, port });
const source = {
  version: 1,
  elements: [
    { id: "brief", kind: "text", source: { type: "literal", value: "Sunrise" }, outputs: [text] },
    { id: "generator", kind: "tool", source: { type: "capability", id: "media:generate_video" },
      inputs: [text, { id: "image", type: "image" }], outputs: [video] },
  ],
  relations: [{ from: "brief", to: "generator", role: "prompt" }],
  bindings: [{ from: endpoint("brief", "prompt"), to: endpoint("generator", "prompt") }],
  inputs: [{ id: "image", type: "image", endpoint: endpoint("generator", "image") }],
  outputs: [{ ...video, endpoint: endpoint("generator", "video") }],
};
const nested = (unitId: string, imageId: string) => ({
  version: 1,
  elements: [
    { id: "image", kind: "image", source: { type: "resource", id: imageId }, outputs: [{ id: "image", type: "image" }] },
    { id: "recipe", kind: "composition", source: { type: "composition", id: unitId },
      inputs: [{ id: "image", type: "image" }], outputs: [video] },
  ],
  relations: [],
  bindings: [{ from: endpoint("image", "image"), to: endpoint("recipe", "image") }],
  inputs: [],
  outputs: [{ ...video, endpoint: endpoint("recipe", "video") }],
});

it("distinguishes roles from dataflow; rejects undeclared, incompatible and multiply-bound ports", () => {
  const parsed = defineComposition(source);
  expect(parsed.relations[0].role).toBe("prompt");
  expect(Object.isFrozen(parsed.elements[0])).toBe(true);
  expect(() => defineComposition({ ...source, inputs: [{ ...text, endpoint: endpoint("generator", "prompt") }] }))
    .toThrow("multiple bindings");
  expect(() => defineComposition({ ...source, outputs: [{ ...video, type: "text", endpoint: endpoint("generator", "video") }] }))
    .toThrow("incompatible interface");
  expect(() => defineComposition({ ...source, outputs: [{ ...video, endpoint: endpoint("missing", "video") }] }))
    .toThrow("unknown endpoint");
  expect(() => defineComposition({ ...source, elements: [source.elements[0], source.elements[0]] }))
    .toThrow("duplicate");
  const node = { id: "loop", kind: "task", source: { type: "capability", id: "example:task" },
    inputs: [text], outputs: [text] };
  expect(() => defineComposition({ version: 1, elements: [node], relations: [], inputs: [], outputs: [],
    bindings: [{ from: endpoint("loop", "prompt"), to: endpoint("loop", "prompt") }] }))
    .toThrow("cyclic bindings");
});

it("shares the same saved recipe across agent and project views, with canonical references and work admission", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "dotg-composition-"));
  const store = new Store(":memory:");
  try {
    store.createBot({ id: "one", name: "One" });
    store.createBot({ id: "two", name: "Two" });
    const workspace = (id: string) => path.join(root, "workspaces", id);
    const synapse = new Synapse(new Meta(store));
    const owner = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
    const library = new Library(store, owner, path.join(root, "library"), workspace);
    const session = new Session(store, synapse);
    const tools = new LibraryTools(library);
    const conv = store.ensureConversation("two", "web", "project", "Project").id;
    const work = session.current("two", conv).id;

    const route = libraryRoutes({ app: { library, session, store } } as unknown as WebContext);
    const url = new URL("http://localhost/amb/api/library/assets?bot=one");
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({
      name: "Video recipe", kind: "composition", composition: source,
    }))]), { headers: { "content-type": "application/json" } }) as unknown as IncomingMessage;
    let serialized = "", status = 0;
    const response = {
      writeHead(code: number) { status = code; return this; },
      end(body: string) { serialized = body; return this; },
    } as unknown as ServerResponse;
    await route(req, response, url, ["library", "assets"], "/library/assets", "POST");
    expect(status).toBe(201);
    const recipe = library.getAsset(JSON.parse(serialized).item.id)!;
    const image = library.createAsset("two", { name: "Storyboard", kind: "image" });
    const definition = { name: "Project", kind: "composition", composition: nested(recipe.unitId, image.unitId) };
    expect(tools.asset("two", recipe.id)?.composition).toEqual(source);
    expect(() => tools.createComponent(session, "two", conv, work, definition)).toThrow("unavailable work dependency");
    for (const item of [recipe, image])
      session.attach("two", conv, { unitId: item.unitId, label: item.name });
    const result = tools.createComponent(session, "two", conv, work, definition);
    expect(result.dependencyUnitIds).toEqual(expect.arrayContaining([recipe.unitId, image.unitId]));
    expect(result.composition?.elements[1].source).toEqual({ type: "composition", id: recipe.unitId });
    expect(result.composition?.elements).toHaveLength(2); // no copy of the recipe internals
    expect(result.ports?.outputs).toEqual([video]);
    const projection = projectWork(workIdentity(session, library, "two", conv, work, "Project"));
    expect(projection.graph.nodes.find(n => n.resource?.unitId === result.unitId)?.resource?.composition)
      .toEqual(result.composition);
    expect(projection.graph.nodes.find(n => n.resource?.unitId === recipe.unitId)?.resource?.composition)
      .toEqual(source);

    const wrong = nested(recipe.unitId, image.unitId);
    wrong.elements[1].outputs = [{ id: "other", type: "video" }];
    wrong.outputs[0].endpoint.port = "other";
    expect(() => library.createAsset("two", { ...definition, composition: wrong })).toThrow("interface does not match");
    mkdirSync(path.join(workspace("two"), "media"), { recursive: true });
    writeFileSync(path.join(workspace("two"), "media", "private.png"), "private");
    const secret = library.index("media/private.png", "two")!;
    expect(() => library.createAsset("two", { ...definition, composition: nested(recipe.unitId, secret.unitId) }))
      .toThrow("not shareable");
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

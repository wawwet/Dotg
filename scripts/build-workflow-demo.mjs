/** Explicit, public, detached demo built from the creative resource projection.
 * No production workspace is scanned; the normal Workflow remains empty.
 * The fixture scene is never imported or executed by this build.
 */
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The web build already owns a TypeScript compiler. Compile just the runtime
// dependency closure of the existing owner projection modules into a temporary ESM
// directory. No source analyzer is involved.
async function withProjection(root, ts, use) {
  const temp = mkdtempSync(join(tmpdir(), "dotg-workflow-demo-"));
  try {
    writeFileSync(join(temp, "package.json"), '{"type":"module"}');
    symlinkSync(join(root, "web"), join(temp, "web"), "junction");
    const emitted = new Set();
    function emit(name) {
      if (emitted.has(name))
        return;
      if (!name.startsWith("src/") || name.includes("..") || !name.endsWith(".ts"))
        throw Error("Demo: invalid projection dependency " + name);
      emitted.add(name);
      const input = join(root, name);
      const source = readFileSync(input, "utf8");
      const result = ts.transpileModule(source, {
        fileName: input,
        reportDiagnostics: true,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext
        }
      });
      const errors = (result.diagnostics ?? []).filter(d =>
        d.category === ts.DiagnosticCategory.Error
      );
      if (errors.length)
        throw Error("Demo: projection transpile failed: " + name);
      const target = join(temp, name.replace(/\.ts$/, ".js"));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, result.outputText);
      for (const item of ts.preProcessFile(result.outputText, true, true).importedFiles) {
        if (!item.fileName.startsWith("."))
          continue;
        if (!item.fileName.endsWith(".js"))
          throw Error("Demo: unsupported projection module " + item.fileName);
        const dependency = relative(root, resolve(dirname(input), item.fileName))
          .split("\\").join("/").replace(/\.js$/, ".ts");
        emit(dependency);
      }
    }
    const names = [
      "src/codraw/core/source.ts",
      "src/session/projection.ts"
    ];
    names.forEach(emit);
    const modules = await Promise.all(names.map(name =>
      import(pathToFileURL(join(temp, name.replace(/\.ts$/, ".js"))).href)
    ));
    return await use(...modules);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export async function stageWorkflowDemo(root, workflowDir, pageDir, ts) {
  const demoRoot = join(root, "src", "codraw", "demo");
  const read = name => readFileSync(join(demoRoot, name), "utf8");
  const manifest = JSON.parse(read("manifest.json"));
  const mediaDir = join(workflowDir, "demo");
  const sceneDir = join(mediaDir, "scene");
  const files = manifest.files.map(path => ({
    path,
    content: read(path)
  }));
  const assetIds = manifest.assets.map(asset => asset.unitId);

  const view = await withProjection(root, ts, ({ normalizeBundle, sourceDigest }, { projectWorkflow }) => {
    const bundle = normalizeBundle(manifest.composition, manifest.runtime, {
      entry: manifest.entry,
      files,
      dependencies: manifest.dependencies,
      parameters: manifest.parameters,
      capabilities: manifest.capabilities,
      assets: assetIds
    }, {
      asset: id => assetIds.includes(id)
    });

    // These deterministic identifiers describe only this public fixture.
    // No Meta records or canonical relationships are synthesized.
    const frameUnitId = "r:" + sourceDigest("codraw/demo/frame").slice(0, 40);
    const sourceUnitId = "r:" + sourceDigest("codraw/demo/source").slice(0, 40);
    const sourceRevision = sourceDigest(JSON.stringify(bundle.source));
    const resources = manifest.assets.map(asset => ({
      unitId: asset.unitId,
      label: asset.name,
      kind: asset.kind,
      preview: { assetId: asset.assetId, kind: asset.kind }
    }));
    const references = [
      { unitId: frameUnitId, label: manifest.title, kind: "scene" },
      { unitId: sourceUnitId, label: "Source revision", kind: "source" },
      ...resources
    ];
    const result = projectWorkflow({
      definition: bundle.definition,
      source: bundle.source,
      sourceHtml: bundle.sourceHtml,
      sourceRevision,
      sourceUnitId
    }, {
      title: manifest.title + " (read-only)",
      frameUnitId,
      references: references.map(item => ({
        unitId: item.unitId,
        label: item.label,
        resource: {
          owner: "library",
          entityId: item.unitId,
          kind: item.kind
        }
      })),
      resources: [
        { unitId: frameUnitId, revision: 0, owner: "library", kind: "scene", implementation: "code" },
        ...resources.map(({ unitId, kind, preview }) => ({
          unitId,
          revision: 0,
          owner: "library",
          kind,
          implementation: "asset",
          preview,
          ports: { inputs: [], outputs: [{ id: "result", type: kind }] }
        }))
      ],
      links: []
    });

    if (result.graph.files.length || result.graph.nodes.length !== assetIds.length + 1)
      throw Error("Demo: unexpected code graph or element count");
    for (const id of assetIds) {
      if (!result.graph.links.some(link =>
        link.k === "source-asset" && link.b === "n:ref:" + id
      ))
        throw Error("Demo: missing declared composition input " + id);
    }
    return result;
  });

  mkdirSync(sceneDir, { recursive: true });
  mkdirSync(pageDir, { recursive: true });
  for (const file of files)
    copyFileSync(join(demoRoot, file.path), join(sceneDir, file.path));
  for (const asset of manifest.assets) {
    const bytes = Buffer.from(read(asset.file + ".base64").trim(), "base64");
    if (!bytes.length)
      throw Error("Demo: missing media bytes");
    writeFileSync(join(mediaDir, asset.file), bytes);
  }

  const data = JSON.stringify({
    graph: view.graph,
    frameUnitId: view.frameUnitId,
    sourceRevision: view.sourceRevision,
    entry: view.entry,
    assets: view.assets,
    parameters: view.parameters,
    values: view.values,
    diagnostics: view.diagnostics,
    truncated: view.truncated
  }).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

  const shell = readFileSync(join(workflowDir, "index.html"), "utf8");
  const marker = '<script type="module" src="/amb/static/workflow/surface/index.js"></script>';
  if (shell.split(marker).length !== 2)
    throw Error("Demo: Workflow entry changed");
  const page = shell.replace(marker, () =>
    '<script id="workflow-export-data" data-demo="true" type="application/json">' +
    data + '</script>\n' + marker
  ).replace("<title>Workflow · Dotg</title>", "<title>Codraw demo · Workflow</title>");
  writeFileSync(join(pageDir, "index.html"), page);
  writeFileSync(join(mediaDir, "workflow.json"), JSON.stringify(view, null, 2));
  console.log(
    "Codraw demo:", view.sourceMembers.length, "source members retained,",
    view.graph.nodes.length, "creative elements,",
    view.graph.links.length, "relationships"
  );
  return view;
}

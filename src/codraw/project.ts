/**
 * Codraw production-project owner adapter. No second project database/graph:
 * project identity is a Library asset, files are in the owning bot workspace,
 * and the current work scope is the existing Session/Synapse graph.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Library } from "../library/Library.js";
import type { Asset } from "../library/Asset.js";
import type { Session } from "../session/session.js";
import { codrawKit } from "../skills/codraw.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { Formation } from "../formation/formation.js";
import type { JsonValue } from "../meta/Contract.js";
import { creative } from "./scene.js";
import { processMedia } from "./media.js";

export interface CodrawProject {
  readonly project: Asset;
  readonly sourceUnitId: string;
  readonly stateUnitId: string;
  readonly path: string;
  readonly mode: "quick" | "film";
  readonly sessionId: string;
}

export interface CreateCodrawProject {
  readonly botId: string;
  readonly conversationId: string;
  readonly title: string;
  readonly mode: "quick" | "film";
}

/** Existing project owner context; no additional store or registration. */
export interface CodrawOwner {
  readonly session: Session;
  readonly library: Library;
  readonly workspace: (botId: string) => string;
  readonly kit: () => string;
  allocate(botId: string, conversationId: string): {
    scope: ReturnType<Session["current"]>;
    ownedRoot: string;
    relative: string;
    target: string;
  };
}

type Scaffold = { mode: string; source: string; state: string; created: string[] };
const execFileAsync = promisify(execFile);

/** A thin adapter around the original Python kit's Dotg-only scaffold mode. */
export class CodrawProjects {
  constructor(
    private readonly session: Session,
    private readonly library: Library,
    private readonly workspace: (botId: string) => string,
    private readonly kit: () => string = () => codrawKit(),
  ) {}

  async create(input: CreateCodrawProject): Promise<CodrawProject> {
    const { botId, conversationId, mode } = input;
    const title = input.title?.trim();
    if (!title || title.length > 160 || [...title].some(c => c.charCodeAt(0) < 32))
      throw new Error("Codraw: invalid title");
    if (mode !== "quick" && mode !== "film") throw new Error("Codraw: invalid production mode");

    const { scope, ownedRoot, relative, target } = this.allocate(botId, conversationId);

    const script = path.join(this.kit(), "scripts", "init_film.py");
    if (!fs.statSync(script).isFile()) throw new Error("Codraw: missing project initializer");
    const args = [script, target, "--dotg", "--workspace", ownedRoot, "--title", title,
      ...(mode === "quick" ? ["--quick"] : [])];

    // Python only scaffolds the original film templates. It does NOT persist
    // identity, manage a session, authorize access, or run an agent.
    let result: Scaffold;
    let ran = false;
    try {
      let output: string | undefined;
      for (const interpreter of (process.platform === "win32" ? ["py", "python"] : ["python3", "python"])) {
        try {
          const run = await execFileAsync(interpreter, args, {
            cwd: ownedRoot, timeout: 30_000, maxBuffer: 1024 * 1024,
            encoding: "utf8", windowsHide: true,
          });
          output = String(run.stdout);
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
      }
      if (!output) throw new Error("Codraw: Python 3 is required for project initialization");
      result = JSON.parse(output) as Scaffold;
      if (result.mode !== mode ||
        result.source !== (mode === "quick" ? "film.html" : "engine/scene.html") ||
        result.state !== "STATE.md" || !Array.isArray(result.created)) {
        throw new Error("Codraw: invalid initializer output");
      }
      ran = true;
    } catch (error) {
      // This path is a freshly generated UUID inside the verified bot workspace;
      // never remove the parent, the workspace, or any previously existing film.
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      throw error;
    }

    // Register only owner-backed actual files, then create one declarative
    // Library scene asset referencing their canonical Synapse identity.
    // Once indexing begins, preserve files even if a database call fails.
    if (!ran) throw new Error("Codraw: incomplete initialization");
    const sourcePath = relative + "/" + result.source;
    const statePath = relative + "/" + result.state;
    const source = this.library.index(botId, sourcePath);
    const state = this.library.index(botId, statePath);
    if (!source || !state) throw new Error("Codraw: production files could not be indexed");
    const project = this.library.createAsset(botId, {
      name: title, kind: "scene",
      properties: { engine: "codraw", mode, projectPath: relative,
        sourcePath, statePath },
      sourceUnitId: source.unitId,
    });
    this.session.attach(botId, conversationId, { unitId: project.unitId, label: title });
    this.session.attach(botId, conversationId, { unitId: source.unitId, label: result.source });
    this.session.attach(botId, conversationId, { unitId: state.unitId, label: result.state });

    // The project belongs to Library and is attached to the canonical Session.
    // It does not create a second spatial placement or board graph.
    return Object.freeze({
      project, sourceUnitId: source.unitId, stateUnitId: state.unitId,
      path: relative, mode, sessionId: scope.id,
    });
  }
  /** Shared allocator; creative scenes do not scaffold an unrelated film. */
  private allocate(botId: string, conversationId: string) {
    // Conversation must actually belong to this bot. DSH session IDs and
    // caller-supplied work scope IDs are not trusted as authorization tokens.
    const scope = this.session.current(botId, conversationId);
    const workspace = this.workspace(botId);
    fs.mkdirSync(workspace, { recursive: true, mode: 0o700 });
    const ownedRoot = fs.realpathSync(workspace);
    const relative = path.posix.join("codraw", scope.id.slice(2), randomUUID());
    const parent = path.join(ownedRoot, "codraw", scope.id.slice(2));
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    const actualParent = fs.realpathSync(parent);
    if (!actualParent.startsWith(ownedRoot + path.sep))
      throw new Error("Codraw: unsafe project parent");
    const target = path.join(actualParent, path.basename(relative));
    if (fs.existsSync(target)) throw new Error("Codraw: project already exists");
    return { scope, ownedRoot, relative, target };
  }

  private get owner(): CodrawOwner {
    return { session: this.session, library: this.library, workspace: this.workspace,
      kit: this.kit, allocate: (botId, conversationId) => this.allocate(botId, conversationId) };
  }

  creative(botId: string, conversationId: string, request: FramerRequest,
    formation: Formation, validate: (input: unknown) => void) {
    return creative(this.owner, botId, conversationId, request, formation, validate);
  }

  media(botId: string, conversationId: string, operation: "measure" | "beats" | "mix" | "master",
    params: Readonly<Record<string, JsonValue>>, python: string) {
    return processMedia(this.owner, botId, conversationId, operation, params, python);
  }
}

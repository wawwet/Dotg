/**
 * 机器人之间发消息（PRD 2026-11-15 R5–R12）的存储：件（handoffs）和两人对话（pair_messages）。只由 CollabService 写（collab/service.ts）。
 * B 干活本身是 B 名下的一个后台任务（tasks.handoff_id 指回这件），名额、预算、时间上限、审批、重启恢复都走任务那一套。
 */
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

/** 排队 → 处理中 → 等你 → 已回消息 →（A 核对）完成；另有停下、作废 */
export type HandoffState = "queued" | "working" | "waiting" | "replied" | "done" | "stopped" | "dropped";
/** 停下 / 作废的原因 */
export type HandoffStop = "" | "timeout" | "budget" | "error" | "user" | "signout" | "deleted" | "expired" | "model" | "off";

export interface HandoffRow {
  id: string;
  /** A：发消息的机器人；B：收到、去干活的 */
  fromBot: string;
  toBot: string;
  pairKey: string;
  /** 你和 A 的主对话（应用里的单聊） */
  conversationId: string;
  /** B 名下的后台任务 */
  taskId: string;
  /** do：去做；ask：只问不做 */
  kind: "do" | "ask";
  title: string;
  /** A 发给 B 的全文（要做什么、要点、文件、做完的标准） */
  message: string;
  criteria: string;
  state: HandoffState;
  stopReason: HandoffStop;
  /** 出错时的原因（给两人对话里那行灰字） */
  error: string;
  redos: number;
  redoLimit: number;
  /** 这件事的花费、时长上限（发起时的设置；说「继续」再给一份） */
  budgetUsd: number;
  capMs: number;
  /** B 最近一次回的消息（结果说明）和文件（已复制进 A 的工作区，相对 A 的工作区） */
  replyText: string;
  replyFiles: string[];
  /** A 核对汇总后回复你的那条消息（「收到 {B} 的消息」挂在它上面） */
  doneMessageId: number;
  /** 这件事的花费（B 的任务估算的） */
  spentUsd: number;
  /** 发起那天（本机时区，每天上限按它算） */
  day: string;
  createdAt: number;
  startedAt: number;
  repliedAt: number;
  endedAt: number;
  updatedAt: number;
}

export interface PairMessage {
  id: number;
  pairKey: string;
  handoffId: string;
  /** 谁说的（机器人 id）；灰字是空 */
  from: string;
  /** message：A 或 B 的消息；note：居中的一行灰字（text 是 JSON：{ code, params }）；steps：B 的处理过程（摘要 + run） */
  kind: "message" | "note" | "steps";
  text: string;
  files: string[];
  runId: string;
  at: number;
}

export interface WorkspaceRow {
  readonly id: string;
  readonly ownerId: string;
  readonly createdAt: number;
}

export interface WorkspaceEventRow {
  readonly sequence: number;
  readonly at: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS handoffs (
  id TEXT PRIMARY KEY, from_bot TEXT NOT NULL, to_bot TEXT NOT NULL, pair_key TEXT NOT NULL,
  conversation_id TEXT NOT NULL, task_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'do',
  title TEXT NOT NULL, message TEXT NOT NULL, criteria TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL, stop_reason TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
  redos INTEGER NOT NULL DEFAULT 0, redo_limit INTEGER NOT NULL DEFAULT 2,
  budget_usd REAL NOT NULL DEFAULT 1, cap_ms INTEGER NOT NULL DEFAULT 14400000,
  reply_text TEXT NOT NULL DEFAULT '', reply_files TEXT NOT NULL DEFAULT '[]', done_message_id INTEGER NOT NULL DEFAULT 0,
  spent_usd REAL NOT NULL DEFAULT 0, day TEXT NOT NULL,
  created_at INTEGER NOT NULL, started_at INTEGER NOT NULL DEFAULT 0, replied_at INTEGER NOT NULL DEFAULT 0,
  ended_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS handoffs_conv ON handoffs(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS handoffs_pair ON handoffs(pair_key, created_at);
CREATE INDEX IF NOT EXISTS handoffs_to ON handoffs(to_bot, state);
CREATE INDEX IF NOT EXISTS handoffs_day ON handoffs(day);
CREATE TABLE IF NOT EXISTS pair_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, pair_key TEXT NOT NULL, handoff_id TEXT NOT NULL DEFAULT '',
  from_bot TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]',
  run_id TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pair_messages_pair ON pair_messages(pair_key, id);
CREATE TABLE IF NOT EXISTS collab_workspaces (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS collab_workspaces_by_owner ON collab_workspaces(owner_id, created_at, id);
CREATE TABLE IF NOT EXISTS collab_workspace_members (
  workspace_id TEXT NOT NULL, actor_id TEXT NOT NULL,
  PRIMARY KEY (workspace_id, actor_id)
);
CREATE TABLE IF NOT EXISTS collab_workspace_sessions (
  workspace_id TEXT NOT NULL, bot_id TEXT NOT NULL, work_id TEXT NOT NULL,
  PRIMARY KEY (bot_id, work_id)
);
CREATE INDEX IF NOT EXISTS collab_sessions_by_workspace
  ON collab_workspace_sessions(workspace_id, bot_id);
CREATE TABLE IF NOT EXISTS collab_workspace_resources (
  workspace_id TEXT NOT NULL, unit_id TEXT NOT NULL,
  PRIMARY KEY (workspace_id, unit_id)
);
CREATE INDEX IF NOT EXISTS collab_workspaces_by_unit
  ON collab_workspace_resources(unit_id, workspace_id);
CREATE TABLE IF NOT EXISTS collab_workspace_events (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS collab_workspace_events_by_sequence
  ON collab_workspace_events(workspace_id, sequence);

`;

const COLS: Record<string, string> = {
  taskId: "task_id",
  title: "title",
  message: "message",
  state: "state",
  stopReason: "stop_reason",
  error: "error",
  redos: "redos",
  redoLimit: "redo_limit",
  budgetUsd: "budget_usd",
  capMs: "cap_ms",
  replyText: "reply_text",
  replyFiles: "reply_files",
  doneMessageId: "done_message_id",
  spentUsd: "spent_usd",
  startedAt: "started_at",
  repliedAt: "replied_at",
  endedAt: "ended_at",
  updatedAt: "updated_at",
};

/** 一对机器人的键：两个 id 排好序（谁发给谁都是同一个两人对话） */
export const pairKeyOf = (a: string, b: string) => [a, b].sort().join("|");

const strings = (v: unknown): string[] => {
  try {
    const x = JSON.parse(String(v ?? "[]"));
    return Array.isArray(x) ? x.map(String) : [];
  } catch {
    return [];
  }
};

export class CollabStore {
  constructor(private db: DatabaseSync) {
    db.exec(SCHEMA);
  }

  /** Install only after the canonical Meta graph tables exist. Writes and their
   * invalidations share the same SQLite transaction, including direct owner edits. */
  installWorkspaceEvents(): void {
    const clock = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
    const fromResource = (id: string) => `
      INSERT INTO collab_workspace_events(workspace_id, at)
      SELECT workspace_id, ${clock} FROM collab_workspace_resources WHERE unit_id = ${id};
    `;
    const fromLink = (condition: string) => `
      INSERT INTO collab_workspace_events(workspace_id, at)
      SELECT DISTINCT workspace_id, ${clock} FROM collab_workspace_resources WHERE ${condition};
    `;
    this.db.exec(`
      CREATE TRIGGER IF NOT EXISTS collab_workspace_unit_update AFTER UPDATE ON meta_units
      WHEN OLD.revision <> NEW.revision
      BEGIN ${fromResource("NEW.id")} END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_unit_delete AFTER DELETE ON meta_units
      BEGIN
        DELETE FROM collab_workspace_resources WHERE unit_id = OLD.id;
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_link_insert AFTER INSERT ON meta_links
      BEGIN ${fromLink("unit_id IN (NEW.from_id, NEW.to_id)")} END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_link_update AFTER UPDATE ON meta_links
      BEGIN ${fromLink("unit_id IN (OLD.from_id, OLD.to_id, NEW.from_id, NEW.to_id)")} END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_link_delete AFTER DELETE ON meta_links
      BEGIN ${fromLink("unit_id IN (OLD.from_id, OLD.to_id)")} END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_member_add AFTER INSERT ON collab_workspace_members
      BEGIN
        INSERT INTO collab_workspace_events(workspace_id, at) VALUES (NEW.workspace_id, ${clock});
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_member_remove AFTER DELETE ON collab_workspace_members
      BEGIN
        INSERT INTO collab_workspace_events(workspace_id, at) VALUES (OLD.workspace_id, ${clock});
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_unbind_member AFTER DELETE ON collab_workspace_members
      WHEN OLD.actor_id LIKE 'bot:%'
      BEGIN
        DELETE FROM collab_workspace_sessions
          WHERE workspace_id = OLD.workspace_id AND bot_id = substr(OLD.actor_id, 5);
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_remove_bot AFTER DELETE ON bots
      BEGIN
        DELETE FROM collab_workspace_members WHERE actor_id = 'bot:' || OLD.id;
        DELETE FROM collab_workspace_sessions WHERE bot_id = OLD.id;
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_resource_attach AFTER INSERT ON collab_workspace_resources
      BEGIN
        INSERT INTO collab_workspace_events(workspace_id, at) VALUES (NEW.workspace_id, ${clock});
      END;
      CREATE TRIGGER IF NOT EXISTS collab_workspace_resource_detach AFTER DELETE ON collab_workspace_resources
      BEGIN
        INSERT INTO collab_workspace_events(workspace_id, at) VALUES (OLD.workspace_id, ${clock});
      END;
    `);
  }

  createWorkspace(id: string, ownerId: string, createdAt: number): WorkspaceRow {
    this.db.prepare("INSERT INTO collab_workspaces(id, owner_id, created_at) VALUES (?, ?, ?)")
      .run(id, ownerId, createdAt);
    return { id, ownerId, createdAt };
  }

  workspace(id: string): WorkspaceRow | undefined {
    const row = this.db.prepare("SELECT owner_id, created_at FROM collab_workspaces WHERE id = ?").get(id);
    return row ? { id, ownerId: String(row.owner_id), createdAt: Number(row.created_at) } : undefined;
  }

  ownedWorkspaces(ownerId: string): WorkspaceRow[] {
    return this.db.prepare("SELECT id, created_at FROM collab_workspaces WHERE owner_id = ? ORDER BY created_at, id")
      .all(ownerId).map(row => ({ id: String(row.id), ownerId, createdAt: Number(row.created_at) }));
  }

  workspaceMembers(id: string): string[] {
    return this.db.prepare("SELECT actor_id FROM collab_workspace_members WHERE workspace_id = ? ORDER BY actor_id")
      .all(id).map(row => String(row.actor_id));
  }

  workspaceHasMember(id: string, actorId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM collab_workspace_members WHERE workspace_id = ? AND actor_id = ?")
      .get(id, actorId);
  }

  setWorkspaceMember(id: string, actorId: string, present: boolean): void {
    this.db.prepare(present
      ? "INSERT OR IGNORE INTO collab_workspace_members(workspace_id, actor_id) VALUES (?, ?)"
      : "DELETE FROM collab_workspace_members WHERE workspace_id = ? AND actor_id = ?").run(id, actorId);
  }

  setWorkspaceSession(id: string, botId: string, workId: string, present: boolean): void {
    this.db.prepare(present
      ? `INSERT INTO collab_workspace_sessions(workspace_id, bot_id, work_id) VALUES (?, ?, ?)
         ON CONFLICT (bot_id, work_id) DO UPDATE SET workspace_id = excluded.workspace_id`
      : "DELETE FROM collab_workspace_sessions WHERE workspace_id = ? AND bot_id = ? AND work_id = ?")
      .run(id, botId, workId);
  }

  workspaceForSession(botId: string, workId: string): string | undefined {
    const row = this.db.prepare("SELECT workspace_id FROM collab_workspace_sessions WHERE bot_id = ? AND work_id = ?")
      .get(botId, workId);
    return row ? String(row.workspace_id) : undefined;
  }

  setWorkspaceResource(id: string, unitId: string, present: boolean): void {
    this.db.prepare(present
      ? "INSERT OR IGNORE INTO collab_workspace_resources(workspace_id, unit_id) VALUES (?, ?)"
      : "DELETE FROM collab_workspace_resources WHERE workspace_id = ? AND unit_id = ?").run(id, unitId);
  }

  workspaceResources(id: string, limit = -1): string[] {
    return this.db.prepare("SELECT unit_id FROM collab_workspace_resources WHERE workspace_id = ? ORDER BY unit_id LIMIT ?")
      .all(id, limit).map(row => String(row.unit_id));
  }

  workspaceEvents(id: string, after: number, limit: number): WorkspaceEventRow[] {
    return this.db.prepare(`SELECT sequence, at FROM collab_workspace_events
      WHERE workspace_id = ? AND sequence > ? ORDER BY sequence LIMIT ?`)
      .all(id, after, limit).map(row => ({ sequence: Number(row.sequence), at: Number(row.at) }));
  }

  private toHandoff(r: Row): HandoffRow {
    return {
      id: String(r.id),
      fromBot: String(r.from_bot),
      toBot: String(r.to_bot),
      pairKey: String(r.pair_key),
      conversationId: String(r.conversation_id),
      taskId: String(r.task_id),
      kind: String(r.kind) === "ask" ? "ask" : "do",
      title: String(r.title),
      message: String(r.message),
      criteria: String(r.criteria),
      state: String(r.state) as HandoffState,
      stopReason: String(r.stop_reason) as HandoffStop,
      error: String(r.error),
      redos: Number(r.redos),
      redoLimit: Number(r.redo_limit),
      budgetUsd: Number(r.budget_usd),
      capMs: Number(r.cap_ms),
      replyText: String(r.reply_text),
      replyFiles: strings(r.reply_files),
      doneMessageId: Number(r.done_message_id),
      spentUsd: Number(r.spent_usd),
      day: String(r.day),
      createdAt: Number(r.created_at),
      startedAt: Number(r.started_at),
      repliedAt: Number(r.replied_at),
      endedAt: Number(r.ended_at),
      updatedAt: Number(r.updated_at),
    };
  }

  insert(h: Pick<HandoffRow, "id" | "fromBot" | "toBot" | "conversationId" | "kind" | "title" | "message" | "criteria" | "redoLimit" | "budgetUsd" | "capMs" | "day" | "createdAt">): HandoffRow {
    this.db
      .prepare(
        `INSERT INTO handoffs(id, from_bot, to_bot, pair_key, conversation_id, kind, title, message, criteria, state, redo_limit, budget_usd, cap_ms, day, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
      )
      .run(h.id, h.fromBot, h.toBot, pairKeyOf(h.fromBot, h.toBot), h.conversationId, h.kind, h.title, h.message, h.criteria, h.redoLimit, h.budgetUsd, h.capMs, h.day, h.createdAt, h.createdAt);
    return this.get(h.id)!;
  }

  get(id: string): HandoffRow | undefined {
    const r = this.db.prepare("SELECT * FROM handoffs WHERE id = ?").get(id) as Row | undefined;
    return r ? this.toHandoff(r) : undefined;
  }

  byTask(taskId: string): HandoffRow | undefined {
    if (!taskId) return undefined;
    const r = this.db.prepare("SELECT * FROM handoffs WHERE task_id = ?").get(taskId) as Row | undefined;
    return r ? this.toHandoff(r) : undefined;
  }

  update(id: string, patch: Partial<Omit<HandoffRow, "id" | "fromBot" | "toBot" | "pairKey" | "conversationId" | "kind" | "day" | "createdAt" | "criteria">>): void {
    const keys = Object.keys(patch).filter((k) => COLS[k]);
    if (!keys.length) return;
    const vals = keys.map((k) => {
      const v = (patch as Record<string, unknown>)[k];
      return Array.isArray(v) ? JSON.stringify(v) : (v as string | number);
    });
    this.db.prepare(`UPDATE handoffs SET ${keys.map((k) => `${COLS[k]} = ?`).join(", ")} WHERE id = ?`).run(...vals, id);
  }

  list(o: { conversationId?: string; fromBot?: string; toBot?: string; pairKey?: string; states?: HandoffState[]; day?: string; limit?: number } = {}): HandoffRow[] {
    const where: string[] = [];
    const args: Array<string | number> = [];
    if (o.conversationId) (where.push("conversation_id = ?"), args.push(o.conversationId));
    if (o.fromBot) (where.push("from_bot = ?"), args.push(o.fromBot));
    if (o.toBot) (where.push("to_bot = ?"), args.push(o.toBot));
    if (o.pairKey) (where.push("pair_key = ?"), args.push(o.pairKey));
    if (o.day) (where.push("day = ?"), args.push(o.day));
    if (o.states?.length) (where.push(`state IN (${o.states.map(() => "?").join(",")})`), args.push(...o.states));
    const sql = `SELECT * FROM handoffs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ${Math.max(1, Math.min(1000, o.limit ?? 200))}`;
    return (this.db.prepare(sql).all(...args) as Row[]).map((r) => this.toHandoff(r));
  }

  /** 某天（本机时区）发起了几件 */
  countDay(day: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM handoffs WHERE day = ?").get(day) as Row).n);
  }

  // ---------- 两人对话 ----------

  addMessage(m: Omit<PairMessage, "id" | "files" | "runId"> & { files?: string[]; runId?: string }): number {
    const r = this.db
      .prepare("INSERT INTO pair_messages(pair_key, handoff_id, from_bot, kind, text, files, run_id, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
      .run(m.pairKey, m.handoffId, m.from, m.kind, m.text, JSON.stringify(m.files ?? []), m.runId ?? "", m.at);
    return Number(r.lastInsertRowid);
  }

  messages(pairKey: string, limit = 500): PairMessage[] {
    const rows = this.db.prepare("SELECT * FROM (SELECT * FROM pair_messages WHERE pair_key = ? ORDER BY id DESC LIMIT ?) ORDER BY id").all(pairKey, limit) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      pairKey: String(r.pair_key),
      handoffId: String(r.handoff_id),
      from: String(r.from_bot),
      kind: String(r.kind) as PairMessage["kind"],
      text: String(r.text),
      files: strings(r.files),
      runId: String(r.run_id),
      at: Number(r.at),
    }));
  }

  /** 每对机器人：最近一条消息和累计花费（设置 › 机器人协作的列表） */
  pairs(): Array<{ pairKey: string; lastAt: number; spentUsd: number; open: number }> {
    const rows = this.db
      .prepare(
        `SELECT p.pair_key AS pair_key, MAX(p.at) AS last_at,
          (SELECT COALESCE(SUM(spent_usd), 0) FROM handoffs h WHERE h.pair_key = p.pair_key) AS spent,
          (SELECT COUNT(*) FROM handoffs h WHERE h.pair_key = p.pair_key AND h.state IN ('queued','working','waiting','replied')) AS open
         FROM pair_messages p GROUP BY p.pair_key ORDER BY last_at DESC`,
      )
      .all() as Row[];
    return rows.map((r) => ({ pairKey: String(r.pair_key), lastAt: Number(r.last_at), spentUsd: Number(r.spent), open: Number(r.open) }));
  }

  lastMessage(pairKey: string): PairMessage | undefined {
    return this.messages(pairKey, 1).at(-1);
  }

  /** 删除机器人时，和它有关的两人对话一起删除 */
  dropBot(botId: string): void {
    const keys = (this.db.prepare("SELECT DISTINCT pair_key FROM pair_messages").all() as Row[]).map((r) => String(r.pair_key)).filter((k) => k.split("|").includes(botId));
    for (const k of keys) this.db.prepare("DELETE FROM pair_messages WHERE pair_key = ?").run(k);
    this.db.prepare("DELETE FROM handoffs WHERE from_bot = ? OR to_bot = ?").run(botId, botId);
  }
}

import type { Store } from "./meta/Store.js";
import { SessionHistory } from "./session-history.js";
import { sessionWorkId } from "./session-identity.js";

export interface WorkBinding {
  readonly botId: string;
  readonly workId: string;
  readonly sourceConversationId: string;
  readonly conversationId: string;
  readonly originalRuntimeId?: string;
}
const key = (id: string) => "saved-work-binding:" + id;

/** Host-owned routing metadata. Never inferred from a client-provided runtime ID. */
export function readWorkBinding(store: Store, conversationId: string): WorkBinding | undefined {
  const raw = store.getKV(key(conversationId));
  if (!raw) {
    const conversation = store.getConversation(conversationId);
    if (conversation?.channel === "web" && conversation.peerId.startsWith("saved:")) throw new Error("Missing saved-work binding");
    return undefined;
  }
  const value = JSON.parse(raw) as WorkBinding;
  if (!value || typeof value !== "object" || typeof value.botId !== "string" || typeof value.workId !== "string" ||
      typeof value.sourceConversationId !== "string" || typeof value.originalRuntimeId !== "string" || !value.originalRuntimeId) throw new Error("Invalid saved-work metadata");
  const conversation = store.getConversation(conversationId);
  if (!conversation || conversation.botId !== value.botId || value.conversationId !== conversationId ||
      conversation.channel !== "web" || conversation.peerId !== "saved:" + value.workId ||
      store.lastManualSegment(conversationId)) throw new Error("Invalid saved-work binding");
  const source = new SessionHistory(store).resolve(value.botId, value.sourceConversationId, value.workId);
  if (source.current || !source.historyAvailable || archivedRuntime(store, value.sourceConversationId, value.workId) !== value.originalRuntimeId) throw new Error("Saved-work source is unavailable");

  return Object.freeze(value);
}

/** Execution checks are separate from structural history/resource checks. */
export function workBinding(store: Store, conversationId: string): WorkBinding | undefined {
  const value = readWorkBinding(store, conversationId);
  if (!value) return undefined;
  assertBackgroundState(store, value.sourceConversationId, value.originalRuntimeId || "");
  const mapped = store.getAgentSession(conversationId);
  if (mapped && mapped !== value.originalRuntimeId && mapped !== store.getKV("saved-work-runtime-lineage:" + conversationId)) throw new Error("Saved-work runtime lineage changed");
  if (!mapped) {
    const raw = store.getKV("saved-work-rotation:" + conversationId);
    const rotation = raw ? JSON.parse(raw) : null;
    const segment = rotation ? store.db.prepare("SELECT session_id, reason FROM agent_segments WHERE id = ? AND conversation_id = ?").get(rotation.segmentId, conversationId) as { session_id: string; reason: string } | undefined : undefined;
    if (!rotation || rotation.workId !== value.workId || !segment || segment.reason === "manual" || segment.session_id !== rotation.fromRuntime) throw new Error("Saved-work runtime mapping is missing");
  }
  return value;
}

/** A saved work gets its own execution lane. The source console is never switched. */
export function continueWork(store: Store, botId: string, sourceConversationId: string, workId: string): WorkBinding {
  const history = new SessionHistory(store);
  const source = history.resolve(botId, sourceConversationId, workId);
  const original = store.getConversation(sourceConversationId)!;
  if (!source.historyAvailable || original.channel !== "web" || original.kind !== "dm") {
    throw new Error("This session cannot yet be continued safely");
  }
  if (source.current) return Object.freeze({ botId, workId, sourceConversationId, conversationId: sourceConversationId });
  const conversationId = `${botId}:web:saved:${workId}`;
  const existing = workBinding(store, conversationId);
  if (existing) {
    if (existing.workId !== workId || existing.sourceConversationId !== sourceConversationId) throw new Error("Saved-work binding collision");
    return existing;
  }
  // The next manual boundary archived the final runtime of precisely this work.
  const row = { session_id: archivedRuntime(store, sourceConversationId, workId) };
  if (!row?.session_id || store.conversationForSession(row.session_id)) throw new Error("Original work runtime is unavailable or already owned");
  // Existing runtime-associated state cannot be retargeted by opening a view.
  // Until exact membership is proven, refuse this work without touching that state.
  assertBackgroundState(store, sourceConversationId, row.session_id);
  const runtimeId = row.session_id;
  const binding = Object.freeze({ botId, workId, sourceConversationId, conversationId, originalRuntimeId: runtimeId });
  store.transaction(() => {
    if (store.getConversation(conversationId)) throw new Error("Saved-work conversation collision");
    const conversation = store.ensureConversation(botId, "web", "saved:" + workId, source.title);
    store.setConversationModel(conversation.id, original.model);
    store.setAgentSession(conversationId, botId, runtimeId);
    store.setKV(key(conversationId), JSON.stringify(binding));
  });
  return binding;
}

/** Context for compaction only. Original message identities remain original. */
export function recentWorkMessages(store: Store, conversationId: string, limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error("Invalid work context limit");
  const binding = workBinding(store, conversationId);
  if (!binding) return store.messagesAfter(conversationId, 0, limit);
  const scope = new SessionHistory(store).resolve(binding.botId, binding.sourceConversationId, binding.workId);
  const rows = store.db.prepare(`SELECT id FROM messages WHERE
    ((conversation_id = ? AND id > ? AND id <= ?) OR conversation_id = ?)
    AND role IN ('user', 'assistant') ORDER BY id DESC LIMIT ?`)
    .all(binding.sourceConversationId, scope.afterMessageId, scope.throughMessageId, conversationId, limit) as { id: number }[];
  return rows.reverse().map(row => store.getMessage(row.id)!);
}

function assertBackgroundState(store: Store, sourceConversationId: string, runtimeId: string): void {
  const pending = store.db.prepare("SELECT 1 FROM approvals WHERE conversation_id = ? AND session_id = ? AND status = 'pending' LIMIT 1").get(sourceConversationId, runtimeId);
  const tasks = store.db.prepare("SELECT 1 FROM tasks WHERE conversation_id = ? LIMIT 1").get(sourceConversationId);
  const rules = store.db.prepare("SELECT 1 FROM rules WHERE conversation_id = ? LIMIT 1").get(sourceConversationId);
  const outbox = store.db.prepare("SELECT 1 FROM outbox WHERE conversation_id = ? AND status NOT IN ('sent', 'failed', 'expired', 'canceled') LIMIT 1").get(sourceConversationId);
  if (pending || tasks || rules || outbox) throw new Error("This work has existing background state that needs exact membership recovery before continuation");
}

function archivedRuntime(store: Store, sourceConversationId: string, workId: string): string | undefined {
  const boundaries = store.db.prepare("SELECT session_id FROM agent_segments WHERE conversation_id = ? AND reason = 'manual' ORDER BY id").all(sourceConversationId) as { session_id: string }[];
  const index = workId === sessionWorkId(sourceConversationId, "initial") ? 0
    : boundaries.findIndex(item => sessionWorkId(sourceConversationId, "manual:" + item.session_id) === workId) + 1;
  return index > 0 || workId === sessionWorkId(sourceConversationId, "initial") ? boundaries[index]?.session_id : undefined;
}


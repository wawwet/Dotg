import { readWorkBinding } from "./continuation.js";
import type { Store, Message } from "../meta/Store.js";
import { sessionWorkId } from "./identity.js";

export interface SavedSession {
  readonly id: string;
  readonly botId: string;
  readonly conversationId: string;
  readonly title: string;
  readonly channel: string;
  readonly current: boolean;
  /** Time (ms) of the newest message inside this session's scope; the conversation's own update time when the scope has none or its bounds are uncertain. */
  readonly updatedAt: number;
  /** Exact exclusive lower / inclusive upper message-ID bounds, never timestamps. */
  readonly afterMessageId: number | null;
  readonly throughMessageId: number | null;
  readonly historyAvailable: boolean;
  readonly historyUnavailableReason?: "group-timeline" | "legacy-boundary";
}
interface Point { conversationId: string; segmentId: number }
type Row = Record<string, unknown>;
const size = (n: number): number => {
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) throw new Error("Session history: invalid page size");
  return n;
};

/**
 * Read-only saved-work discovery over the canonical Store, not a second session engine.
 * It intentionally cannot activate or resume work. Callers must not treat a resolved
 * descriptor as a runtime selection. That needs immutable request/event routing first.
 */
export class SessionHistory {
  constructor(private readonly store: Store) {}

  private owner(botId: string, conversationId?: string): void {
    if (!this.store.getBot(botId) || (conversationId !== undefined &&
        this.store.getConversation(conversationId)?.botId !== botId)) {
      throw new Error("Session history: unavailable scope");
    }
  }

  /** Keyset pagination includes empty scopes and has no hidden 200-conversation cap. */
  list(botId: string, options: { limit?: number; after?: Point; order?: "recent" } = {}): {
    sessions: readonly SavedSession[]; next: Readonly<Point> | null;
  } {
    this.owner(botId);
    const limit = size(options.limit ?? 50);
    const after = options.after;
    const recent = options.order === "recent";
    if (recent && after) throw new Error("Session history: recent order has no cursor");
    if (after && (typeof after.conversationId !== "string" || after.conversationId.length > 1000 ||
        !Number.isSafeInteger(after.segmentId) || after.segmentId < 0)) throw new Error("Session history: invalid cursor");
    if (after) this.owner(botId, after.conversationId);
    const rows = this.store.db.prepare(`WITH boundaries AS (
      SELECT c.id AS conversation_id, 0 AS segment_id, NULL AS runtime_id,
        0 AS cutoff FROM conversations c WHERE c.bot_id = ?
        AND NOT (c.channel = 'web' AND c.peer_id LIKE 'saved:%')
      UNION ALL
      SELECT s.conversation_id, s.id, s.session_id, s.after_message_id
        FROM agent_segments s JOIN conversations c ON c.id = s.conversation_id
        WHERE c.bot_id = ? AND s.reason = 'manual'
        AND NOT (c.channel = 'web' AND c.peer_id LIKE 'saved:%')
    ), scopes AS (
      SELECT *, LEAD(cutoff) OVER (PARTITION BY conversation_id ORDER BY segment_id) AS upper_cutoff,
        LEAD(segment_id) OVER (PARTITION BY conversation_id ORDER BY segment_id) AS next_segment
      FROM boundaries
    ) SELECT s.*, c.title, c.channel, c.kind, c.peer_id, COALESCE((SELECT MAX(m.created_at) FROM messages m
        WHERE m.conversation_id = s.conversation_id AND s.cutoff IS NOT NULL AND m.id > s.cutoff
        AND (s.next_segment IS NULL OR (s.upper_cutoff IS NOT NULL AND m.id <= s.upper_cutoff))), c.updated_at) AS updated_at
      FROM scopes s JOIN conversations c ON c.id = s.conversation_id
      WHERE (s.conversation_id > ? OR (s.conversation_id = ? AND s.segment_id > ?))
      ORDER BY ${recent ? "updated_at DESC, s.conversation_id, s.segment_id" : "s.conversation_id, s.segment_id"} LIMIT ?`).all(
        botId, botId, after?.conversationId ?? "", after?.conversationId ?? "", after?.segmentId ?? -1, limit + 1,
      ) as Row[];
    const visible = rows.slice(0, limit);
    const sessions = visible.map(row => this.descriptor(botId, row));
    const last = visible.at(-1);
    return {
      sessions: Object.freeze(sessions),
      next: !recent && rows.length > limit && last ? Object.freeze({
        conversationId: String(last.conversation_id), segmentId: Number(last.segment_id),
      }) : null,
    };
  }

  private descriptor(botId: string, row: Row): SavedSession {
    const conversationId = String(row.conversation_id);
    const boundary = Number(row.segment_id) === 0 ? "initial" : "manual:" + String(row.runtime_id);
    const current = row.next_segment === null;
    const group = row.kind === "group" || (row.channel === "web" && String(row.peer_id).startsWith("group:"));
    const lower = row.cutoff === null ? null : Number(row.cutoff);
    const upper = current ? null : row.upper_cutoff === null ? null : Number(row.upper_cutoff);
    const first = !group && lower !== null && (current || upper !== null) ? this.store.db.prepare(`SELECT content FROM messages
      WHERE conversation_id = ? AND role = 'user' AND id > ? AND (? IS NULL OR id <= ?) ORDER BY id LIMIT 1`)
      .get(conversationId, lower, upper, upper) as { content: string } | undefined : undefined;
    return Object.freeze({
      id: sessionWorkId(conversationId, boundary), botId, conversationId,
      title: first?.content.trim().replace(/\s+/g, " ").slice(0, 100) || String(row.title), channel: String(row.channel), current,
      updatedAt: Number(row.updated_at),
      afterMessageId: lower, throughMessageId: upper,
      historyAvailable: !group && lower !== null && (current || (upper !== null && upper >= lower)),
      ...(group ? { historyUnavailableReason: "group-timeline" as const }
        : lower === null || (!current && (upper === null || upper < lower))
          ? { historyUnavailableReason: "legacy-boundary" as const } : {}),
    });
  }

  /** Resolve through the real owner and canonical boundary, never a client-supplied runtime ID. */
  resolve(botId: string, conversationId: string, id: string): SavedSession {
    this.owner(botId, conversationId);
    // Read all canonical manual boundaries; resolution has no list-page cap.
    const rows = this.store.db.prepare(`SELECT 0 AS segment_id, NULL AS runtime_id, 0 AS cutoff
      UNION ALL SELECT id, session_id, after_message_id FROM agent_segments
      WHERE conversation_id = ? AND reason = 'manual' ORDER BY segment_id`).all(conversationId) as Row[];
    const conversation = this.store.getConversation(conversationId)!;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const next = rows[i + 1];
      const cutoff = row.cutoff === null ? null : Number(row.cutoff);
      const upperCutoff = next?.cutoff === undefined || next.cutoff === null ? null : Number(next.cutoff);
      // Same rule as list(): newest message inside the scope, else the conversation's update time.
      const newest = cutoff === null ? null : (this.store.db.prepare(`SELECT MAX(created_at) AS t FROM messages
        WHERE conversation_id = ? AND id > ? AND (? = 1 OR (? IS NOT NULL AND id <= ?))`).get(
        conversationId, cutoff, next === undefined ? 1 : 0, upperCutoff, upperCutoff) as { t: number | null }).t;
      const entry = this.descriptor(botId, {
        ...row, conversation_id: conversationId, title: conversation.title, channel: conversation.channel,
        kind: conversation.kind, peer_id: conversation.peerId, updated_at: newest ?? conversation.updatedAt,
        next_segment: next?.segment_id ?? null, upper_cutoff: next?.cutoff ?? null,
      });
      if (entry.id === id) return entry;
    }
    throw new Error("Session history: unavailable session");
  }

  /**
   * Snapshot-bounded history page. An uncertain legacy boundary fails explicitly:
   * it must not silently mix adjacent work or claim that old work can be resumed.
   */
  messages(botId: string, conversationId: string, id: string, options: {
    limit?: number; afterMessageId?: number; snapshotMessageId?: number;
  } = {}): { messages: readonly Message[]; nextMessageId: number | null; snapshotMessageId: number } {
    const scope = this.resolve(botId, conversationId, id);
    if (!scope.historyAvailable) throw new Error(scope.historyUnavailableReason === "group-timeline"
      ? "Session history: scoped group timeline is not supported"
      : "Session history: legacy boundary requires migration");
    const limit = size(options.limit ?? 50);
    const lower = scope.afterMessageId!;
    const laneId = `${botId}:web:saved:${id}`;
    const binding = readWorkBinding(this.store, laneId);
    const lane = binding?.sourceConversationId === conversationId && binding.workId === id ? laneId : "";
    const sourceMax = scope.throughMessageId ?? Number((this.store.db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE conversation_id = ?")
      .get(conversationId) as Row).id);
    const laneMax = lane ? Number((this.store.db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE conversation_id = ?")
      .get(lane) as Row).id) : 0;
    const ceiling = Math.max(sourceMax, laneMax);
    const snapshot = options.snapshotMessageId ?? ceiling;
    const after = options.afterMessageId ?? lower;
    if (!Number.isSafeInteger(snapshot) || snapshot < lower || snapshot > ceiling ||
        !Number.isSafeInteger(after) || after < lower || after > snapshot) throw new Error("Session history: invalid message cursor");
    const rows = this.store.db.prepare(`SELECT id FROM messages WHERE
      ((conversation_id = ? AND id > ? AND id <= ?) OR conversation_id = ?)
      AND id > ? AND id <= ? AND role IN ('user', 'assistant') ORDER BY id LIMIT ?`)
      .all(conversationId, lower, sourceMax, lane, after, snapshot, limit + 1) as Row[];
    const messages = rows.slice(0, limit).map(row => this.store.getMessage(Number(row.id))!);
    return {
      messages: Object.freeze(messages),
      nextMessageId: rows.length > limit ? messages.at(-1)!.id : null,
      snapshotMessageId: snapshot,
    };
  }
}


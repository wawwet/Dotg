import type { Store } from "./meta/Store.js";
import { sessionWorkId } from "./session-identity.js";
import { workBinding } from "./work-continuation.js";

/** A request owns this snapshot, never a mutable UI selection or runtime pointer. */
export interface WorkExecution {
  readonly botId: string;
  readonly conversationId: string;
  readonly workId: string;
  readonly runtimeSessionId: string | undefined;
}

export class StaleWorkExecution extends Error {
  constructor() { super("This work changed while the request was waiting. Open it again before continuing."); }
}

/** Do not silently create a new context when the original runtime cannot be resumed. */
export class ResumeFailed extends Error {}

export function captureWork(store: Store, botId: string, conversationId: string, expectedWorkId?: string): WorkExecution {
  const conv = store.getConversation(conversationId);
  if (!store.getBot(botId) || !conv || conv.botId !== botId) throw new Error("Session execution: unavailable scope");
  const manual = store.lastManualSegment(conversationId);
  let binding;
  try { binding = workBinding(store, conversationId); }
  catch (error) { throw new ResumeFailed((error as Error).message); }
  const workId = binding?.workId ?? sessionWorkId(conversationId, manual ? "manual:" + manual : "initial");
  if (expectedWorkId !== undefined && expectedWorkId !== workId) throw new StaleWorkExecution();
  return Object.freeze({ botId, conversationId, workId, runtimeSessionId: store.getAgentSession(conversationId) });
}

export function assertWork(store: Store, execution: WorkExecution): void {
  const current = captureWork(store, execution.botId, execution.conversationId, execution.workId);
  if (current.runtimeSessionId !== execution.runtimeSessionId) throw new StaleWorkExecution();
}

interface RuntimeSession { readonly id: string }
export interface WorkHarness<S extends RuntimeSession> {
  session(id?: string): S;
  resumeSession(id: string): Promise<S>;
}

/**
 * The process may take seconds to start or resume. Validate both sides of each
 * await, and only publish a new runtime if the exact captured work still owns it.
 * No caller can use this function to activate an archived work or swap a pointer.
 */
export async function openWorkRuntime<S extends RuntimeSession>(
  store: Store, execution: WorkExecution, harness: WorkHarness<S>, opened: Set<string>,
): Promise<S> {
  assertWork(store, execution);
  const stored = execution.runtimeSessionId;
  if (stored && opened.has(stored)) {
    const session = harness.session(stored);
    if (session.id !== stored) throw new ResumeFailed("The runtime returned a different work context");
    if (workBinding(store, execution.conversationId)) store.setKV("saved-work-runtime-lineage:" + execution.conversationId, stored);
    return session;
  }
  if (stored) {
    let resumed: S;
    try { resumed = await harness.resumeSession(stored); }
    catch { throw new ResumeFailed("The original work runtime could not be resumed. Its history and resources have been kept. No replacement runtime was created."); }
    assertWork(store, execution);
    if (resumed.id !== stored) throw new ResumeFailed("The runtime returned a different work context. No replacement runtime was accepted.");
    opened.add(stored);
    if (workBinding(store, execution.conversationId)) store.setKV("saved-work-runtime-lineage:" + execution.conversationId, stored);
    return resumed;
  }
  const continuation = workBinding(store, execution.conversationId);
  const created = harness.session();
  assertWork(store, execution);
  store.setAgentSession(execution.conversationId, execution.botId, created.id);
  if (continuation) {
    store.setKV("saved-work-runtime-lineage:" + execution.conversationId, created.id);
    store.deleteKV("saved-work-rotation:" + execution.conversationId);
  }
  opened.add(created.id);
  return created;
}


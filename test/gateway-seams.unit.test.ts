import { describe, it, expect, afterEach } from "vitest";
import { getSetting, setSettingsSource } from "../gateway/settings.js";
import {
  InMemoryQuotaStore,
  setQuotaStore,
  getQuotaStore,
} from "../gateway/services/provider-quota.js";
import type { ProviderQuotaStateRow, ProviderQuotaObservation } from "../gateway/types.js";
import {
  recordLogEntry,
  recordConsoleLine,
  queryLogs,
  clearLogs,
  resetServerLogsForTest,
  ringSnapshot,
  currentMaxId,
  clampLimit,
  RING_CAPACITY,
  MAX_MESSAGE_LENGTH,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MIN_LIMIT,
} from "../gateway/utils/server-logs.js";

function stateRow(over: Partial<ProviderQuotaStateRow> = {}): ProviderQuotaStateRow {
  return {
    platform: "openrouter",
    keyId: 1,
    quotaPoolKey: "pool-a",
    metric: "requests",
    limit: 100,
    remaining: 40,
    resetAt: null,
    resetStrategy: "provider_reported",
    source: "header",
    confidence: 0.9,
    notes: null,
    observedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function obsRow(over: Partial<ProviderQuotaObservation> = {}): ProviderQuotaObservation {
  return {
    ...stateRow(over),
    id: over.id ?? "obs-1",
    statusCode: null,
    retryAfterMs: null,
    providerAccountId: null,
    modelId: null,
    endpoint: null,
    rawJson: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

afterEach(() => {
  setSettingsSource(null);
  setQuotaStore(null);
  resetServerLogsForTest();
  delete process.env.SEAM_TEST_TOGGLE;
});

describe("settings seam fallback order", () => {
  it("returns undefined with no source and no env", () => {
    expect(getSetting("seam_test_toggle")).toBeUndefined();
  });

  it("falls back to the UPPER_SNAKE_CASE environment variable", () => {
    process.env.SEAM_TEST_TOGGLE = "true";
    expect(getSetting("seam_test_toggle")).toBe("true");
  });

  it("treats a blank environment variable as undefined", () => {
    process.env.SEAM_TEST_TOGGLE = "   ";
    expect(getSetting("seam_test_toggle")).toBeUndefined();
  });

  it("prefers a registered source over the environment", () => {
    process.env.SEAM_TEST_TOGGLE = "env-value";
    setSettingsSource({ get: (key) => (key === "seam_test_toggle" ? "source-value" : undefined) });
    expect(getSetting("seam_test_toggle")).toBe("source-value");
  });

  it("falls through to env when the source returns undefined", () => {
    process.env.SEAM_TEST_TOGGLE = "env-value";
    setSettingsSource({ get: () => undefined });
    expect(getSetting("seam_test_toggle")).toBe("env-value");
  });

  it("setSettingsSource(null) clears the source", () => {
    setSettingsSource({ get: () => "source-value" });
    setSettingsSource(null);
    expect(getSetting("seam_test_toggle")).toBeUndefined();
  });
});

describe("InMemoryQuotaStore recording semantics", () => {
  it("inserts new state rows and filters by platform", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow());
    store.upsertState(stateRow({ platform: "groq" }));
    expect(store.stateRows()).toHaveLength(2);
    expect(store.stateRows("groq")).toHaveLength(1);
    expect(store.stateRows("groq")[0]!.platform).toBe("groq");
  });

  it("a limit-only probe never regresses a recorded balance", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow({ remaining: 40, observedAt: "2026-01-02T00:00:00.000Z" }));
    store.upsertState(stateRow({ remaining: null, observedAt: "2026-01-03T00:00:00.000Z" }));
    expect(store.stateRows()[0]!.remaining).toBe(40);
  });

  it("accepts a fresher balance and rejects a stale one", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow({ remaining: 40, observedAt: "2026-01-02T00:00:00.000Z" }));
    store.upsertState(stateRow({ remaining: 10, observedAt: "2026-01-03T00:00:00.000Z" }));
    expect(store.stateRows()[0]!.remaining).toBe(10);
    store.upsertState(stateRow({ remaining: 99, observedAt: "2026-01-01T00:00:00.000Z" }));
    expect(store.stateRows()[0]!.remaining).toBe(10);
  });

  it("backfills a balance once a probe with remaining arrives", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow({ remaining: null, observedAt: "2026-01-02T00:00:00.000Z" }));
    store.upsertState(stateRow({ remaining: 5, observedAt: "2026-01-01T00:00:00.000Z" }));
    // existing.remaining is null, so the first real balance wins even if older
    expect(store.stateRows()[0]!.remaining).toBe(5);
  });

  it("compares ISO and SQLite-UTC timestamps on one scale", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow({ remaining: 40, observedAt: "2026-01-02 00:00:00" }));
    store.upsertState(stateRow({ remaining: 10, observedAt: "2026-01-02T00:00:00.000Z" }));
    expect(store.stateRows()[0]!.remaining).toBe(10);
  });

  it("latestObservation returns the newest matching tuple or null", () => {
    const store = new InMemoryQuotaStore();
    expect(store.latestObservation("openrouter", 1, "pool-a", "requests")).toBeNull();
    store.appendObservation(obsRow({ id: "old", observedAt: "2026-01-01T00:00:00.000Z" }));
    store.appendObservation(obsRow({ id: "new", observedAt: "2026-01-02T00:00:00.000Z" }));
    store.appendObservation(obsRow({ id: "other", quotaPoolKey: "pool-b" }));
    expect(store.latestObservation("openrouter", 1, "pool-a", "requests")!.id).toBe("new");
    expect(store.latestObservation("openrouter", 1, "pool-b", "requests")!.id).toBe("other");
    expect(store.latestObservation("groq", 1, "pool-a", "requests")).toBeNull();
  });

  it("sheds the oldest observations past the 10k log cap", () => {
    const store = new InMemoryQuotaStore();
    store.appendObservation(obsRow({ id: "first", quotaPoolKey: "pool-first" }));
    for (let i = 0; i < 10_001; i++) {
      store.appendObservation(obsRow({ id: `filler-${i}` }));
    }
    expect(store.latestObservation("openrouter", 1, "pool-first", "requests")).toBeNull();
    expect(store.latestObservation("openrouter", 1, "pool-a", "requests")!.id).toBe("filler-10000");
  });

  it("setQuotaStore(null) swaps in a fresh empty store", () => {
    const store = new InMemoryQuotaStore();
    store.upsertState(stateRow());
    setQuotaStore(store);
    expect(getQuotaStore().stateRows()).toHaveLength(1);
    setQuotaStore(null);
    expect(getQuotaStore()).not.toBe(store);
    expect(getQuotaStore().stateRows()).toHaveLength(0);
  });
});

describe("server log ring", () => {
  it("assigns increasing ids and rejects empty messages", () => {
    const a = recordLogEntry({ level: "info", message: "first" });
    const b = recordLogEntry({ level: "warn", message: "second" });
    expect(a!.id).toBe(1);
    expect(b!.id).toBe(2);
    expect(recordLogEntry({ level: "info", message: "   " })).toBeNull();
    expect(ringSnapshot()).toHaveLength(2);
  });

  it("filters /api/logs and /api/ping noise at ingest", () => {
    expect(recordConsoleLine as unknown).toBeTypeOf("function");
    recordConsoleLine("info", ["GET /api/logs?limit=200"]);
    recordConsoleLine("info", ["HEAD /api/ping"]);
    recordConsoleLine("info", ["GET /api/health"]);
    const messages = ringSnapshot().map((e) => e.message);
    expect(messages).toEqual(["GET /api/health"]);
  });

  it("caps message length at MAX_MESSAGE_LENGTH", () => {
    const entry = recordLogEntry({ level: "info", message: "x".repeat(MAX_MESSAGE_LENGTH + 500) })!;
    expect(entry.message.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
  });

  it("holds at most RING_CAPACITY entries, dropping oldest", () => {
    for (let i = 0; i < RING_CAPACITY + 5; i++) {
      recordLogEntry({ level: "info", message: `entry-${i}` });
    }
    expect(ringSnapshot()).toHaveLength(RING_CAPACITY);
    expect(ringSnapshot()[0]!.message).toBe("entry-5");
  });

  it("queryLogs filters by level, text, and cursor, newest-bounded by limit", () => {
    recordLogEntry({ level: "info", message: "alpha apple" });
    recordLogEntry({ level: "error", message: "beta apple" });
    recordLogEntry({ level: "info", message: "gamma banana" });
    expect(queryLogs({ levels: ["info"] }).map((e) => e.message)).toEqual(["alpha apple", "gamma banana"]);
    expect(queryLogs({ q: "APPLE" }).map((e) => e.message)).toEqual(["alpha apple", "beta apple"]);
    const first = ringSnapshot()[0]!;
    expect(queryLogs({ sinceId: first.id }).map((e) => e.message)).toEqual(["beta apple", "gamma banana"]);
    expect(queryLogs({ limit: 1 }).map((e) => e.message)).toEqual(["gamma banana"]);
  });

  it("clearLogs empties the ring but keeps the id counter moving", () => {
    recordLogEntry({ level: "info", message: "before" });
    const maxBefore = currentMaxId();
    clearLogs();
    expect(ringSnapshot()).toHaveLength(0);
    const after = recordLogEntry({ level: "info", message: "after" })!;
    expect(after.id).toBe(maxBefore + 1);
  });

  it("resetServerLogsForTest drops entries and the counter", () => {
    recordLogEntry({ level: "info", message: "x" });
    resetServerLogsForTest();
    expect(ringSnapshot()).toHaveLength(0);
    expect(currentMaxId()).toBe(0);
    expect(recordLogEntry({ level: "info", message: "y" })!.id).toBe(1);
  });

  it("clampLimit enforces default, floor, and ceiling", () => {
    expect(clampLimit(undefined)).toBe(DEFAULT_LIMIT);
    expect(clampLimit(0)).toBe(MIN_LIMIT);
    expect(clampLimit(99999)).toBe(MAX_LIMIT);
  });
});

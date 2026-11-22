import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import { getSetting, setSettingsSource } from "../gateway/settings.js";
import {
  parseQuotaObservationsFromResponse,
  recordQuotaObservation,
  recordQuotaObservationsFromResponse,
  getKeyQuotaHeadroom,
  getQuotaStateForKeys,
  setQuotaStore,
  inferQuotaPoolKey,
} from "../gateway/services/provider-quota.js";
import { validateToolArguments, isToolArgumentValidationEnabled } from "../gateway/utils/tool-validate.js";
import { redactSecrets, installLogRedaction } from "../gateway/utils/log-redaction.js";
import { ringSnapshot, resetServerLogsForTest } from "../gateway/utils/server-logs.js";
import { describeAbort, proxyFetch } from "../gateway/utils/proxy.js";
import { maskKey } from "../gateway/utils/crypto.js";

afterEach(() => {
  setSettingsSource(null);
  setQuotaStore(null);
  resetServerLogsForTest();
  delete process.env.VALIDATE_TOOL_ARGUMENTS;
  delete process.env.UNIFIED_MAX_TOKENS;
});

describe("gateway settings seam", () => {
  it("reads an unset key as undefined", () => {
    expect(getSetting("validate_tool_arguments")).toBeUndefined();
  });
  it("falls back to the UPPER_SNAKE env var", () => {
    process.env.UNIFIED_MAX_TOKENS = "4096";
    expect(getSetting("unified_max_tokens")).toBe("4096");
  });
  it("prefers a registered source over env", () => {
    process.env.UNIFIED_MAX_TOKENS = "4096";
    setSettingsSource({ get: () => "8192" });
    expect(getSetting("unified_max_tokens")).toBe("8192");
  });
});

describe("gateway tool argument validation", () => {
  const schema = { type: "object", properties: { city: { type: "string" } }, required: ["city"] };
  it("passes conforming arguments", () => {
    expect(validateToolArguments("weather", '{"city":"Kuwait"}', schema)).toEqual({ ok: true });
  });
  it("flags a definite schema violation", () => {
    const verdict = validateToolArguments("weather", '{"city":42}', schema);
    expect(verdict.ok).toBe(false);
  });
  it("fails open on unparseable arguments", () => {
    expect(validateToolArguments("weather", "not json", schema)).toEqual({ ok: true });
  });
  it("is off by default and honours the env toggle", () => {
    expect(isToolArgumentValidationEnabled()).toBe(false);
    process.env.VALIDATE_TOOL_ARGUMENTS = "1";
    expect(isToolArgumentValidationEnabled()).toBe(true);
  });
});

describe("gateway quota observations", () => {
  it("parses provider rate-limit headers and feeds headroom", () => {
    const res = new Response(null, {
      status: 200,
      headers: {
        "x-ratelimit-limit-requests": "100",
        "x-ratelimit-remaining-requests": "25",
        "x-ratelimit-reset-requests": "60",
      },
    });
    const recorded = recordQuotaObservationsFromResponse(res, { platform: "groq", keyId: 7 });
    expect(recorded.length).toBeGreaterThanOrEqual(1);
    expect(recorded[0]!.source).toBe("header");
    expect(getKeyQuotaHeadroom("groq").get(7)).toBeCloseTo(0.25);
  });
  it("records a 429 as lower-confidence error evidence", () => {
    const res = new Response(null, { status: 429, headers: { "retry-after": "30" } });
    const recorded = recordQuotaObservationsFromResponse(res, { platform: "cerebras", keyId: 3 });
    expect(recorded.length).toBe(1);
    expect(recorded[0]!.source).toBe("error_body");
    expect(recorded[0]!.remaining).toBe(0);
  });
  it("an empty probe does not overwrite a fresher balance", () => {
    recordQuotaObservation({ platform: "groq", keyId: 1, metric: "requests", limit: 100, remaining: 40, source: "header" });
    recordQuotaObservation({ platform: "groq", keyId: 1, metric: "requests", limit: null, remaining: null, source: "probe" });
    const rows = getQuotaStateForKeys({ normalizeExpired: false });
    const row = rows.find(r => r.platform === "groq" && r.keyId === 1);
    expect(row?.remaining).toBe(40);
  });
  it("infers pool keys per platform", () => {
    expect(inferQuotaPoolKey("groq")).toBe("groq::account");
    expect(inferQuotaPoolKey("openrouter", "qwen/qwen3:free")).toBe("openrouter::free");
  });
});

describe("gateway log redaction and server-log ring", () => {
  it("redacts provider keys from strings", () => {
    expect(redactSecrets("failed with sk-abc123def456ghi789 on upstream")).not.toContain("sk-abc123def456ghi789");
  });
  it("the console tap records redacted lines into the ring", () => {
    const restore = installLogRedaction();
    try {
      console.warn("[Gateway] key sk-testkey123456 failed");
      const ring = ringSnapshot();
      expect(ring.length).toBe(1);
      expect(ring[0]!.level).toBe("warn");
      expect(ring[0]!.source).toBe("Gateway");
      expect(ring[0]!.message).not.toContain("sk-testkey123456");
    } finally {
      restore();
    }
  });
});

describe("gateway proxy fetch (direct egress)", () => {
  it("formats the abort triage tag", () => {
    expect(describeAbort("groq", "chat", 15_000)).toBe("groq, chat, 15s");
    expect(describeAbort(undefined, "unknown", undefined)).toBe("unknown, unknown");
  });
  it("rejects a cloud-metadata custom-provider URL before any network I/O", async () => {
    await expect(proxyFetch("http://169.254.169.254/latest/meta-data", undefined, "custom", "chat", 1000))
      .rejects.toThrow(/blocked/i);
  });
  it("rejects an unresolvable custom-provider host rather than fetching blind", async () => {
    await expect(proxyFetch("http://nonexistent.invalid./v1/chat", undefined, "custom", "chat", 1000))
      .rejects.toThrow(/blocked|could not resolve/i);
  });
  it("refuses redirects from custom providers instead of following them", async () => {
    const server = http.createServer((_, res) => {
      res.writeHead(302, { location: "http://example.com/elsewhere" });
      res.end();
    });
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    try {
      const port = (server.address() as { port: number }).port;
      await expect(proxyFetch(`http://127.0.0.1:${port}/v1/chat`, undefined, "custom", "chat", 2000))
        .rejects.toThrow(/redirected \(302\)/);
    } finally {
      await new Promise(r => server.close(r));
    }
  });
  it("tags abort errors with platform, request type and timeout", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(proxyFetch("http://127.0.0.1:9/v1/chat", { signal: controller.signal }, "groq", "chat", 15_000))
      .rejects.toThrow(/aborted \(groq, chat, 15s\)/);
  });
});

describe("gateway key masking", () => {
  it("never reveals a short key", () => {
    expect(maskKey("abcd")).toBe("****");
    expect(maskKey("sk-live-1234567890abcd")).toBe("sk-l...abcd");
  });
});

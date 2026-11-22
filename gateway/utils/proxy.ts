/**
 * Outbound fetch for provider traffic — the single choke point every provider
 * adapter calls, decoupled from the upstream freellmapi server.
 *
 * Scope note: upstream's lib/proxy.ts also carried proxy TRANSPORTS (a global
 * forward/SOCKS proxy, per-key proxy overrides, the fetch-relay mode,
 * system-proxy auto-detection and the PROXY_REQUIRED_PLATFORMS no-direct-egress
 * policy), all configured through the old project's settings DB. None of that
 * plumbing exists in Dotg yet, so this port is direct-egress only: it keeps
 * the request-time SSRF guard, the custom-provider redirect refusal and the
 * triage-tagged abort errors, and drops the transports. When Dotg needs
 * outbound proxying, re-add it behind proxyFetch here — the call sites
 * (providers/base.ts) already funnel through this one function.
 */

import { assertProviderUrlAllowed } from './url-guard.js';

/**
 * Request kinds recognised in AbortError messages. Mirrors the values
 * written to `requests.request_type` so the abort message and the row
 * column agree on terminology.
 */
export type ProxyRequestType = 'chat' | 'embedding' | 'image' | 'video' | 'audio' | 'transcription' | 'moderation' | 'search' | 'decision' | 'unknown';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Build an AbortError DOMException whose `message` carries a compact triage
 * tag in the form `<platform>, <type>, <timeout>s`. No upstream URL, no
 * credentials — the platform column in `requests` already identifies the
 * upstream and the type column identifies the request kind, so the abort
 * message just needs to round-trip what's already on the row.
 *
 * `isRetryableError()` still triggers on the literal substring "aborted".
 *
 * `elapsedMs` (when known) is appended so timeout vs. client-cancel is
 * distinguishable in logs.
 */
function abortError(
  platform: string | undefined,
  type: ProxyRequestType,
  timeoutMs: number | undefined,
  elapsedMs?: number,
): DOMException {
  const tag = describeAbort(platform, type, timeoutMs);
  const timing = typeof elapsedMs === 'number' ? ` after ${elapsedMs}ms` : '';
  return new DOMException(`The operation was aborted (${tag})${timing}`, 'AbortError');
}

/**
 * Format the `<platform>, <type>, <timeout>s` tag. Exposed for testing and
 * for callers that want to log the tag without re-throwing. Falls back
 * gracefully when fields are missing: unknown platform → 'unknown',
 * unknown type → 'unknown', no timeout → omit the trailing ', <N>s'.
 */
export function describeAbort(
  platform: string | undefined,
  type: ProxyRequestType,
  timeoutMs: number | undefined,
): string {
  const p = (platform && platform.trim()) || 'unknown';
  const t = type || 'unknown';
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return `${p}, ${t}`;
  }
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  return `${p}, ${t}, ${seconds}s`;
}

/**
 * undici reports every connection that never opened as a bare "fetch failed"
 * and keeps the reason (ENOTFOUND, ECONNREFUSED, a certificate error) in
 * `err.cause`, which never reached the attempt trail, the logs or the client.
 * A DNS failure, a dead proxy and TLS-intercepting antivirus all looked the
 * same (#1373). Append the cause code and the upstream host so the message
 * says which it was. "fetch failed" stays as the prefix, which the
 * retry classifier matches on.
 */
export function describeFetchFailure(err: unknown, url: string, _platform?: string): void {
  if (!(err instanceof TypeError) || err.message !== 'fetch failed') return;
  let code = '';
  const seen = new Set<unknown>();
  let cur: any = err.cause;
  for (let depth = 0; cur && typeof cur === 'object' && !seen.has(cur) && depth < 5; depth++) {
    seen.add(cur);
    if (typeof cur.code === 'string' && cur.code) { code = cur.code; break; }
    cur = cur.cause;
  }
  if (!code) return;
  let host = '';
  try { host = new URL(url).hostname; } catch { /* leave it out */ }
  const parts = [code, host].filter(Boolean);
  err.message = `fetch failed (${parts.join(' ')})`;
}

/**
 * Rewrite an AbortError rejection so its `.message` carries the compact
 * triage tag `<platform>, <type>, <timeout>s`. Preserves `name: 'AbortError'`
 * so `isRetryableError()` (which matches on the substring "aborted") keeps
 * classifying it as retryable. If the original error is not an AbortError,
 * it's returned unchanged.
 */
function enrichAbort(
  err: unknown,
  platform: string | undefined,
  type: ProxyRequestType,
  timeoutMs: number | undefined,
): Error {
  if (!err || typeof err !== 'object') return err as Error;
  const e = err as Error & { name?: string; cause?: unknown };
  const isAbort = e.name === 'AbortError' || /aborted/i.test(e.message ?? '');
  if (!isAbort) return e;
  const enriched = new DOMException(
    `The operation was aborted (${describeAbort(platform, type, timeoutMs)})`,
    'AbortError',
  );
  // Preserve upstream error chain so debug logs still see the original cause.
  if (e.cause !== undefined) (enriched as any).cause = e.cause;
  return enriched;
}

/**
 * Fetch an upstream provider URL. Direct egress only (see the scope note at
 * the top): the value this function adds over bare fetch() is the guard rail
 * and the error shaping, and both are preserved from upstream.
 */
export async function proxyFetch(
  url: string,
  init?: RequestInit,
  platform?: string,
  requestType: ProxyRequestType = 'unknown',
  timeoutMs?: number,
): Promise<Response> {
  try {
    // SSRF guard (#440): 'custom' is the only platform whose target URL is
    // user-supplied (base_url on the api_keys row), so it is re-assessed on
    // every request — a URL saved before the guard existed, edited in the DB,
    // or whose DNS now points somewhere blocked still can't reach cloud
    // metadata / link-local addresses.
    if (platform === 'custom') {
      await assertProviderUrlAllowed(url);
      // Redirects are never followed for custom providers: fetch()'s default
      // 'follow' would re-request the Location target WITHOUT re-running the
      // guard above, so a public base_url answering 302 → an internal or
      // metadata address would defeat the check. socksFetch (http.request)
      // never followed redirects; forcing redirect: 'manual' here makes every
      // path behave the same, and the 3xx is converted to an explicit error
      // below so the operator sees why instead of a confusing empty body.
      init = { ...init, redirect: 'manual' };
    }

    const response = await fetch(url, init);

    if (platform === 'custom' && REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location') ?? 'an unspecified location';
      throw new Error(
        `Custom provider URL blocked: upstream redirected (${response.status}) to ${location}; ` +
        'redirects are not followed for custom providers, point base_url directly at the API',
      );
    }
    return response;
  } catch (err) {
    describeFetchFailure(err, url, platform);
    // Rewrite bare "The operation was aborted" rejections so they carry the
    // compact triage tag. Preserves the AbortError name so
    // `isRetryableError()` still classifies the failure as retryable.
    throw enrichAbort(err, platform, requestType, timeoutMs);
  }
}

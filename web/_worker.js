/**
 * Cloudflare Pages advanced mode.
 *
 * Static UI assets are served by Pages; all non-static application requests
 * go to the ORIGINAL src/web/server.ts Node server, including SSE streams,
 * chat, tools, previews, account connections and writes.
 *
 * This does not emulate or disable any backend feature.
 */
const STATIC_PREFIXES = ["/amb/static/", "/amb/vendor/"];
const STATIC_FILES = new Set(["/", "/index.html", "/favicon.ico", "/robots.txt"]);

function failure(message, status = 503) {
  return new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

function backendUrl(raw, currentHost) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    if (parsed.hostname === currentHost || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function forward(request, env) {
  const incoming = new URL(request.url);
  const backend = backendUrl(env.DOTG_ORIGIN_URL, incoming.hostname);
  if (!backend) return failure("Dotg full web backend is not configured. Set DOTG_ORIGIN_URL to the live src/web server.");
  // Require TLS for remote origins. Loopback is only meaningful for local testing.
  if (backend.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(backend.hostname)) {
    return failure("DOTG_ORIGIN_URL must use HTTPS.");
  }

  const upstreamUrl = new URL(incoming.pathname + incoming.search, backend);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("x-forwarded-host");
  headers.delete("x-forwarded-proto");
  // The public origin is needed for exact path-scoped preview CSP behind Pages.
  headers.set("x-dotg-preview-origin", incoming.origin);

  const options = {
    method: request.method,
    headers,
    redirect: "manual",
    ...(request.method !== "GET" && request.method !== "HEAD" ? { body: request.body } : {}),
  };

  try {
    const upstream = await fetch(new Request(upstreamUrl, options));
    const response = new Response(upstream.body, upstream);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  } catch {
    // Do not reveal backend origin or upstream credentials to clients.
    return failure("Dotg backend is unreachable.");
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // This is runtime configuration, not a simulated API. It lets the original
    // UI boot without a backend, then switch back automatically when linked.
    if (url.pathname === "/amb/runtime-config.js" && request.method === "GET") {
      const configured = !!backendUrl(env.DOTG_ORIGIN_URL, url.hostname);
      return new Response(`window.__DOTG_FRONTEND_ONLY__ = ${!configured};\n`, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
    // The original bot workspace HTML uses a sandboxed opaque origin. On
    // frontend-only Pages, serve ONLY the checked-in app/kit files with the
    // same cross-origin and restrictive CSP headers as src/botkit/static.ts.
    // With a backend connected, forward these paths to its real catalog so
    // dynamically installed app UIs keep working.
    if ((request.method === "GET" || request.method === "HEAD")
        && !backendUrl(env.DOTG_ORIGIN_URL, url.hostname)
        && (url.pathname.startsWith("/amb/botapp/b/") || url.pathname.startsWith("/amb/botapp/kit/"))) {
      const asset = await env.ASSETS.fetch(request);
      const headers = new Headers(asset.headers);
      headers.set("access-control-allow-origin", "*");
      headers.set("cross-origin-resource-policy", "cross-origin");
      headers.set("x-content-type-options", "nosniff");
      if (url.pathname.endsWith(".html")) {
        const self = `'self' ${url.origin}`;
        headers.set("content-security-policy", [
          "default-src 'none'",
          `script-src ${self}`,
          `style-src ${self}`,
          `img-src ${self} data: blob:`,
          `font-src ${self}`,
          `media-src ${self} data: blob:`,
          "connect-src 'none'",
          "form-action 'none'",
          "base-uri 'none'",
          `frame-ancestors ${self}`,
          "sandbox allow-scripts allow-forms",
        ].join("; "));
      }
      return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
    }
    // /board is a real Cloudflare Pages static route: dist/board/index.html.
    // Pages itself normalizes /board to /board/. Never rewrite to
    // /board/index.html: Pages redirects that URL back to /board/, which
    // would create a redirect loop when the Worker rewrites it again.
    if ((request.method === "GET" || request.method === "HEAD")
        && !url.searchParams.has("token")
        && (url.pathname === "/board" ||
            url.pathname === "/board/" ||
            url.pathname === "/board/index.html" || url.pathname === "/workflow" || url.pathname === "/workflow/" || url.pathname === "/workflow/index.html" ||
            url.pathname === "/workflow/demo" ||
            url.pathname === "/workflow/demo/" ||
            url.pathname === "/workflow/demo/index.html")) {
      return env.ASSETS.fetch(request);
    }
    // A ?token=... visit must reach the original server to establish its
    // HttpOnly amb_token cookie on the Pages domain (src/web/server.ts).
    if (request.method === "GET" || request.method === "HEAD") {
      const staticFile = STATIC_FILES.has(url.pathname) && !url.searchParams.has("token");
      if (staticFile || STATIC_PREFIXES.some((p) => url.pathname.startsWith(p))) {
        return env.ASSETS.fetch(request);
      }
    }
    return forward(request, env);
  },
};

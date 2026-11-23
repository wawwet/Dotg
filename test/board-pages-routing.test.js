import { describe, expect, it, vi } from "vitest";
import worker from "../web/_worker.js";

function request(path, method = "GET") {
  return new Request("https://dotg.pages.dev" + path, { method });
}

describe("Cloudflare Pages /board canonical routing", () => {
  it.each(["/board", "/board/", "/board/index.html"])(
    "passes %s unchanged to Pages assets instead of rewriting it",
    async (path) => {
      const assetFetch = vi.fn(async () => new Response("Board page", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
      const input = request(path);
      const response = await worker.fetch(input, { ASSETS: { fetch: assetFetch } });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("Board page");
      expect(assetFetch).toHaveBeenCalledTimes(1);
      expect(assetFetch.mock.calls[0][0]).toBe(input);
      expect(new URL(assetFetch.mock.calls[0][0].url).pathname).toBe(path);
    },
  );

  it.each(["/workflow", "/workflow/", "/workflow/index.html"])(
    "serves independent %s through Pages static assets", async (path) => {
      const assetFetch = vi.fn(async () => new Response("Workflow page", {
        status: 200, headers: { "content-type": "text/html; charset=utf-8" },
      }));
      const input = request(path);
      const result = await worker.fetch(input, { ASSETS: { fetch: assetFetch } });
      expect(result.status).toBe(200);
      expect(await result.text()).toBe("Workflow page");
      expect(assetFetch).toHaveBeenCalledTimes(1);
      expect(assetFetch.mock.calls[0][0]).toBe(input);
    },
  );

  it("allows exactly one Pages canonical redirect then returns the static page", async () => {
    const assetFetch = vi.fn(async (req) => {
      const url = new URL(req.url);
      if (url.pathname === "/board") {
        url.pathname = "/board/";
        return Response.redirect(url, 308);
      }
      return new Response("Board page", { status: 200 });
    });
    const env = { ASSETS: { fetch: assetFetch } };
    const first = await worker.fetch(request("/board"), env);
    expect(first.status).toBe(308);
    expect(new URL(first.headers.get("location")).pathname).toBe("/board/");
    const second = await worker.fetch(request("/board/"), env);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("Board page");
    expect(assetFetch).toHaveBeenCalledTimes(2);
  });

  it("doesn't interfere with existing /amb/static/* asset serving", async () => {
    const assetFetch = vi.fn(async () => new Response("module", { status: 200 }));
    const response = await worker.fetch(request("/amb/static/board/main.js"),
      { ASSETS: { fetch: assetFetch } });
    expect(response.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledTimes(1);
  });
});

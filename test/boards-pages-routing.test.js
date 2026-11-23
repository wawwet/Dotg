import { describe, expect, it, vi } from "vitest";
import worker from "../web/_worker.js";

function request(path, method = "GET") {
  return new Request("https://dotg.pages.dev" + path, { method });
}

describe("Cloudflare Pages /boards canonical routing", () => {
  it.each(["/boards", "/boards/", "/boards/index.html"])(
    "passes %s unchanged to Pages assets instead of rewriting it",
    async (path) => {
      const assetFetch = vi.fn(async () => new Response("Boards page", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
      const input = request(path);
      const response = await worker.fetch(input, { ASSETS: { fetch: assetFetch } });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("Boards page");
      expect(assetFetch).toHaveBeenCalledTimes(1);
      expect(assetFetch.mock.calls[0][0]).toBe(input);
      expect(new URL(assetFetch.mock.calls[0][0].url).pathname).toBe(path);
    },
  );

  it("allows exactly one Pages canonical redirect then returns the static page", async () => {
    const assetFetch = vi.fn(async (req) => {
      const url = new URL(req.url);
      if (url.pathname === "/boards") {
        url.pathname = "/boards/";
        return Response.redirect(url, 308);
      }
      return new Response("Boards page", { status: 200 });
    });
    const env = { ASSETS: { fetch: assetFetch } };
    const first = await worker.fetch(request("/boards"), env);
    expect(first.status).toBe(308);
    expect(new URL(first.headers.get("location")).pathname).toBe("/boards/");
    const second = await worker.fetch(request("/boards/"), env);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("Boards page");
    expect(assetFetch).toHaveBeenCalledTimes(2);
  });

  it("doesn't interfere with existing /amb/static/* asset serving", async () => {
    const assetFetch = vi.fn(async () => new Response("module", { status: 200 }));
    const response = await worker.fetch(request("/amb/static/boards/main.js"),
      { ASSETS: { fetch: assetFetch } });
    expect(response.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledTimes(1);
  });
});

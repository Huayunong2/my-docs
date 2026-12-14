import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://example.test";

function worker() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const cache = { match: vi.fn(async (): Promise<Response | undefined> => undefined), put: vi.fn(async () => {}) };
  const caches = {
    match: cache.match,
    open: vi.fn(async () => cache),
    keys: async () => ["daily-summary-v21", "another-app"],
    delete: vi.fn(async () => true),
  };
  const fetch = vi.fn(async () => new Response("script", { headers: { "Content-Type": "text/javascript" } }));
  runInNewContext(source, {
    self: {
      addEventListener: (type: string, handler: (event: unknown) => void) => { handlers[type] = handler; },
      clients: { claim: async () => {} },
    },
    location: { origin }, URL, Request, Response, caches, fetch,
  });
  const dispatch = async (path: string, options = {}, event = "fetch") => {
    let reply: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    handlers[event]({
      request: { url: new URL(path, origin).href, method: "GET", headers: new Headers(), ...options },
      respondWith: (response: Promise<Response>) => { reply = response; },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    });
    const result = await reply;
    await Promise.all(pending);
    return result;
  };
  return { cache, caches, fetch, dispatch };
}

describe("static resource cache", () => {
  const asset = "/assets/index-09AZe_v7.js";
  it("serves a hashed resource without a second transfer and tolerates cache failures", async () => {
    const { dispatch, cache, fetch } = worker();
    cache.put.mockRejectedValueOnce(new Error("no space"));
    expect(await (await dispatch(asset))?.text()).toBe("script");
    expect(cache.put).toHaveBeenCalledOnce();
    cache.match.mockResolvedValueOnce(new Response("cached"));
    expect(await (await dispatch(asset))?.text()).toBe("cached");
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("does not intercept business requests, health checks, credentials or arbitrary URLs", async () => {
    const { dispatch, fetch, caches } = worker();
    for (const path of ["/api", "/api/health", "/health", "/api/articles", "/local-image", asset + "?q=1", "https://other.test" + asset]) {
      expect(await dispatch(path)).toBeUndefined();
    }
    expect(await dispatch(asset, { method: "POST" })).toBeUndefined();
    expect(await dispatch(asset, { headers: new Headers({ Authorization: "" }) })).toBeUndefined();
    expect(await dispatch(asset, { headers: new Headers({ Range: "bytes=1-" }) })).toBeUndefined();
    expect(caches.open).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("never stores an HTML fallback or a response that forbids caching as a script", async () => {
    const { dispatch, cache, fetch } = worker();
    fetch.mockResolvedValueOnce(new Response("index", { headers: { "Content-Type": "text/html" } }));
    await dispatch(asset);
    fetch.mockResolvedValueOnce(new Response("private", { headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" } }));
    await dispatch(asset);
    expect(cache.put).not.toHaveBeenCalled();
  });
  it("navigates online first and can fall back to the app shell without storing navigation URLs", async () => {
    const { dispatch, cache, fetch } = worker();
    cache.match.mockResolvedValue(new Response("shell"));
    fetch.mockResolvedValueOnce(new Response("fresh")).mockRejectedValueOnce(new Error("offline"));
    const visit = () => dispatch("/history?date=2026-09-22", { mode: "navigate" });
    expect(await (await visit())?.text()).toBe("fresh");
    expect(await (await visit())?.text()).toBe("shell");
    expect(cache.match).toHaveBeenCalledWith("/index.html");
    expect(cache.put).not.toHaveBeenCalled();
  });
  it("only removes previous versions of this app on upgrade", async () => {
    const { caches, dispatch } = worker();
    await dispatch("/", {}, "activate");
    expect(caches.delete.mock.calls).toEqual([["daily-summary-v21"]]);
  });
});

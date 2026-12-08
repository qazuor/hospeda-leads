// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createAdaptorServer } from "@hono/node-server";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyAssetMiddleware, applyStaticFallback, isAssetLikePath } from "./staticAssets";

describe("isAssetLikePath", () => {
  it.each([
    ["/assets/app.js", true],
    ["/assets/old-hash.css", true],
    ["/accounts/12", false],
    ["/accounts/acme.example", true],
    ["/", false],
    ["/assets/", true],
  ])("classifies %s", (path, expected) => {
    expect(isAssetLikePath(path)).toBe(expected);
  });
});

describe("applyAssetMiddleware + applyStaticFallback", () => {
  const distDir = mkdtempSync(join(tmpdir(), "hospeda-static-assets-"));
  const app = new Hono();

  beforeAll(() => {
    writeFileSync(join(distDir, "index.html"), "<!doctype html><html><body>CRM shell</body></html>");
    const assetsDir = join(distDir, "assets");
    mkdirSync(assetsDir);
    writeFileSync(join(assetsDir, "app-abc123.js"), `window.payload = "${"x".repeat(2048)}";`);
    const userscriptsDir=join(distDir,"userscripts");mkdirSync(userscriptsDir);writeFileSync(join(userscriptsDir,"hospeda-crm.user.js"),"// ==UserScript==\n");
    writeFileSync(join(distDir,"sw.js"),"self.addEventListener('push',()=>{});");writeFileSync(join(distDir,"manifest.webmanifest"),'{"name":"Hospeda CRM"}');

    applyAssetMiddleware(app);
    app.get("/_api/x", (c) => c.json({ payload: "x".repeat(2048) }));
    app.get("/_api/resources/download", (c) => c.text("download payload"));
    app.get("/consent", (c) => c.html("<p>consent</p>", 200, { "Cache-Control": "no-store" }));
    applyStaticFallback(app, { distDir });
  });

  afterAll(() => rmSync(distDir, { recursive: true, force: true }));

  it("serves hashed assets with immutable caching", async () => {
    const response = await app.request("/assets/app-abc123.js");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("immutable");
  });

  it("serves the public user script as JavaScript without caching it",async()=>{const response=await app.request('/userscripts/hospeda-crm.user.js');expect(response.status).toBe(200);expect(response.headers.get('Content-Type')).toContain('text/javascript');expect(response.headers.get('Cache-Control')).toBe('no-cache');expect(await response.text()).toContain('UserScript');});

  it("serves the service worker without caching and the manifest with its own media type",async()=>{
    const worker=await app.request('/sw.js');expect(worker.status).toBe(200);expect(worker.headers.get('Cache-Control')).toBe('no-cache');
    const manifest=await app.request('/manifest.webmanifest');expect(manifest.status).toBe(200);expect(manifest.headers.get('Content-Type')).toContain('application/manifest+json');expect(manifest.headers.get('Cache-Control')).toBe('no-cache');
  });

  it("does not return the SPA shell for missing assets", async () => {
    const response = await app.request("/assets/missing.js");
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("CRM shell");
  });

  it("returns the SPA shell for client routes without caching it", async () => {
    const response = await app.request("/accounts/12");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(await response.text()).toContain("CRM shell");
  });

  it("serves the root shell without caching it", async () => {
    const response = await app.request("/");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("keeps a stricter cache policy chosen by an HTML handler", async () => {
    const response = await app.request("/consent");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("keeps unknown API routes as JSON 404s", async () => {
    const response = await app.request("/_api/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Endpoint not found" });
  });

  it("compresses API JSON but excludes resource downloads", async () => {
    const compressed = await app.request("/_api/x", { headers: { "Accept-Encoding": "gzip" } });
    const download = await app.request("/_api/resources/download", { headers: { "Accept-Encoding": "gzip" } });
    expect(compressed.headers.get("Content-Encoding")).toBe("gzip");
    expect(download.headers.has("Content-Encoding")).toBe(false);
  });
});

// Regression: through @hono/node-server, handlers return its lightweight Response.
// Headers they mutate after construction (setServerSession's Set-Cookie) must survive compression.
describe("applyAssetMiddleware behind @hono/node-server", () => {
  const app = new Hono();
  const server = createAdaptorServer({ fetch: app.fetch });
  let origin = "";

  beforeAll(async () => {
    applyAssetMiddleware(app);
    app.post("/_api/auth/login", () => {
      const response = new Response(JSON.stringify({ user: { id: "u1" } }), { headers: { "Content-Type": "application/json" } });
      response.headers.set("Set-Cookie", "session=abc; HttpOnly; Path=/");
      return response;
    });
    app.get("/_api/big", () => {
      const response = new Response(JSON.stringify({ payload: "x".repeat(4096) }), { headers: { "Content-Type": "application/json", "Cache-Control": "private" } });
      response.headers.set("Set-Cookie", "session=rolled; HttpOnly; Path=/");
      response.headers.set("Cache-Control", "no-store");
      return response;
    });
    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", () => resolveListen()));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  });

  it("keeps a Set-Cookie added after construction on small JSON responses", async () => {
    const response = await fetch(`${origin}/_api/auth/login`, { method: "POST", headers: { "Accept-Encoding": "gzip" } });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual(["session=abc; HttpOnly; Path=/"]);
    expect(await response.json()).toEqual({ user: { id: "u1" } });
  });

  it("keeps headers added or changed after construction on compressed JSON responses", async () => {
    const response = await fetch(`${origin}/_api/big`, { headers: { "Accept-Encoding": "gzip" } });
    expect(response.headers.get("Content-Encoding")).toBe("gzip");
    expect(response.headers.getSetCookie()).toEqual(["session=rolled; HttpOnly; Path=/"]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).payload).toHaveLength(4096);
  });
});

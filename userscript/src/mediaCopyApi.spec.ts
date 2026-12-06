import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadMediaCopy } from "./api";

type Reply = { status: number; response?: unknown };
const stub = (reply: Reply | "error") => {
  const sent: { url: string; data: FormData; headers: Record<string, string> }[] = [];
  vi.stubGlobal("GM_xmlhttpRequest", (options: { url: string; data: FormData; headers: Record<string, string>; onload: (r: { status: number; response: unknown; responseText: string }) => void; onerror: () => void }) => {
    sent.push({ url: options.url, data: options.data, headers: options.headers });
    if (reply === "error") options.onerror(); else options.onload({ status: reply.status, response: reply.response ?? {}, responseText: "" });
    return { abort() {} };
  });
  return sent;
};
const call = () => uploadMediaCopy("https://crm.test", "hcu_x", { accountId: "7", externalId: "ID1", image: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }) });
afterEach(() => vi.unstubAllGlobals());

describe("uploadMediaCopy", () => {
  it("posts multipart to the CRM (never to R2) with the script credentials and returns the upload id", async () => {
    const sent = stub({ status: 200, response: { uploadId: "u1" } });
    expect(await call()).toEqual({ ok: true, uploadId: "u1" });
    expect(sent[0]!.url).toBe("https://crm.test/_api/userscript/media_upload"); expect(sent[0]!.headers.Authorization).toBe("Bearer hcu_x");
    expect([sent[0]!.data.get("accountId"), sent[0]!.data.get("externalId"), (sent[0]!.data.get("file") as File).type]).toEqual(["7", "ID1", "image/jpeg"]);
  });
  it("turns 404 and a reason-less 413 (the global body limit of an older CRM) into «unavailable», quietly", async () => {
    for (const status of [404, 413]) { stub({ status }); expect(await call()).toEqual({ ok: false, reason: "unavailable" }); }
    stub({ status: 413, response: { error: "La solicitud es demasiado grande." } }); expect(await call()).toEqual({ ok: false, reason: "unavailable" });
  });
  it("trusts a 413 only when the route says `too_large`, and tells «busy» from the hourly limit on 429", async () => {
    stub({ status: 413, response: { reason: "too_large" } }); expect(await call()).toEqual({ ok: false, reason: "too_large" });
    stub({ status: 415 }); expect(await call()).toEqual({ ok: false, reason: "unsupported" });
    stub({ status: 429, response: { reason: "busy" } }); expect(await call()).toEqual({ ok: false, reason: "busy" });
    stub({ status: 429, response: { reason: "rate_limited" } }); expect(await call()).toEqual({ ok: false, reason: "rate_limited" });
    stub({ status: 429 }); expect(await call()).toEqual({ ok: false, reason: "rate_limited" });
  });
  it("rejects with the CRM message on other errors and on a lost connection", async () => {
    stub({ status: 500, response: { error: "Servicio ocupado." } }); await expect(call()).rejects.toMatchObject({ message: "Servicio ocupado.", status: 500 });
    stub("error"); await expect(call()).rejects.toMatchObject({ status: 0 });
  });
});

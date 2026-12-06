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
  it("turns 404 (old CRM), 413, 415 and 429 into typed results", async () => {
    for (const [status, reason] of [[404, "unavailable"], [413, "too_large"], [415, "unsupported"], [429, "rate_limited"]] as const) { stub({ status }); expect(await call()).toEqual({ ok: false, reason }); }
  });
  it("rejects with the CRM message on other errors and on a lost connection", async () => {
    stub({ status: 500, response: { error: "Servicio ocupado." } }); await expect(call()).rejects.toMatchObject({ message: "Servicio ocupado.", status: 500 });
    stub("error"); await expect(call()).rejects.toMatchObject({ status: 0 });
  });
});

import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { COPY_MAX_BYTES, COPY_QUALITIES, compressImage, compressJpeg, createImageCopy, fitSize, runCopyPhase, type CopyUpload, type JpegEncoder } from "./imageCopy";
import { limiter } from "./previewAudio";
import { COPY_WILL_SAVE, MEDIA_NONE, previewMediaLine } from "./previewMedia";
import { withCopy } from "./ui";
import type { ChatMessage } from "./selectors";

const blobOf = (size: number) => new Blob([new Uint8Array(size)], { type: "image/jpeg" });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const image = (width: number, height: number) => ({ naturalWidth: width, naturalHeight: height }) as HTMLImageElement;

describe("fitSize", () => {
  it("scales the longest side down to 1280 and keeps the ratio", () => {
    expect(fitSize({ width: 4000, height: 3000 })).toEqual({ width: 1280, height: 960 });
    expect(fitSize({ width: 3000, height: 4000 })).toEqual({ width: 960, height: 1280 });
  });
  it("never scales up and never reaches 0", () => {
    expect(fitSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
    expect(fitSize({ width: 100000, height: 10 })).toEqual({ width: 1280, height: 1 });
  });
});

describe("compressJpeg", () => {
  it("keeps the first quality (0.8) when it fits", async () => {
    const encode = vi.fn<JpegEncoder>(async () => blobOf(1000));
    expect((await compressJpeg({ width: 10, height: 10, encode }))?.size).toBe(1000);
    expect(encode.mock.calls.map(call => call[0].quality)).toEqual([0.8]);
  });
  it("steps the quality down 0.8 → 0.5 until the blob fits 2 MB", async () => {
    const sizes: Record<number, number> = { 0.8: COPY_MAX_BYTES + 1, 0.7: COPY_MAX_BYTES + 1, 0.6: COPY_MAX_BYTES, 0.5: 10 };
    const encode = vi.fn<JpegEncoder>(async ({ quality }) => blobOf(sizes[quality]!));
    expect((await compressJpeg({ width: 10, height: 10, encode }))?.size).toBe(COPY_MAX_BYTES);
    expect(encode.mock.calls.map(call => call[0].quality)).toEqual([0.8, 0.7, 0.6]);
    expect(COPY_QUALITIES).toEqual([0.8, 0.7, 0.6, 0.5]);
  });
  it("gives no copy when even 0.5 is too big, when the canvas is tainted (null) or the encoder throws", async () => {
    const tries = vi.fn<JpegEncoder>(async () => blobOf(COPY_MAX_BYTES + 1));
    expect(await compressJpeg({ width: 1, height: 1, encode: tries })).toBeNull(); expect(tries).toHaveBeenCalledTimes(4);
    expect(await compressJpeg({ width: 1, height: 1, encode: async () => null })).toBeNull();
    expect(await compressJpeg({ width: 1, height: 1, encode: async () => { throw new Error("SecurityError"); } })).toBeNull();
    expect(await compressJpeg({ width: 1, height: 1, encode: async () => blobOf(0) })).toBeNull();
  });
  it("compressImage encodes at the fitted size and skips a picture that is not loaded", async () => {
    const encode = vi.fn<JpegEncoder>(async () => blobOf(10));
    await compressImage({ image: image(4000, 2000), encode });
    expect(encode.mock.calls[0]![0]).toMatchObject({ width: 1280, height: 640 });
    expect(await compressImage({ image: image(0, 0), encode })).toBeNull();
  });
});

describe("createImageCopy", () => {
  const make = (over: { upload?: () => Promise<CopyUpload>; compress?: () => Promise<Blob | null>; located?: HTMLImageElement | null } = {}) => {
    const upload = vi.fn(over.upload ?? (async (): Promise<CopyUpload> => ({ ok: true, uploadId: "u1" }))), compress = vi.fn(over.compress ?? (async () => blobOf(5)));
    const copy = createImageCopy({ locate: () => over.located === undefined ? image(10, 10) : over.located, compress, upload, makeUrl: () => "blob:thumb", revokeUrl: vi.fn() });
    return { copy, upload, compress };
  };
  it("prepares a thumbnail, uploads once at register and reuses the upload id", async () => {
    const { copy, upload, compress } = make();
    expect(copy.state().kind).toBe("idle"); expect(compress).not.toHaveBeenCalled(); await copy.prepare();
    expect(copy.state().kind).toBe("ready"); expect(copy.thumbnailUrl()).toBe("blob:thumb");
    expect(await copy.upload()).toEqual({ uploadId: "u1", failed: false });
    expect(await copy.upload()).toEqual({ uploadId: "u1", failed: false });
    expect(upload).toHaveBeenCalledTimes(1); expect(copy.state().kind).toBe("uploaded");
  });
  it("is «none» (no copy, no error) when the picture is missing or cannot be compressed", async () => {
    for (const copy of [make({ located: null }).copy, make({ compress: async () => null }).copy, make({ compress: async () => { throw new Error("x"); } }).copy]) { await copy.prepare(); expect(copy.state().kind).toBe("none"); expect(await copy.upload()).toEqual({ uploadId: null, failed: false }); }
  });
  it("degrades quietly on an old CRM (404): no error, no copy", async () => {
    const { copy } = make({ upload: async () => ({ ok: false, reason: "unavailable" }) });
    expect(await copy.upload()).toEqual({ uploadId: null, failed: false }); expect(copy.state().kind).toBe("none");
  });
  it("reports a failure once, then skips the copy after it was acknowledged; «Reintentar» uploads again and never auto-retries", async () => {
    let fail = true;
    const { copy, upload } = make({ upload: async () => { if (fail) throw new Error("No se pudo conectar con el CRM."); return { ok: true, uploadId: "u2" }; } });
    expect(await copy.upload()).toEqual({ uploadId: null, failed: true });
    expect(copy.state()).toMatchObject({ kind: "error", retry: true }); expect(upload).toHaveBeenCalledTimes(1);
    copy.acknowledge();
    expect(await copy.upload()).toEqual({ uploadId: null, failed: false }); expect(upload).toHaveBeenCalledTimes(1);
    fail = false; await copy.retry();
    expect(copy.state().kind).toBe("uploaded"); expect(await copy.upload()).toEqual({ uploadId: "u2", failed: false });
  });
  it("offers «Reintentar» only for network errors, 5xx and «busy»", async () => {
    const stateOf = async (upload: () => Promise<CopyUpload>) => { const { copy } = make({ upload }); await copy.upload(); return copy.state(); };
    expect(await stateOf(async () => ({ ok: false, reason: "rate_limited" }))).toMatchObject({ kind: "error", retry: false, message: expect.stringContaining("límite") });
    expect(await stateOf(async () => ({ ok: false, reason: "too_large" }))).toMatchObject({ kind: "error", retry: false });
    expect(await stateOf(async () => ({ ok: false, reason: "unsupported" }))).toMatchObject({ kind: "error", retry: false });
    expect(await stateOf(async () => ({ ok: false, reason: "busy" }))).toMatchObject({ kind: "error", retry: true, message: expect.stringContaining("ocupado") });
    expect(await stateOf(async () => { throw new ApiError("No se pudo conectar con el CRM.", 0); })).toMatchObject({ kind: "error", retry: true });
    expect(await stateOf(async () => { throw new ApiError("Servicio ocupado.", 503); })).toMatchObject({ kind: "error", retry: true });
    expect(await stateOf(async () => { throw new ApiError("No tenés permiso.", 403); })).toMatchObject({ kind: "error", retry: false });
    expect(await stateOf(async () => { throw new ApiError("Token inválido.", 401); })).toMatchObject({ kind: "error", retry: false });
  });
  it("does not start a second upload while one runs, and the queue of 2 caps the concurrency", async () => {
    let active = 0, peak = 0; const queue = limiter(2);
    const copies = Array.from({ length: 5 }, () => make({ upload: async () => { active++; peak = Math.max(peak, active); await flush(); active--; return { ok: true, uploadId: "u" }; } }).copy);
    await Promise.all(copies.map(copy => queue(() => copy.upload())));
    expect(peak).toBe(2);
    const { copy, upload } = make({ upload: async () => { await flush(); return { ok: true, uploadId: "u3" }; } });
    await Promise.all([copy.upload(), copy.upload()]); expect(upload).toHaveBeenCalledTimes(1);
  });
});

describe("previewMediaLine with a copy", () => {
  const message: ChatMessage = { externalId: "I1", direction: "in", text: "[imagen]", sentAt: null, author: null, media: "image" };
  const shared = { listing: { search: "", materials: null, truncated: false, error: "" }, catalog: [] as never[] };
  const setup = (upload: () => Promise<CopyUpload>, src = "") => {
    const copy = createImageCopy({ locate: () => ({ ...image(10, 10), src } as HTMLImageElement), compress: async () => blobOf(5), upload, makeUrl: () => "blob:thumb", revokeUrl: () => {} });
    const line = previewMediaLine({ message, search: async () => ({ materials: [], blocked: null }), shared, onChange: () => {}, copy });
    return { copy, line };
  };
  it("says «Sin material asociado» (with the bubble's thumbnail) until the copy is compressed, then «Se guardará una copia» and «Elegir material»", async () => {
    const { copy, line } = setup(async () => ({ ok: true, uploadId: "u" }), "blob:bubble");
    expect(line.node.textContent).toContain(MEDIA_NONE); expect(line.node.querySelector("img.copythumb")!.getAttribute("src")).toBe("blob:bubble");
    await copy.prepare();
    expect(line.node.textContent).toContain(COPY_WILL_SAVE); expect(line.node.querySelector("img.copythumb")!.getAttribute("src")).toBe("blob:thumb");
    expect([...line.node.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Elegir material"]);
    expect(line.node.closest("label")).toBeNull(); expect(line.copyWanted()).toBe(true);
  });
  it("shows the error with «Reintentar» after a failed upload and «Copia subida» after the retry", async () => {
    let fail = true; const { copy, line } = setup(async () => { if (fail) throw new Error("No se pudo conectar con el CRM."); return { ok: true, uploadId: "u" }; });
    await copy.upload();
    expect(line.node.textContent).toContain("No se pudo conectar con el CRM."); const retry = [...line.node.querySelectorAll("button")].find(button => button.textContent === "Reintentar")!;
    fail = false; retry.click(); await flush(); await flush();
    expect(line.node.textContent).toContain("Copia subida");
  });
  it("blocks the buttons while registering", async () => {
    const { copy, line } = setup(async () => ({ ok: false, reason: "too_large" })); await copy.prepare(); line.setDisabled(true);
    expect([...line.node.querySelectorAll("button")].every(button => button.disabled)).toBe(true);
  });
  it("compresses lazily: not before the catalog loads, not when a material matches, and again when a chosen material is removed", async () => {
    const compress = vi.fn(async () => blobOf(5)), copy = createImageCopy({ locate: () => image(10, 10), compress, upload: async () => ({ ok: true, uploadId: "u" }), makeUrl: () => "blob:thumb", revokeUrl: () => {} });
    const unloaded = { listing: shared.listing, catalog: null as never };
    const line = previewMediaLine({ message, search: null, shared: unloaded, onChange: () => {}, copy });
    await flush(); expect(compress).not.toHaveBeenCalled(); expect(copy.state().kind).toBe("idle");
    unloaded.catalog = [{ id: "m", title: "Foto", categories: [], format: "jpg", formatLabel: "JPG", version: 1, fileName: null, dhash: "00ff00ff00ff00ff" }] as never;
    const matching = previewMediaLine({ message: { ...message, mediaInfo: { dhash: "00ff00ff00ff00ff" } }, search: null, shared: unloaded, onChange: () => {}, copy });
    matching.update(); await flush(); expect(compress).not.toHaveBeenCalled();
    unloaded.catalog = [] as never; line.update(); await flush(); await flush(); expect(compress).toHaveBeenCalledTimes(1); expect(copy.state().kind).toBe("ready");
  });
  it("wants no copy and shows the material when the automatic match found one", async () => {
    const copy = createImageCopy({ locate: () => image(10, 10), compress: async () => blobOf(5), upload: async () => ({ ok: true, uploadId: "u" }), makeUrl: () => "blob:thumb", revokeUrl: () => {} });
    const matching = { listing: shared.listing, catalog: [{ id: "m", title: "Foto", categories: [], format: "jpg", formatLabel: "JPG", version: 1, fileName: null, dhash: "00ff00ff00ff00ff" }] };
    const line = previewMediaLine({ message: { ...message, mediaInfo: { dhash: "00ff00ff00ff00ff" } }, search: null, shared: matching, onChange: () => {}, copy });
    expect(line.copyWanted()).toBe(false); expect(line.node.textContent).toContain("Foto"); expect(line.node.querySelector("img")).toBeNull();
  });
  it("has no copy line for a picture that cannot be read", async () => {
    const copy = createImageCopy({ locate: () => null, upload: async () => ({ ok: true, uploadId: "u" }) });
    const line = previewMediaLine({ message, search: null, shared, onChange: () => {}, copy }); await copy.prepare();
    expect(line.node.textContent).toBe(MEDIA_NONE); expect(line.node.querySelector("img")).toBeNull();
  });
});

describe("withCopy", () => {
  const image1: ChatMessage = { externalId: "I1", direction: "in", text: "[imagen]", sentAt: null, author: null, media: "image", mediaInfo: { dhash: "00ff00ff00ff00ff" } };
  it("adds the upload id to an image and leaves anything else alone", () => {
    expect(withCopy(image1, "u1").mediaInfo).toEqual({ dhash: "00ff00ff00ff00ff", uploadId: "u1" });
    expect(withCopy(image1, null)).toBe(image1);
    const doc: ChatMessage = { ...image1, media: "document" }; expect(withCopy(doc, "u1")).toBe(doc);
  });
});

describe("runCopyPhase", () => {
  const entry = (upload: () => Promise<CopyUpload>, wanted = true) => ({ copy: createImageCopy({ locate: () => image(10, 10), compress: async () => blobOf(5), upload, makeUrl: () => "blob:t", revokeUrl: () => {} }), wanted: () => wanted });
  it("uploads the wanted copies, then stops the audio work right before the batch is sent", async () => {
    const order: string[] = [], copies = new Map([["A", entry(async () => { order.push("upload"); return { ok: true, uploadId: "ua" }; })], ["B", entry(async () => ({ ok: true, uploadId: "ub" }), false)]]);
    const result = await runCopyPhase({ chosen: [{ externalId: "A" }, { externalId: "B" }, { externalId: "C" }], copies, queue: task => task(), beforeRegister: () => order.push("audio-disposed") });
    expect([...result.uploaded]).toEqual([["A", "ua"]]); expect(result.failed).toEqual([]); expect(order).toEqual(["upload", "audio-disposed"]);
  });
  it("keeps the audio work alive when a copy fails (the seller goes back to the preview), and goes on without that copy the second time", async () => {
    const beforeRegister = vi.fn(), copies = new Map([["A", entry(async () => { throw new ApiError("No se pudo conectar con el CRM.", 0); })]]);
    const first = await runCopyPhase({ chosen: [{ externalId: "A" }], copies, queue: task => task(), beforeRegister });
    expect(first.failed).toEqual(["A"]); expect(beforeRegister).not.toHaveBeenCalled();
    const second = await runCopyPhase({ chosen: [{ externalId: "A" }], copies, queue: task => task(), beforeRegister });
    expect(second.failed).toEqual([]); expect(second.uploaded.size).toBe(0); expect(beforeRegister).toHaveBeenCalledTimes(1);
  });
  it("disposes the audio work at once when there are no copies to upload", async () => {
    const beforeRegister = vi.fn(); await runCopyPhase({ chosen: [{ externalId: "A" }], copies: new Map(), queue: task => task(), beforeRegister }); expect(beforeRegister).toHaveBeenCalledTimes(1);
  });
});

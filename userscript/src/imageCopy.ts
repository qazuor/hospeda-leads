import { bubbleImage } from "./mediaDetails";

/** Spec 114 §6.4: the copy of a customer's image is a JPEG whose longest side is 1280 px, at quality 0.8 stepping down to 0.5 until it fits 2 MB. */
export const COPY_MAX_SIDE = 1280, COPY_MAX_BYTES = 2 * 1024 * 1024, COPY_QUALITIES: readonly number[] = [0.8, 0.7, 0.6, 0.5];

/** Size after scaling the longest side down to `maxSide` (never up), rounded to whole pixels of at least 1. */
export function fitSize({ width, height, maxSide = COPY_MAX_SIDE }: { width: number; height: number; maxSide?: number }): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Encodes the picture at a size and quality; null when it cannot (tainted canvas, no 2D context). Injected in tests. */
export type JpegEncoder = (input: { width: number; height: number; quality: number }) => Promise<Blob | null>;

/** The first encoding that fits `maxBytes`, trying the qualities in order; null when none fits or the encoder cannot read the picture (then there is no copy). */
export async function compressJpeg({ width, height, encode, maxBytes = COPY_MAX_BYTES, qualities = COPY_QUALITIES }: { width: number; height: number; encode: JpegEncoder; maxBytes?: number; qualities?: readonly number[] }): Promise<Blob | null> {
  for (const quality of qualities) {
    let blob: Blob | null = null;
    try { blob = await encode({ width, height, quality }); } catch { return null; }
    if (!blob) return null;
    if (blob.size > 0 && blob.size <= maxBytes) return blob;
  }
  return null;
}

/** Encoder over a canvas drawn once (white background, JPEG has no alpha). `toBlob` on a tainted canvas throws, which is a null here. */
export function canvasEncoder(image: HTMLImageElement, doc: Document = document): JpegEncoder {
  let canvas: HTMLCanvasElement | null = null;
  return async ({ width, height, quality }) => {
    try {
      if (!canvas || canvas.width !== width || canvas.height !== height) {
        canvas = doc.createElement("canvas"); canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d"); if (!context) return null;
        context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); context.drawImage(image, 0, 0, width, height);
      }
      const target = canvas;
      return await new Promise<Blob | null>(resolve => target.toBlob(blob => resolve(blob), "image/jpeg", quality));
    } catch { return null; }
  };
}

/** The compressed copy of a loaded picture, or null (nothing loaded, unreadable, or it does not fit even at the lowest quality). */
export function compressImage({ image, encode = canvasEncoder(image) }: { image: HTMLImageElement; encode?: JpegEncoder }): Promise<Blob | null> {
  if (!image.naturalWidth || !image.naturalHeight) return Promise.resolve(null);
  return compressJpeg({ ...fitSize({ width: image.naturalWidth, height: image.naturalHeight }), encode });
}

/** The loaded `blob:` picture of the bubble with this WhatsApp id (null when it scrolled away or is not loaded). */
export function imageOfMessage(externalId: string, doc: Document = document): HTMLImageElement | null {
  const row = [...doc.querySelectorAll<HTMLElement>("[data-id]")].find(node => node.getAttribute("data-id") === externalId);
  return row ? bubbleImage(row) : null;
}

/** What the CRM answered to `media_upload`; `unavailable` is an older CRM without the route (the copy is simply skipped). */
export type CopyUpload = { ok: true; uploadId: string } | { ok: false; reason: "unavailable" | "rate_limited" | "busy" | "too_large" | "unsupported" };
export type CopyState = { kind: "idle" } | { kind: "none" } | { kind: "preparing" } | { kind: "ready" } | { kind: "uploading" } | { kind: "uploaded" } | { kind: "error"; message: string; retry: boolean };
export const COPY_REASONS: Record<"rate_limited" | "busy" | "too_large" | "unsupported", string> = {
  busy: "El CRM está ocupado con otras copias. Probá de nuevo en unos segundos.",
  rate_limited: "Llegaste al límite de copias de esta hora. El mensaje se registra sin copia.",
  too_large: "La imagen es demasiado grande para guardarla. El mensaje se registra sin copia.",
  unsupported: "No se pudo guardar la imagen. El mensaje se registra sin copia.",
};

/** The copy of one image of the preview: compressed lazily (only once the preview knows the image has no material), uploaded only when the seller taps «Registrar». */
export type ImageCopy = {
  state: () => CopyState; thumbnailUrl: () => string | null; subscribe: (listener: () => void) => () => void;
  /** Compresses once (memoized), only when the preview decides this image needs a copy. Never throws: an unreadable picture is state `none`. */
  prepare: () => Promise<void>;
  /** Uploads a ready copy once. `failed` is true only the first time it fails (the preview then stops to show the error); a failure the seller already saw is skipped. */
  upload: () => Promise<{ uploadId: string | null; failed: boolean }>;
  /** «Reintentar»: uploads again now. */
  retry: () => Promise<void>;
  /** The seller saw the failure: the next «Registrar» goes on without this copy. */
  acknowledge: () => void;
  dispose: () => void;
};

/**
 * State machine of an image copy (spec 114 §5.1, §8). `schedule` queues the compression; the caller queues `upload` (2 at a time). No automatic retry:
 * only the seller's «Reintentar» (or a new «Registrar») tries again. Nothing here throws into the page.
 */
export function createImageCopy({ locate, compress = image => compressImage({ image }), upload, schedule = task => task(), makeUrl = blob => URL.createObjectURL(blob), revokeUrl = url => URL.revokeObjectURL(url) }: {
  locate: () => HTMLImageElement | null; compress?: (image: HTMLImageElement) => Promise<Blob | null>; upload: (blob: Blob) => Promise<CopyUpload>;
  schedule?: <T>(task: () => Promise<T>) => Promise<T>; makeUrl?: (blob: Blob) => string; revokeUrl?: (url: string) => void;
}): ImageCopy {
  let state: CopyState = { kind: "idle" }, blob: Blob | null = null, url: string | null = null, id: string | null = null, seen = false, disposed = false, preparing: Promise<void> | null = null, uploading: Promise<{ uploadId: string | null; failed: boolean }> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: CopyState) => { if (disposed) return; state = next; listeners.forEach(listener => listener()); };
  // Retry only makes sense for a network error (status 0 or none) and a 5xx; a 4xx (permission, version, invalid) would fail the same way.
  const retryable = (error: unknown) => { const status = (error as { status?: unknown } | null)?.status; return typeof status !== "number" || status === 0 || status >= 500; };
  const fail = (error: unknown) => set({ kind: "error", message: `${error instanceof Error && error.message ? error.message : "No se pudo subir la copia."} El mensaje se registra sin copia si seguís.`, retry: retryable(error) });
  const prepare = () => preparing ??= (set({ kind: "preparing" }), schedule(async () => {
    try {
      const image = locate(); const compressed = image ? await compress(image) : null;
      if (disposed) return;
      if (!compressed) { set({ kind: "none" }); return; }
      blob = compressed; url = makeUrl(compressed); set({ kind: "ready" });
    } catch { set({ kind: "none" }); }
  }));
  const send = (): Promise<{ uploadId: string | null; failed: boolean }> => uploading ??= (async () => {
    try {
      await prepare();
      if (id) return { uploadId: id, failed: false };
      if (!blob) return { uploadId: null, failed: false };
      set({ kind: "uploading" });
      const result = await upload(blob);
      if (result.ok) { id = result.uploadId; set({ kind: "uploaded" }); return { uploadId: id, failed: false }; }
      if (result.reason === "unavailable") { blob = null; set({ kind: "none" }); return { uploadId: null, failed: false }; }
      set({ kind: "error", message: COPY_REASONS[result.reason], retry: result.reason === "busy" });
      return { uploadId: null, failed: !seen };
    } catch (error) { fail(error); return { uploadId: null, failed: !seen }; }
    finally { uploading = null; }
  })();
  return {
    state: () => state, thumbnailUrl: () => url ?? (state.kind === "idle" || state.kind === "preparing" ? locate()?.src || null : null),
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    prepare,
    upload: async () => { if (state.kind === "error" && seen) return { uploadId: null, failed: false }; return send(); },
    retry: async () => { seen = false; await send(); },
    acknowledge: () => { seen = true; },
    dispose: () => { disposed = true; listeners.clear(); if (url) revokeUrl(url); url = null; },
  };
}

/**
 * The copy phase of «Registrar» (spec 114 §5.1): uploads the copies of `chosen` messages that still need one (queue of the caller) and returns the upload ids and the
 * messages whose upload failed for the first time (each is acknowledged, so the next «Registrar» goes on without it). `beforeRegister` (stopping the audio work) runs
 * only when the batch is about to be sent, never when a failed copy sends the seller back to the preview, so in-flight transcriptions survive that.
 */
export async function runCopyPhase({ chosen, copies, queue, beforeRegister }: { chosen: readonly { externalId: string }[]; copies: ReadonlyMap<string, { copy: ImageCopy; wanted: () => boolean }>; queue: <T>(task: () => Promise<T>) => Promise<T>; beforeRegister: () => void }): Promise<{ uploaded: Map<string, string>; failed: string[] }> {
  const wanted = chosen.filter(message => copies.get(message.externalId)?.wanted()), uploaded = new Map<string, string>();
  const outcomes = await Promise.all(wanted.map(message => queue(() => copies.get(message.externalId)!.copy.upload())));
  const failed: string[] = [];
  wanted.forEach((message, index) => { const outcome = outcomes[index]!; if (outcome.uploadId) uploaded.set(message.externalId, outcome.uploadId); if (outcome.failed) { failed.push(message.externalId); copies.get(message.externalId)!.copy.acknowledge(); } });
  if (!failed.length) beforeRegister();
  return { uploaded, failed };
}

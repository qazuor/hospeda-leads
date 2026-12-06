import { describe, expect, it } from "vitest";
import type { ScriptMaterial } from "./api";
import { hasMaterialLine, previewMatch } from "./previewMedia";
import type { ChatMessage } from "./selectors";

const material = (id: string, title: string, over: Partial<ScriptMaterial> = {}): ScriptMaterial => ({ id, title, categories: [], format: "pdf", formatLabel: "PDF", version: 1, fileName: null, dhash: null, ...over });
const message = (over: Partial<ChatMessage>): ChatMessage => ({ externalId: "x", direction: "out", text: "t", sentAt: null, author: null, ...over });

describe("previewMatch", () => {
  const catalog = [material("a", "Presentación", { fileName: "Presentación Hospeda.pdf" }), material("b", "Foto", { dhash: "00ff00ff00ff00ff" }), material("c", "Foto 2", { dhash: "ffffffffffffffff" })];
  it("matches a document by its normalized file name, then by title without extension", () => {
    expect(previewMatch({ message: message({ media: "document", mediaInfo: { fileName: "presentacion hospeda.PDF" } }), materials: catalog })).toEqual({ id: "a", title: "Presentación" });
    expect(previewMatch({ message: message({ media: "document", mediaInfo: { fileName: "Presentación.pdf" } }), materials: catalog })).toEqual({ id: "a", title: "Presentación" });
  });
  it("matches an image by dHash within the distance and margin", () => {
    expect(previewMatch({ message: message({ media: "image", mediaInfo: { dhash: "00ff00ff00ff00fe" } }), materials: catalog })).toEqual({ id: "b", title: "Foto" });
  });
  it("does not guess: ties, far hashes, no hash, unloaded catalog, video and audio", () => {
    const twin = [...catalog, material("d", "Foto copia", { dhash: "00ff00ff00ff00ff" })];
    expect(previewMatch({ message: message({ media: "image", mediaInfo: { dhash: "00ff00ff00ff00ff" } }), materials: twin })).toBeNull();
    expect(previewMatch({ message: message({ media: "image", mediaInfo: { dhash: "0f0f0f0f0f0f0f0f" } }), materials: catalog })).toBeNull();
    expect(previewMatch({ message: message({ media: "image" }), materials: catalog })).toBeNull();
    expect(previewMatch({ message: message({ media: "document", mediaInfo: { fileName: "Presentación.pdf" } }), materials: null })).toBeNull();
    expect(previewMatch({ message: message({ media: "video" }), materials: catalog })).toBeNull();
    expect(previewMatch({ message: message({ media: "audio" }), materials: catalog })).toBeNull();
  });
  it("works with a catalog from an older CRM that has no file names or hashes", () => {
    expect(previewMatch({ message: message({ media: "document", mediaInfo: { fileName: "x.pdf" } }), materials: [{ id: "a", title: "A", categories: [], format: "pdf", formatLabel: "PDF" }] })).toBeNull();
  });
  it("offers the line for document, image and video only", () => {
    expect(["document", "image", "video", "audio", undefined].map(media => hasMaterialLine(message({ media: media as ChatMessage["media"] })))).toEqual([true, true, true, false, false]);
  });
});

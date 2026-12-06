import { beforeEach, describe, expect, it, vi } from "vitest";
import { audioSeconds, albumCount, bubbleImage, documentName, formatDuration, mediaDetails, mediaKindOf, placeholderText } from "./mediaDetails";
import { readChat } from "./selectors";

vi.mock("../../src/helpers/dhash", async original => ({ ...(await original<typeof import("../../src/helpers/dhash")>()), dhashFromImage: vi.fn(() => ({ hash: "00ff00ff00ff00ff" })) }));

// Mirrors the redacted WhatsApp Web DOM verified on 06/12/2026 (spec 114 §13).
const bubble = (inner: string, id = "3EB0ROW") => `<div data-id="${id}"><div data-testid="msg-container"><span data-icon="tail-in"></span>${inner}<div data-testid="msg-meta"><span title="14:05">14:05</span></div></div></div>`;
const chat = (...rows: string[]) => `<div id="main"><header><span data-testid="conversation-info-header-chat-title">Hospeda prueba</span></header>${rows.join("")}</div>`;
const EMOJI = `<img src="data:image/gif;base64,R0lGOD" width="20" height="20" alt="😀">`;
const rowOf = (html: string): HTMLElement => { document.body.innerHTML = chat(html); return document.querySelector<HTMLElement>("[data-id]")!; };
const SLIDER = `<div data-testid="ptt_audio_body"><button aria-label="Reproducir mensaje de voz"></button><div role="slider" aria-valuemax="94" aria-valuenow="0"></div><span>1:34</span></div>`;
const PDF = `<div data-testid="document-thumb" role="button" title='Ver "Hospeda_para_vendedores.pdf"'><div data-testid="document-thumb-details"><span data-icon="document-PDF-icon"></span><span dir="auto">Hospeda_para_vendedores.pdf</span><span title="12 páginas"></span><span data-testid="type" title="PDF"></span><span title="107 kB"></span></div></div>`;
const ALBUM = `<div data-testid="image-album" aria-label="Tú Álbum de archivos multimedia 9 fotos"><div data-testid="media-album-grid-cell"><img src="blob:a"></div><div data-testid="media-album-grid-cell"></div><div data-testid="media-album-grid-cell"></div><div data-testid="media-album-grid-cell"><div data-testid="media-album-overflow-count-container">+6</div></div></div>`;
const image = (width: number, src = "blob:https://web.whatsapp.com/abc") => { const img = document.createElement("img"); img.src = src; Object.defineProperty(img, "naturalWidth", { value: width }); return img; };
beforeEach(() => { document.body.innerHTML = ""; });

describe("media kind and placeholder text", () => {
  it("does not treat emoji inside text as an image and keeps the emoji text", () => {
    const row = rowOf(bubble(`<span data-testid="selectable-text" class="selectable-text copyable-text">Hola ${EMOJI}</span>`));
    expect(mediaKindOf(row)).toBeNull();
    const result = readChat(document);
    expect(result.ok && result.messages[0]).toMatchObject({ text: "Hola 😀" });
    expect(result.ok && result.messages[0]!.media).toBeUndefined();
  });
  it("keeps an emoji-only message as text, not [imagen]", () => {
    rowOf(bubble(`<span class="selectable-text">${EMOJI}</span>`));
    const result = readChat(document);
    expect(result.ok && [result.messages[0]!.text, result.messages[0]!.media]).toEqual(["😀", undefined]);
  });
  it("keeps a sticker as [sticker] without media", () => {
    const row = rowOf(bubble(`<div data-testid="sticker-container"><div data-testid="grouped-sticker-item" aria-label="Sticker con: perro"><img src="blob:s" width="120"></div></div>`));
    expect([mediaKindOf(row), placeholderText(row)]).toEqual([null, "[sticker]"]);
  });
  it("reads a PDF: file name from the card title, never size or pages", () => {
    const row = rowOf(bubble(PDF));
    expect([mediaKindOf(row), documentName(row), placeholderText(row), mediaDetails(row)]).toEqual(["document", "Hospeda_para_vendedores.pdf", "[documento: Hospeda_para_vendedores.pdf]", { fileName: "Hospeda_para_vendedores.pdf" }]);
  });
  it("falls back to the plain name span when the title is missing", () => {
    const row = rowOf(bubble(PDF.replace(/ title='Ver[^']*'/, "")));
    expect(documentName(row)).toBe("Hospeda_para_vendedores.pdf");
  });
  it("reads a voice note duration from the slider and writes [audio m:ss]", () => {
    const row = rowOf(bubble(SLIDER));
    expect([mediaKindOf(row), audioSeconds(row), placeholderText(row), mediaDetails(row)]).toEqual(["audio", 94, "[audio 1:34]", { durationSeconds: 94 }]);
  });
  it("falls back to the m:ss text of the audio body, not the message time", () => {
    const row = rowOf(bubble(`<div data-testid="ptt_audio_body"><span>0:12</span></div>`));
    expect([audioSeconds(row), placeholderText(row)]).toEqual([12, "[audio 0:12]"]);
    expect(placeholderText(rowOf(bubble(`<div data-testid="ptt_audio_body"></div>`)))).toBe("[audio]");
  });
  it("registers an album as text only, with no media", () => {
    const row = rowOf(bubble(ALBUM));
    expect([mediaKindOf(row), albumCount(row), placeholderText(row), mediaDetails(row)]).toEqual([null, 9, "[álbum: 9 fotos]", undefined]);
    const result = readChat(document);
    expect(result.ok && result.messages[0]).toMatchObject({ text: "[álbum: 9 fotos]" });
    expect(result.ok && "media" in result.messages[0]!).toBe(false);
  });
  it("counts album cells when the label has no number", () => {
    const row = rowOf(bubble(ALBUM.replace(/ aria-label="[^"]*"/, "")));
    expect(albumCount(row)).toBe(9);
  });
  it("classifies a single image and a video thumbnail", () => {
    expect(mediaKindOf(rowOf(bubble(`<div data-testid="image-thumb"><img src="data:image/jpeg;base64,AAA"></div>`)))).toBe("image");
    expect(mediaKindOf(rowOf(bubble(`<div data-testid="video-thumb"><div data-testid="media-url-provider"><img src="blob:v"></div></div>`)))).toBe("video");
  });
});

describe("image dHash", () => {
  it("hashes the largest loaded blob image and ignores the blurred placeholder", () => {
    const row = rowOf(bubble(`<div data-testid="image-thumb"><div data-testid="media-url-provider"></div></div>`));
    const holder = row.querySelector("[data-testid='media-url-provider']")!;
    holder.append(image(16, "data:image/jpeg;base64,AAA"), image(30), image(640));
    expect(bubbleImage(row)?.naturalWidth).toBe(640);
    expect(mediaDetails(row)).toEqual({ dhash: "00ff00ff00ff00ff" });
  });
  it("sends no hash when the picture is not loaded", () => {
    const row = rowOf(bubble(`<div data-testid="image-thumb"><div data-testid="media-url-provider"></div></div>`));
    row.querySelector("[data-testid='media-url-provider']")!.append(image(0));
    expect([mediaKindOf(row), mediaDetails(row)]).toEqual(["image", undefined]);
  });
  it("formats durations", () => { expect([formatDuration(94), formatDuration(5), formatDuration(600)]).toEqual(["1:34", "0:05", "10:00"]); });
});

describe("quoted replies and locations", () => {
  const quoted = (inner: string) => `<div data-testid="quoted-message" aria-label="Mensaje citado">${inner}</div>`;
  const reply = (inner: string) => bubble(`${quoted(inner)}<span data-testid="selectable-text" class="selectable-text copyable-text">Gracias</span>`);
  it("ignores an image, a PDF and a voice note inside a quoted block", () => {
    for (const inner of [`<div data-testid="image-thumb"><div data-testid="media-url-provider"></div><img src="blob:q" width="200"></div>`, PDF, SLIDER]) {
      const row = rowOf(reply(inner));
      expect([mediaKindOf(row), mediaDetails(row), placeholderText(row)]).toEqual([null, undefined, null]);
      const result = readChat(document);
      expect(result.ok && [result.messages[0]!.text, result.messages[0]!.media]).toEqual(["Gracias", undefined]);
    }
  });
  it("does not read the name, duration or album count of a quoted file for the bubble's own media", () => {
    const row = rowOf(bubble(`${quoted(PDF + SLIDER + ALBUM)}${PDF.replace(/Hospeda_para_vendedores/g, "Propio")}`));
    expect([mediaKindOf(row), documentName(row), audioSeconds(row), albumCount(row)]).toEqual(["document", "Propio.pdf", null, null]);
  });
  it("does not treat a location bubble with a map picture as an image", () => {
    const row = rowOf(bubble(`<div data-testid="location-message"><img src="blob:map" width="300"></div>`));
    expect([mediaKindOf(row), placeholderText(row)]).toEqual([null, null]);
  });
});
describe("line breaks", () => {
  it("keeps a <br> next to an emoji image", () => {
    rowOf(bubble(`<span data-testid="selectable-text" class="selectable-text copyable-text">Hola ${EMOJI}<br>Chau</span>`));
    const result = readChat(document);
    expect(result.ok && result.messages[0]!.text).toBe("Hola 😀\nChau");
  });
});


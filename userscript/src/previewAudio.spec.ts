import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscribeResponse } from "./api";
import { cachedTranscript, forgetTranscripts, playedAudioUrl, previewAudioLine, readPlayedAudio, transcriptionError } from "./previewAudio";
import type { ChatMessage } from "./selectors";

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({ externalId: "AUD1", direction: "in", text: "[audio 0:12]", sentAt: null, author: null, media: "audio", mediaInfo: { durationSeconds: 12 }, ...over });
const OK: TranscribeResponse = { ok: true, text: "Hola, ¿tienen lugar?", transcriptionId: "7a2e4d1f-6b65-4a7f-8a64-3a8b5c2d0e21" };
const blob = new Blob([new Uint8Array(10)], { type: "audio/ogg; codecs=opus" });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const buttons = (node: HTMLElement) => [...node.querySelectorAll("button")].map(item => item.textContent);
beforeEach(() => { document.body.innerHTML = ""; forgetTranscripts(); });

describe("playedAudioUrl / readPlayedAudio", () => {
  it("finds the blob audio of the same message only, and nothing before the first play", () => {
    document.body.innerHTML = `<div data-id="AUD0"><audio src="blob:other"></audio></div><div data-id="AUD1"><div data-testid="ptt_audio_body"></div></div>`;
    expect(playedAudioUrl("AUD1")).toBeNull();
    document.querySelector("[data-id='AUD1']")!.append(Object.assign(document.createElement("audio"), { src: "blob:https://web.whatsapp.com/abc" }));
    expect(playedAudioUrl("AUD1")).toBe("blob:https://web.whatsapp.com/abc");
    expect(playedAudioUrl("MISSING")).toBeNull();
  });
  it("accepts a <source> child, ignores non-blob sources and finds the audio in the list item around the row", () => {
    document.body.innerHTML = `<div role="row"><div data-id="AUD1"></div><audio><source src="blob:viasource"></audio></div>`;
    expect(playedAudioUrl("AUD1")).toBe("blob:viasource");
    document.body.innerHTML = `<div data-id="AUD1"><audio src="https://example.com/a.ogg"></audio></div>`;
    expect(playedAudioUrl("AUD1")).toBeNull();
  });
  it("reads the blob and declares audio/ogg when WhatsApp gives no audio type", async () => {
    document.body.innerHTML = `<div data-id="AUD1"><audio src="blob:x"></audio></div>`;
    const typed = await readPlayedAudio("AUD1", document, (async () => new Response(blob)) as unknown as typeof fetch);
    expect(typed!.type).toContain("audio/ogg");
    const untyped = await readPlayedAudio("AUD1", document, (async () => new Response(new Blob([new Uint8Array(3)]))) as unknown as typeof fetch);
    expect(untyped!.type).toBe("audio/ogg");
    expect(await readPlayedAudio("NOPE", document, vi.fn() as unknown as typeof fetch)).toBeNull();
  });
});

describe("previewAudioLine", () => {
  const make = (over: { locate?: () => Promise<Blob | null>; transcribe?: (audio: Blob) => Promise<TranscribeResponse>; message?: ChatMessage } = {}) => {
    const onText = vi.fn(), locate = over.locate ?? vi.fn(async () => blob), transcribe = over.transcribe ?? vi.fn(async () => OK);
    return { line: previewAudioLine({ message: over.message ?? msg(), cacheKey: "1:AUD1", locate, transcribe, onText }), onText, locate, transcribe };
  };
  it("transcribes a played audio, shows the text through onText and exposes the proof", async () => {
    const { line, onText, transcribe } = make();
    line.start(); expect(line.node.textContent).toContain("🎤 Transcribiendo…"); await flush();
    expect(onText).toHaveBeenCalledWith("Hola, ¿tienen lugar?"); expect(line.node.textContent).toContain("🎤 Audio transcripto");
    expect(line.transcript()).toEqual({ text: OK.ok && OK.text, transcriptionId: OK.ok && OK.transcriptionId });
    expect(transcribe).toHaveBeenCalledTimes(1); expect(buttons(line.node)).toEqual([]);
  });
  it("asks to play the audio when it was not played and «Volver a leer» looks again", async () => {
    let played: Blob | null = null; const { line, transcribe } = make({ locate: async () => played });
    line.start(); await flush();
    expect(line.node.textContent).toContain("Reproducí el audio en WhatsApp para transcribirlo"); expect(buttons(line.node)).toEqual(["Volver a leer"]);
    expect(line.transcript()).toBeNull(); expect(transcribe).not.toHaveBeenCalled();
    played = blob; line.node.querySelector("button")!.click(); await flush();
    expect(line.node.textContent).toContain("🎤 Audio transcripto");
  });
  it("shows the reason with «Reintentar» (never automatic) and retries once per click", async () => {
    const transcribe = vi.fn<(audio: Blob) => Promise<TranscribeResponse>>().mockResolvedValueOnce({ ok: false, reason: "timeout" }).mockResolvedValueOnce(OK);
    const { line } = make({ transcribe });
    line.start(); await flush(); await flush();
    expect(line.node.textContent).toContain(transcriptionError("timeout")); expect(buttons(line.node)).toEqual(["Reintentar"]); expect(transcribe).toHaveBeenCalledTimes(1);
    line.node.querySelector("button")!.click(); await flush(); expect(transcribe).toHaveBeenCalledTimes(2); expect(line.node.textContent).toContain("🎤 Audio transcripto");
  });
  it("offers no retry when transcription is disabled, and reports rate limit and rejected calls", async () => {
    expect(buttons(await (async () => { const { line } = make({ transcribe: async () => ({ ok: false, reason: "disabled" }) }); line.start(); await flush(); return line.node; })())).toEqual([]);
    const { line: limited } = make({ transcribe: async () => ({ ok: false, reason: "rate_limited" }) }); limited.start(); await flush();
    expect(limited.node.textContent).toContain("Llegaste al límite de transcripciones de esta hora. El audio se registra sin transcribir.");
    const { line: thrown } = make({ transcribe: async () => { throw new Error("No se pudo conectar con el CRM."); } }); thrown.start(); await flush();
    expect(thrown.node.textContent).toContain("No se pudo conectar con el CRM."); expect(buttons(thrown.node)).toEqual(["Reintentar"]); expect(thrown.transcript()).toBeNull();
  });
  it("does not double submit while working and blocks its buttons when disabled", async () => {
    let release: (value: TranscribeResponse) => void = () => {}; const transcribe = vi.fn(() => new Promise<TranscribeResponse>(resolve => { release = resolve; }));
    const { line } = make({ transcribe }); line.start(); line.start(); await flush(); expect(transcribe).toHaveBeenCalledTimes(1); release(OK); await flush();
    forgetTranscripts(); const idle = make({ locate: async () => null }); idle.line.start(); await flush(); idle.line.setDisabled(true);
    expect(idle.line.node.querySelector("button")!.disabled).toBe(true);
  });
  it("skips the upload for audios beyond 10 minutes and ignores a result that arrives after dispose", async () => {
    const { line, transcribe } = make({ message: msg({ mediaInfo: { durationSeconds: 601 } }) }); line.start(); await flush();
    expect(transcribe).not.toHaveBeenCalled(); expect(line.node.textContent).toContain(transcriptionError("too_large"));
    let release: (value: TranscribeResponse) => void = () => {}; const slow = make({ transcribe: () => new Promise<TranscribeResponse>(resolve => { release = resolve; }) });
    slow.line.start(); await flush(); slow.line.dispose(); release(OK); await flush(); expect(slow.onText).not.toHaveBeenCalled();
  });
  it("reuses a remembered transcript instead of paying for the same voice note again", async () => {
    const first = make(); first.line.start(); await flush(); expect(cachedTranscript("1:AUD1")).toEqual(first.line.transcript());
    const again = make(); expect(again.line.transcript()?.text).toBe("Hola, ¿tienen lugar?"); again.line.start(); await flush(); expect(again.transcribe).not.toHaveBeenCalled(); expect(again.onText).toHaveBeenCalled();
    expect(cachedTranscript("1:AUD1", Date.now() + 24 * 3600_000)).toBeNull();
  });
});

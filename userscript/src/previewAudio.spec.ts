import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscribeResponse } from "./api";
import { cachedTranscript, forgetPlayed, forgetTranscripts, installAudioCapture, limiter, playedAudioUrl, previewAudioLine, readPlayedAudio, rememberPlayed, transcriptionError } from "./previewAudio";
import type { ChatMessage } from "./selectors";

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({ externalId: "AUD1", direction: "in", text: "[audio 0:12]", sentAt: null, author: null, media: "audio", mediaInfo: { durationSeconds: 12 }, ...over });
const OK: TranscribeResponse = { ok: true, text: "Hola, ¿tienen lugar?", transcriptionId: "7a2e4d1f-6b65-4a7f-8a64-3a8b5c2d0e21" };
const blob = new Blob([new Uint8Array(10)], { type: "audio/ogg; codecs=opus" });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const buttons = (node: HTMLElement) => [...node.querySelectorAll("button")].map(item => item.textContent);
beforeEach(() => { document.body.innerHTML = ""; forgetTranscripts(); forgetPlayed(); });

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
    expect(cachedTranscript("1:AUD1")).toEqual({ text: "Hola, ¿tienen lugar?", transcriptionId: OK.ok ? OK.transcriptionId : "" });
  });
  it("reuses a remembered transcript instead of paying for the same voice note again", async () => {
    const first = make(); first.line.start(); await flush(); expect(cachedTranscript("1:AUD1")).toEqual(first.line.transcript());
    const again = make(); expect(again.line.transcript()?.text).toBe("Hola, ¿tienen lugar?"); again.line.start(); await flush(); expect(again.transcribe).not.toHaveBeenCalled(); expect(again.onText).toHaveBeenCalled();
    expect(cachedTranscript("1:AUD1", Date.now() + 24 * 3600_000)).toBeNull();
  });
});

describe("installAudioCapture (a detached Audio plays the note, verified in WhatsApp Web)", () => {
  const row = (id: string, label = "Reproducir mensaje de voz") => `<div data-id="${id}"><div data-testid="ptt_audio_body"><button aria-label="${label}"></button></div></div>`;
  const detached = (url: string) => { const audio = new Audio(); Object.defineProperty(audio, "currentSrc", { value: url }); return audio; };
  it("attributes a detached play() to the row whose button was clicked, calls through, is idempotent and never throws", async () => {
    const original = vi.fn(async () => {}); window.HTMLMediaElement.prototype.play = original;
    installAudioCapture(window); const hooked = window.HTMLMediaElement.prototype.play; installAudioCapture(window); expect(window.HTMLMediaElement.prototype.play).toBe(hooked);
    document.body.innerHTML = `<div id="main">${row("AUD1")}${row("AUD2")}</div>`;
    expect(playedAudioUrl("AUD1")).toBeNull();
    document.querySelector<HTMLElement>("[data-id='AUD1'] button")!.click();
    await detached("blob:https://web.whatsapp.com/one").play();
    expect(original).toHaveBeenCalledTimes(1); expect(playedAudioUrl("AUD1")).toBe("blob:https://web.whatsapp.com/one"); expect(playedAudioUrl("AUD2")).toBeNull();
    // A non-blob source and a play without a known row record nothing and still call through.
    forgetPlayed(); await detached("https://example.com/x.mp3").play(); await new Audio().play();
    expect(original).toHaveBeenCalledTimes(3); expect(playedAudioUrl("AUD1")).toBeNull();
  });
  it("falls back to the row whose button reads «Pausar» when no click was seen", async () => {
    document.body.innerHTML = `<div id="main">${row("AUD1")}${row("AUD2", "Pausar mensaje de voz")}</div>`;
    await detached("blob:https://web.whatsapp.com/two").play();
    expect(playedAudioUrl("AUD2")).toBe("blob:https://web.whatsapp.com/two"); expect(playedAudioUrl("AUD1")).toBeNull();
  });
  it("gives no message the sounds of two notes clicked before either played, nor a video's", async () => {
    document.body.innerHTML = `<div id="main">${row("AUD1")}${row("AUD2")}</div>`; const click = (id: string) => document.querySelector<HTMLElement>(`[data-id='${id}'] button`)!.click();
    click("AUD1"); click("AUD2"); await detached("blob:one").play(); await detached("blob:two").play();
    expect(playedAudioUrl("AUD1")).toBeNull(); expect(playedAudioUrl("AUD2")).toBeNull();
    // The first click is too old by the time a sound arrives, but it was still waiting when the second one came.
    vi.useFakeTimers(); try { click("AUD1"); vi.advanceTimersByTime(10_000); click("AUD2"); vi.advanceTimersByTime(6_000); await detached("blob:one").play(); expect(playedAudioUrl("AUD2")).toBeNull(); vi.advanceTimersByTime(15_000); } finally { vi.useRealTimers(); }
    forgetPlayed(); const video = document.createElement("video"); Object.defineProperty(video, "currentSrc", { value: "blob:video" });
    click("AUD1"); await video.play(); await detached("blob:one").play(); expect(playedAudioUrl("AUD1")).toBe("blob:one");
  });
  it("does not give the next note, which WhatsApp starts by itself, to the note that was clicked", async () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = `<div id="main">${row("AUD1")}${row("AUD2")}</div>`;
      const button = (id: string) => document.querySelector<HTMLElement>(`[data-id='${id}'] button`)!;
      button("AUD1").click(); await detached("blob:one").play(); button("AUD1").setAttribute("aria-label", "Pausar mensaje de voz");
      // The first one ends: the second starts while the first button still reads «Pausar»; the label moves a moment later.
      await detached("blob:two").play(); expect(playedAudioUrl("AUD1")).toBe("blob:one"); expect(playedAudioUrl("AUD2")).toBeNull();
      button("AUD1").setAttribute("aria-label", "Reproducir mensaje de voz"); button("AUD2").setAttribute("aria-label", "Pausar mensaje de voz"); vi.advanceTimersByTime(400);
      expect(playedAudioUrl("AUD1")).toBe("blob:one"); expect(playedAudioUrl("AUD2")).toBe("blob:two");
      // Pausing is not a request to play: the click does not claim the next sound.
      forgetPlayed(); button("AUD2").click(); button("AUD2").setAttribute("aria-label", "Reproducir mensaje de voz"); await detached("blob:three").play(); vi.advanceTimersByTime(400);
      expect(playedAudioUrl("AUD2")).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it("keeps a bounded map and reads the blob with the page fetch when the sandbox fetch fails", async () => {
    for (let i = 0; i < 70; i++) rememberPlayed(`M${i}`, `blob:${i}`);
    expect(playedAudioUrl("M0")).toBeNull(); expect(playedAudioUrl("M69")).toBe("blob:69");
    const fromPage = await readPlayedAudio("M69", document, (async () => { throw new TypeError("blocked"); }) as unknown as typeof fetch, (async () => new Response(blob)) as unknown as typeof fetch);
    expect(fromPage!.type).toContain("audio/ogg");
    await expect(readPlayedAudio("M69", document, (async () => { throw new TypeError("blocked"); }) as unknown as typeof fetch, null)).rejects.toThrow("blocked");
  });
});

describe("queue and remembered failures", () => {
  it("limiter runs at most N tasks at once", async () => {
    const run = limiter(2); let active = 0, peak = 0;
    await Promise.all([1, 2, 3, 4, 5].map(() => run(async () => { active++; peak = Math.max(peak, active); await flush(); active--; })));
    expect(peak).toBe(2);
  });
  it("lines share a queue so four played audios never exceed two uploads at once", async () => {
    const schedule = limiter(2); let active = 0, peak = 0;
    const lines = [1, 2, 3, 4].map(n => previewAudioLine({ message: msg({ externalId: `Q${n}` }), cacheKey: `q:${n}`, locate: async () => blob, onText: () => {}, schedule, transcribe: async () => { active++; peak = Math.max(peak, active); await flush(); active--; return OK; } }));
    await Promise.all(lines.map(line => line.start())); expect(peak).toBe(2); expect(lines.every(line => line.transcript() !== null)).toBe(true);
  });
  it("does not upload again after a deterministic failure on reopening, but «Reintentar» does", async () => {
    const transcribe = vi.fn<(audio: Blob) => Promise<TranscribeResponse>>().mockResolvedValueOnce({ ok: false, reason: "empty" }).mockResolvedValueOnce(OK);
    const first = previewAudioLine({ message: msg(), cacheKey: "f:1", locate: async () => blob, transcribe, onText: () => {} }); await first.start();
    expect(first.node.textContent).toContain(transcriptionError("empty")); first.dispose();
    const second = previewAudioLine({ message: msg(), cacheKey: "f:1", locate: async () => blob, transcribe, onText: () => {} }); await second.start();
    expect(transcribe).toHaveBeenCalledTimes(1); expect(second.node.textContent).toContain(transcriptionError("empty"));
    second.node.querySelector("button")!.click(); await flush(); await flush(); expect(transcribe).toHaveBeenCalledTimes(2); expect(second.node.textContent).toContain("🎤 Audio transcripto");
  });
  it("does not remember transient failures", async () => {
    const transcribe = vi.fn<(audio: Blob) => Promise<TranscribeResponse>>().mockResolvedValue({ ok: false, reason: "provider_busy" });
    for (let i = 0; i < 2; i++) { const line = previewAudioLine({ message: msg(), cacheKey: "t:1", locate: async () => blob, transcribe, onText: () => {} }); await line.start(); line.dispose(); }
    expect(transcribe).toHaveBeenCalledTimes(2);
  });
});

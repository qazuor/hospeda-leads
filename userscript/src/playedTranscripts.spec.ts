import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerBatch, transcribeAudio, type TranscribeResponse } from "./api";
import { forgetHandled, PlayedAudioTranscriber } from "./playedTranscripts";
import { cachedTranscript, forgetPlayed, forgetTranscripts, rememberPlayed, rememberTranscript, transcriptionRuns } from "./previewAudio";
import { cacheAccepted } from "./register";
import { readChat, type ChatMessage } from "./selectors";

vi.mock("./api", async original => ({ ...(await original<typeof import("./api")>()), registerBatch: vi.fn(), transcribeAudio: vi.fn() }));
vi.mock("./selectors", async original => ({ ...(await original<typeof import("./selectors")>()), readChat: vi.fn() }));

const PROOF = "7a2e4d1f-6b65-4a7f-8a64-3a8b5c2d0e21";
const ok = (applied: boolean): TranscribeResponse => ({ ok: true, text: "Hola, ¿tienen lugar?", transcriptionId: PROOF, applied });
const note = (over: Partial<ChatMessage> = {}): ChatMessage => ({ externalId: "AUD1", direction: "in", text: "[audio 0:12]", sentAt: "2026-12-22T12:00:00.000Z", author: null, media: "audio", mediaInfo: { durationSeconds: 12 }, ...over });
const chat = (messages: ChatMessage[]) => vi.mocked(readChat).mockReturnValue({ ok: true, title: "Hotel", phone: "5493442000001", code: "H12", group: false, messages } as ReturnType<typeof readChat>);
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
let current: boolean, onDone: ReturnType<typeof vi.fn>, onError: ReturnType<typeof vi.fn>, seconds: number | null, active: PlayedAudioTranscriber | null;
const start = () => { active = new PlayedAudioTranscriber({ base: "b", token: "t", accountId: "12", since: "2026-12-20T00:00:00.000Z", isCurrent: () => current, onDone, onError, seconds: async () => seconds }); active.start(); return active; };

beforeEach(() => {
  const gm = new Map<string, unknown>(); vi.stubGlobal("GM_getValue", (key: string, fallback: unknown) => gm.get(key) ?? fallback); vi.stubGlobal("GM_setValue", (key: string, value: unknown) => gm.set(key, value));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob([new Uint8Array(10)], { type: "audio/ogg" }))));
  forgetTranscripts(); forgetPlayed(); forgetHandled(); current = true; onDone = vi.fn(); onError = vi.fn(); seconds = 12; chat([note()]); vi.mocked(transcribeAudio).mockResolvedValue(ok(true));
});
afterEach(() => { active?.stop(); active = null; vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("PlayedAudioTranscriber", () => {
  it("transcribes a note when it plays and pays once, however many times it plays", async () => {
    start(); expect(transcribeAudio).not.toHaveBeenCalled();
    rememberPlayed("AUD1", "blob:one"); rememberPlayed("AUD1", "blob:one"); await flush(); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1); expect(vi.mocked(transcribeAudio).mock.calls[0]![2]).toMatchObject({ accountId: "12", externalId: "AUD1", durationSeconds: 12 });
    expect(registerBatch).not.toHaveBeenCalled(); expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("includes the notes played before it started", async () => {
    rememberPlayed("AUD1", "blob:one"); start(); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1);
  });
  it("sends the message again with the proof when it was registered meanwhile", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue(ok(false)); vi.mocked(registerBatch).mockResolvedValue({ results: [{ externalId: "AUD1", status: "duplicate", applied: true }] });
    const transcriber = start(); rememberPlayed("AUD1", "blob:one"); await flush();
    // Not in the CRM yet: the automatic registration will send it with the transcript.
    expect(registerBatch).not.toHaveBeenCalled(); expect(cachedTranscript("12:AUD1")).toEqual({ text: "Hola, ¿tienen lugar?", transcriptionId: PROOF });
    cacheAccepted([{ externalId: "AUD1", status: "created" }]); await transcriber.settle("AUD1"); await transcriber.settle("AUD1");
    expect(registerBatch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(registerBatch).mock.calls[0]![2]).toMatchObject({ accountId: "12", automatic: true, messages: [{ externalId: "AUD1", text: "Hola, ¿tienen lugar?", mediaInfo: { transcribed: true, transcriptionId: PROOF } }] });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("never uses a sound whose length is unknown or not the message's", async () => {
    start(); for (const value of [40, null]) { seconds = value; rememberPlayed("AUD1", "blob:other"); await flush(); }
    seconds = 12; chat([note({ mediaInfo: undefined })]); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).not.toHaveBeenCalled(); expect(onError).toHaveBeenCalledTimes(3);
  });
  it("does not repeat work or notices when the chat is opened again", async () => {
    start(); rememberPlayed("AUD1", "blob:one"); await flush(); active!.stop(); cacheAccepted([{ externalId: "AUD1", status: "created" }]); start(); await flush();
    expect(registerBatch).not.toHaveBeenCalled(); expect(onDone).toHaveBeenCalledTimes(1);
    // A failed attempt waits for a new play.
    chat([note({ externalId: "AUD2" })]); vi.mocked(transcribeAudio).mockResolvedValue({ ok: false, reason: "timeout" }); rememberPlayed("AUD2", "blob:two"); await flush(); active!.stop(); start(); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(2);
  });
  it("stays silent when the CRM has nothing to complete", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue({ ok: false, reason: "not_needed" }); start(); rememberPlayed("AUD1", "blob:one"); await flush(); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1); expect(onDone).not.toHaveBeenCalled(); expect(onError).not.toHaveBeenCalled();
    chat([note({ externalId: "AUD3" })]); vi.mocked(transcribeAudio).mockResolvedValue(ok(false)); cacheAccepted([{ externalId: "AUD3", status: "created" }]); vi.mocked(registerBatch).mockResolvedValue({ results: [{ externalId: "AUD3", status: "duplicate" }] });
    rememberPlayed("AUD3", "blob:three"); await flush(); expect(registerBatch).toHaveBeenCalledTimes(1); expect(onDone).not.toHaveBeenCalled();
  });
  it("keeps the transcript when the CRM could not save it and tries again on the next play", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue(ok(false)); cacheAccepted([{ externalId: "AUD1", status: "created" }]);
    vi.mocked(registerBatch).mockResolvedValueOnce({ results: [{ externalId: "AUD1", status: "rejected" }] }).mockResolvedValue({ results: [{ externalId: "AUD1", status: "duplicate", applied: true }] });
    start(); rememberPlayed("AUD1", "blob:one"); await flush(); expect(onDone).not.toHaveBeenCalled(); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1); expect(registerBatch).toHaveBeenCalledTimes(2); expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("waits for the preview when it is transcribing the same note", async () => {
    let release = () => {}; transcriptionRuns.set("12:AUD1", new Promise<void>(resolve => { release = resolve; }));
    start(); rememberPlayed("AUD1", "blob:one"); await flush(); rememberTranscript("12:AUD1", { text: "Hola", transcriptionId: PROOF }); release(); await flush();
    expect(transcribeAudio).not.toHaveBeenCalled();
  });
  it("ignores notes older than the automatic registration, too long, of another chat or after stop", async () => {
    chat([note({ externalId: "OLD", sentAt: "2026-12-01T00:00:00.000Z" }), note({ externalId: "NOTIME", sentAt: null }), note({ externalId: "LONG", mediaInfo: { durationSeconds: 601 } }), note()]);
    const transcriber = start(); for (const id of ["OLD", "NOTIME", "LONG", "MISSING"]) rememberPlayed(id, `blob:${id}`);
    current = false; rememberPlayed("AUD1", "blob:one"); current = true; transcriber.stop(); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).not.toHaveBeenCalled();
  });
  it("tells the seller about a failure and retries on the next play, except when it would fail the same way", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue({ ok: false, reason: "timeout" }); start();
    rememberPlayed("AUD1", "blob:one"); await flush(); expect(onError).toHaveBeenCalledWith("La transcripción tardó demasiado.");
    vi.mocked(transcribeAudio).mockResolvedValue({ ok: false, reason: "empty" }); rememberPlayed("AUD1", "blob:one"); await flush(); rememberPlayed("AUD1", "blob:one"); await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(2);
  });
});

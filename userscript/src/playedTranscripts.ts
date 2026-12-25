import { registerBatch, transcribeAudio, type TranscribeFailure } from "./api";
import { AUDIO_MAX_BYTES, AUDIO_MAX_SECONDS, cachedTranscript, transcriptionRuns, knownFailure, onAudioPlayed, playedAudioUrl, readPlayedAudio, rememberFailure, rememberTranscript, transcriptionError, transcriptionQueue, withTranscript } from "./previewAudio";
import { getCachedIds, registrationMessages } from "./register";
import { readChat, type ChatMessage } from "./selectors";

/** A voice note whose sound lasts this much more or less than its message says belongs to another message. */
export const DURATION_TOLERANCE_SECONDS = 1;
const DURATION_TIMEOUT_MS = 5000;
const UNVERIFIED = "No pude comprobar que el sonido sea de ese audio, así que no lo transcribí. Reproducilo de nuevo.";
/** By business and message, for the whole visit: changing chats creates a new transcriber, and coming back must not repeat work or notices. */
const handled = new Set<string>(), attempted = new Set<string>();
export const forgetHandled = (): void => { handled.clear(); attempted.clear(); transcriptionRuns.clear(); };

/** Seconds of a clip, or null when the browser cannot tell in time. Only reads the metadata: nothing sounds. */
export function clipSeconds(blob: Blob): Promise<number | null> {
  return new Promise(resolve => {
    const audio = new Audio(), url = URL.createObjectURL(blob);
    const done = (value: number | null) => { window.clearTimeout(timer); audio.onloadedmetadata = audio.onerror = null; URL.revokeObjectURL(url); resolve(value); };
    const timer = window.setTimeout(() => done(null), DURATION_TIMEOUT_MS);
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null); audio.onerror = () => done(null);
    audio.preload = "metadata"; audio.src = url;
  });
}

type Options = {
  base: string; token: string; accountId: string; /** Start of the automatic registration: an older note is not in the CRM, so nothing is spent on it. */ since: string;
  isCurrent: () => boolean; /** The CRM message now shows the text. */ onDone: () => void; onError: (message: string) => void;
  seconds?: (blob: Blob) => Promise<number | null>;
};

/**
 * With the automatic registration on, a voice note is saved as «[audio 0:12]» seconds after it arrives, before anybody plays it. This
 * transcribes each note the seller plays in that chat (never plays or downloads one by itself) and completes the message: the CRM does it
 * when it transcribes; if the message was being registered at that moment, it is sent again and the CRM completes the duplicate.
 */
export class PlayedAudioTranscriber {
  private stopped = false; private unsubscribe: (() => void) | null = null;
  private readonly working = new Set<string>();
  constructor(private readonly options: Options) {}
  private key(externalId: string): string { return `${this.options.accountId}:${externalId}`; }
  private live(): boolean { return !this.stopped && this.options.isCurrent(); }
  private notes(): ChatMessage[] {
    const chat = readChat(); if (!chat.ok) return [];
    return chat.messages.filter(m => m.media === "audio" && !!m.sentAt && new Date(m.sentAt) >= new Date(this.options.since));
  }
  start(): void {
    this.stopped = false; this.unsubscribe?.();
    this.unsubscribe = onAudioPlayed(id => { void this.run(id); });
    // Notes played while the panel was still looking up the business.
    if (this.live()) for (const note of this.notes()) if (playedAudioUrl(note.externalId) && (cachedTranscript(this.key(note.externalId)) || !attempted.has(this.key(note.externalId)))) void this.run(note.externalId);
  }
  stop(): void { this.stopped = true; this.unsubscribe?.(); this.unsubscribe = null; }
  async run(externalId: string): Promise<void> {
    if (!this.live() || this.working.has(externalId) || handled.has(this.key(externalId))) return;
    const note = this.notes().find(m => m.externalId === externalId); if (!note) return;
    if (cachedTranscript(this.key(externalId))) { await this.settle(externalId); return; }
    const seconds = note.mediaInfo?.durationSeconds ?? null, key = this.key(externalId);
    const other = transcriptionRuns.get(key); if (other) { await other; await this.settle(externalId); return; }
    if (knownFailure(key) || (seconds !== null && seconds > AUDIO_MAX_SECONDS)) return;
    this.working.add(externalId);
    const running = this.transcribe(externalId, seconds); transcriptionRuns.set(key, running);
    try { await running; } finally { transcriptionRuns.delete(key); this.working.delete(externalId); }
    await this.settle(externalId);
  }
  /** Never throws. The length of the sound must be known and match the message's: a text in the wrong message is worse than none. */
  private async transcribe(externalId: string, seconds: number | null): Promise<void> {
    const key = this.key(externalId);
    try {
      await transcriptionQueue(async () => {
        if (!this.live() || cachedTranscript(key)) return;
        attempted.add(key);
        const audio = await readPlayedAudio(externalId); if (!audio || audio.size > AUDIO_MAX_BYTES) return;
        const real = seconds === null ? null : await (this.options.seconds ?? clipSeconds)(audio);
        if (real === null || Math.abs(real - seconds!) > DURATION_TOLERANCE_SECONDS) { if (this.live()) this.options.onError(UNVERIFIED); return; }
        const response = await transcribeAudio(this.options.base, this.options.token, { accountId: this.options.accountId, externalId, durationSeconds: seconds, audio, automatic: true });
        if (!response.ok) { if (response.reason === "not_needed") handled.add(key); else this.fail(externalId, response.reason); return; }
        rememberTranscript(key, { text: response.text, transcriptionId: response.transcriptionId });
        if (response.applied) this.finish(externalId);
      });
    } catch (error) { if (this.live()) this.options.onError(`${error instanceof Error && error.message ? error.message : transcriptionError("provider_error")} Reproducilo de nuevo para reintentar.`); }
  }
  /** Completes a message that is already in the CRM and whose transcript is known here but not there. Also called after each automatic batch. */
  async settle(externalId: string): Promise<void> {
    const transcript = cachedTranscript(this.key(externalId));
    if (!transcript || !this.live() || handled.has(this.key(externalId)) || this.working.has(externalId) || !getCachedIds().includes(externalId)) return;
    const chat = readChat(), note = this.notes().find(m => m.externalId === externalId); if (!chat.ok || !note) return;
    this.working.add(externalId);
    try {
      const { results } = await registerBatch(this.options.base, this.options.token, { accountId: this.options.accountId, chat: { title: chat.title, phone: chat.phone }, messages: registrationMessages([withTranscript(note, transcript)]), automatic: true });
      const result = results.find(r => r.externalId === externalId); if (!result) return;
      // A duplicate the CRM did not complete already has its text or is not this seller's: nothing to announce and nothing to repeat.
      if (result.applied || result.status === "created") this.finish(externalId); else if (result.status === "duplicate") handled.add(this.key(externalId));
    } catch { /* The transcript stays remembered: the next play of this note tries again, without paying for it twice. */ }
    finally { this.working.delete(externalId); }
  }
  private finish(externalId: string): void { handled.add(this.key(externalId)); if (this.live()) this.options.onDone(); }
  private fail(externalId: string, reason: TranscribeFailure): void {
    rememberFailure(this.key(externalId), reason);
    if (this.live() && reason !== "disabled") this.options.onError(transcriptionError(reason));
  }
}

import { registerBatch, transcribeAudio, type TranscribeFailure } from "./api";
import { AUDIO_MAX_BYTES, AUDIO_MAX_SECONDS, cachedTranscript, knownFailure, limiter, onAudioPlayed, playedAudioUrl, readPlayedAudio, rememberFailure, rememberTranscript, transcriptionError, withTranscript } from "./previewAudio";
import { getCachedIds, registrationMessages } from "./register";
import { readChat, type ChatMessage } from "./selectors";

/** A voice note whose sound lasts this much more or less than its message says belongs to another message. */
export const DURATION_TOLERANCE_SECONDS = 2;
const DURATION_TIMEOUT_MS = 5000;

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
  private readonly working = new Set<string>(); private readonly applied = new Set<string>();
  private readonly queue = limiter(1);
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
    if (this.live()) for (const note of this.notes()) if (playedAudioUrl(note.externalId)) void this.run(note.externalId);
  }
  stop(): void { this.stopped = true; this.unsubscribe?.(); this.unsubscribe = null; }
  async run(externalId: string): Promise<void> {
    if (!this.live() || this.working.has(externalId) || this.applied.has(externalId)) return;
    const note = this.notes().find(m => m.externalId === externalId); if (!note) return;
    if (cachedTranscript(this.key(externalId))) { await this.settle(externalId); return; }
    const seconds = note.mediaInfo?.durationSeconds ?? null;
    if (knownFailure(this.key(externalId)) || (seconds !== null && seconds > AUDIO_MAX_SECONDS)) return;
    this.working.add(externalId);
    try {
      await this.queue(async () => {
        if (!this.live()) return;
        const audio = await readPlayedAudio(externalId); if (!audio || audio.size > AUDIO_MAX_BYTES) return;
        const real = seconds === null ? null : await (this.options.seconds ?? clipSeconds)(audio);
        if (real !== null && Math.abs(real - seconds!) > DURATION_TOLERANCE_SECONDS) return;
        const response = await transcribeAudio(this.options.base, this.options.token, { accountId: this.options.accountId, externalId, durationSeconds: seconds, audio });
        if (!response.ok) { this.fail(externalId, response.reason); return; }
        rememberTranscript(this.key(externalId), { text: response.text, transcriptionId: response.transcriptionId });
        if (response.applied) this.finish(externalId);
      });
    } catch (error) { if (this.live()) this.options.onError(`${error instanceof Error && error.message ? error.message : transcriptionError("provider_error")} Reproducilo de nuevo para reintentar.`); }
    finally { this.working.delete(externalId); }
    await this.settle(externalId);
  }
  /** Completes a message that is already in the CRM and whose transcript is known here but not there. Also called after each automatic batch. */
  async settle(externalId: string): Promise<void> {
    const transcript = cachedTranscript(this.key(externalId));
    if (!transcript || !this.live() || this.applied.has(externalId) || this.working.has(externalId) || !getCachedIds().includes(externalId)) return;
    const chat = readChat(), note = this.notes().find(m => m.externalId === externalId); if (!chat.ok || !note) return;
    this.working.add(externalId);
    try {
      const { results } = await registerBatch(this.options.base, this.options.token, { accountId: this.options.accountId, chat: { title: chat.title, phone: chat.phone }, messages: registrationMessages([withTranscript(note, transcript)]), automatic: true });
      if (results.some(r => r.externalId === externalId && r.status !== "rejected")) this.finish(externalId);
    } catch { /* The transcript stays remembered: the next play of this note tries again, without paying for it twice. */ }
    finally { this.working.delete(externalId); }
  }
  private finish(externalId: string): void { this.applied.add(externalId); if (this.live()) this.options.onDone(); }
  private fail(externalId: string, reason: TranscribeFailure): void {
    rememberFailure(this.key(externalId), reason);
    if (this.live() && reason !== "disabled") this.options.onError(transcriptionError(reason));
  }
}

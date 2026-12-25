import type { TranscribeFailure, TranscribeResponse } from "./api";
import type { ChatMessage } from "./selectors";

/** A transcription the CRM issued for this message: the text becomes the message text and the id is the proof `register` checks (spec 114 §7.1). */
export type AudioTranscript = { text: string; transcriptionId: string };
/** The CRM transcribes up to 10 minutes (`durationSeconds` ≤ 600) and 25 MB per voice note. */
export const AUDIO_MAX_SECONDS = 600, AUDIO_MAX_BYTES = 25 * 1024 * 1024;
export const AUDIO_NOT_PLAYED = "Reproducí el audio en WhatsApp para transcribirlo";
const REASONS: Record<TranscribeFailure, string> = {
  disabled: "La transcripción no está disponible. El audio se registra sin transcribir.",
  rate_limited: "Llegaste al límite de transcripciones de esta hora. El audio se registra sin transcribir.",
  provider_busy: "El servicio de transcripción está ocupado. Probá de nuevo en unos minutos.",
  too_large: "El audio es demasiado largo para transcribirlo.",
  unsupported: "No se pudo leer el formato del audio.",
  timeout: "La transcripción tardó demasiado.",
  not_needed: "Este audio no se puede completar.",
  empty: "No se entendió nada en el audio.",
  provider_error: "No se pudo transcribir el audio.",
};
export const transcriptionError = (reason: TranscribeFailure): string => REASONS[reason];

/** The proof is valid for 24 h on the CRM; a transcript is reused (reopening the preview never pays for the same voice note twice) for 23 h. */
const CACHE_MS = 23 * 3600_000;
const cache = new Map<string, { at: number; transcript: AudioTranscript }>();
export const cachedTranscript = (key: string, now = Date.now()): AudioTranscript | null => { const hit = cache.get(key); if (!hit) return null; if (now - hit.at > CACHE_MS) { cache.delete(key); return null; } return hit.transcript; };
export const rememberTranscript = (key: string, transcript: AudioTranscript, now = Date.now()): void => { cache.set(key, { at: now, transcript }); if (cache.size > 200) cache.delete(cache.keys().next().value!); };
export const forgetTranscripts = (): void => { cache.clear(); failures.clear(); };

/** A transcribed voice note registers with its text as the message text and the CRM's proof (spec 114 §7.1); anything else goes untouched. */
export function withTranscript(message: ChatMessage, transcript: AudioTranscript | null): ChatMessage {
  if (message.media !== "audio" || !transcript) return message;
  return { ...message, text: transcript.text.slice(0, 10000), mediaInfo: { ...message.mediaInfo, transcribed: true, transcriptionId: transcript.transcriptionId } };
}

/** What the page does when a voice note plays (verified in WhatsApp Web, 06/12/2026): it calls `play()` on a DETACHED `<audio>` whose `currentSrc` is a `blob:` URL; no element enters the DOM. */
const PLAYED_MAX = 60, CLICK_WINDOW_MS = 15_000, played = new Map<string, string>();
const PTT_BUTTON = "[data-testid='ptt_audio_body'] button";
/** Clicks still waiting for their `play()`. Downloads can finish in any order, so with two different rows waiting nobody knows whose sound it is: their ids become null and those sounds are given to no message. */
let waitingClicks: { id: string | null; at: number }[] = [];
const hooked = new WeakSet<object>();
const pageWindow = (): Window & typeof globalThis => (typeof unsafeWindow !== "undefined" ? unsafeWindow : window);
const rowIdOf = (node: Element | null): string | null => { const row = node?.closest("[data-id]"); return row && row.closest("#main") ? row.getAttribute("data-id") : null; };
/** The row whose voice-note button currently reads «Pausar»: the one playing right now. */
const playingRowId = (doc: Document): string | null => { for (const button of doc.querySelectorAll<HTMLElement>(PTT_BUTTON)) if (/pausar/i.test(button.getAttribute("aria-label") || "")) { const id = rowIdOf(button); if (id) return id; } return null; };
const listeners = new Set<(id: string) => void>();
/** Calls `listener` with the message id each time a voice note plays; returns the unsubscribe. */
export const onAudioPlayed = (listener: (id: string) => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const rememberPlayed = (id: string, url: string): void => { played.delete(id); played.set(id, url); while (played.size > PLAYED_MAX) played.delete(played.keys().next().value!); for (const listener of listeners) { try { listener(id); } catch { /* never break the page */ } } };
/** Without a click the row is only a guess: WhatsApp plays the next note by itself while the previous button may still read «Pausar», so a guess never replaces another sound. */
const rememberGuess = (id: string, url: string): boolean => { const known = played.get(id); if (known && known !== url) return false; rememberPlayed(id, url); return true; };
export const forgetPlayed = (): void => { played.clear(); waitingClicks = []; };

/**
 * Starts recording which blob each voice note played from. Idempotent per window, calls the original `play()` untouched and never throws into the page:
 * a capturing click on a row's voice-note button remembers that row, and the next `play()` of a `blob:` source is attributed to it (fallback: the row
 * whose button reads «Pausar», checked at once and again shortly after, since WhatsApp updates the label after calling `play()`).
 */
export function installAudioCapture(win: Window & typeof globalThis = pageWindow()): void {
  try {
    if (hooked.has(win)) return; hooked.add(win);
    const doc = win.document;
    doc.addEventListener("click", event => { try { const button = event.target instanceof Element ? event.target.closest(PTT_BUTTON) : null, id = button ? rowIdOf(button) : null; if (!id) return; waitingClicks = waitingClicks.filter(click => click.id !== id); if (!/pausar/i.test(button!.getAttribute("aria-label") || "")) { const now = Date.now(); waitingClicks = waitingClicks.filter(click => now - click.at < CLICK_WINDOW_MS); for (const click of waitingClicks) click.id = null; waitingClicks.push({ id: waitingClicks.length ? null : id, at: now }); } } catch { /* never break the page */ } }, true);
    const proto = win.HTMLMediaElement.prototype, original = proto.play;
    proto.play = function (this: HTMLMediaElement): Promise<void> {
      try {
        const url = this.currentSrc || this.src;
        if (this.tagName === "AUDIO" && url && url.startsWith("blob:")) {
          waitingClicks = waitingClicks.filter(click => Date.now() - click.at < CLICK_WINDOW_MS);
          // One click explains one play: the next note WhatsApp starts by itself is not the clicked one.
          const waiting = waitingClicks.shift(), click = waiting?.id ?? null, now = waiting ? null : playingRowId(doc);
          if (click) rememberPlayed(click, url);
          else if (!waiting && (!now || !rememberGuess(now, url))) win.setTimeout(() => { try { const late = playingRowId(doc); if (late) rememberGuess(late, url); } catch { /* ignore */ } }, 400);
        }
      } catch { /* never break the page */ }
      return original.apply(this, arguments as unknown as []);
    };
  } catch { /* never break the page */ }
}

/**
 * The `blob:` URL of a voice note the seller already played: what {@link installAudioCapture} recorded for that message, else (secondary path) an
 * `<audio>` with a `blob:` source in the row or its list item. Null means «not played yet», not an error.
 */
export function playedAudioUrl(externalId: string, doc: Document = document): string | null {
  const known = played.get(externalId); if (known) return known;
  const row = [...doc.querySelectorAll<HTMLElement>("[data-id]")].find(node => node.getAttribute("data-id") === externalId);
  if (!row) return null;
  for (const scope of [row, row.closest("[role='row'], [role='listitem']")]) {
    for (const audio of scope?.querySelectorAll<HTMLAudioElement>("audio") ?? []) {
      const url = [audio.currentSrc, audio.getAttribute("src"), audio.querySelector("source")?.getAttribute("src")].find(value => !!value && value.startsWith("blob:"));
      if (url) return url;
    }
  }
  return null;
}

/** Reads the played audio as a Blob typed `audio/*` (WhatsApp serves `audio/ogg; codecs=opus`); a missing or odd type is declared ogg. The page's own fetch is the fallback when the sandbox's cannot read the blob. Null when not played. */
export async function readPlayedAudio(externalId: string, doc: Document = document, fetchImpl: typeof fetch = fetch, pageFetch: typeof fetch | null = typeof unsafeWindow !== "undefined" ? unsafeWindow.fetch.bind(unsafeWindow) : null): Promise<Blob | null> {
  const url = playedAudioUrl(externalId, doc); if (!url) return null;
  let blob: Blob;
  try { blob = await (await fetchImpl(url)).blob(); } catch (error) { if (!pageFetch) throw error; blob = await (await pageFetch(url)).blob(); }
  return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: "audio/ogg" });
}

/** Runs at most `limit` tasks at once; the rest wait their turn (the CRM allows 2 transcriptions in flight per user). */
export function limiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0; const waiting: (() => void)[] = [];
  return async task => { if (active >= limit) await new Promise<void>(resolve => waiting.push(resolve)); active++; try { return await task(); } finally { active--; waiting.shift()?.(); } };
}

/** Shared by the preview and the automatic transcription: together they stay within what the CRM allows per user. */
export const transcriptionQueue = limiter(2);
/** Transcriptions running now, by cache key: the preview and the automatic one wait for each other instead of paying for the same note twice. */
export const transcriptionRuns = new Map<string, Promise<void>>();

const DETERMINISTIC: readonly TranscribeFailure[] = ["empty", "unsupported", "too_large"];
const failures = new Map<string, TranscribeFailure>();
/** A failure that would repeat with the same audio (nothing said, unknown format, too large): it is not paid for again. */
export const knownFailure = (key: string): TranscribeFailure | null => failures.get(key) ?? null;
export const rememberFailure = (key: string, reason: TranscribeFailure): void => { if (DETERMINISTIC.includes(reason)) failures.set(key, reason); };

/**
 * Extra line of a voice note in the register preview (spec 114 §5.1). Outside the row's `<label>`, so its buttons never toggle the checkbox.
 * A played audio is transcribed on its own («🎤 Transcribiendo…»); otherwise the seller is asked to play it and «Volver a leer» looks again.
 * Failures show the reason and «Reintentar» (never automatic; none for a disabled provider). It never blocks the register: an untranscribed audio goes as
 * the placeholder. `locate` returns the audio or null when it was not played; `transcribe` is the CRM call; `onText` repaints the row's text.
 */
export function previewAudioLine({ message, cacheKey, locate, transcribe, onText, schedule = task => task() }: { message: ChatMessage; cacheKey: string; locate: () => Promise<Blob | null>; transcribe: (audio: Blob) => Promise<TranscribeResponse>; onText: (text: string) => void; schedule?: <T>(task: () => Promise<T>) => Promise<T> }): { node: HTMLElement; setDisabled: (disabled: boolean) => void; transcript: () => AudioTranscript | null; start: () => Promise<void>; dispose: () => void } {
  const node = document.createElement("div"); node.className = "medialine";
  type State = { kind: "idle" } | { kind: "working" } | { kind: "done" } | { kind: "error"; message: string; retry: boolean };
  let state: State = { kind: "idle" }, disabled = false, disposed = false, result: AudioTranscript | null = cachedTranscript(cacheKey);
  if (result) state = { kind: "done" };
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => { const item = document.createElement(tag); if (className) item.className = className; if (text) item.textContent = text; return item; };
  const button = (text: string, onClick: () => void) => { const item = make("button", "btn small", text); item.type = "button"; item.disabled = disabled; item.addEventListener("click", onClick); return item; };
  const paint = () => {
    if (disposed) return;
    const line = make("div", "mediachoice"), actions = make("span", "actions");
    const label = state.kind === "working" ? "🎤 Transcribiendo…" : state.kind === "done" ? "🎤 Audio transcripto" : state.kind === "error" ? state.message : AUDIO_NOT_PLAYED;
    const text = make("span", "muted", label); text.setAttribute("aria-live", "polite"); line.append(text);
    if (state.kind === "idle") actions.append(button("Volver a leer", () => void run(true)));
    else if (state.kind === "error" && state.retry) actions.append(button("Reintentar", () => void run(true)));
    line.append(actions); node.replaceChildren(line);
  };
  const fail = (reason: TranscribeFailure) => { state = { kind: "error", message: transcriptionError(reason), retry: reason !== "disabled" }; paint(); };
  /** `manual` is a click on «Reintentar» / «Volver a leer»: it bypasses the remembered deterministic failure; the automatic start never repeats one. */
  const run = async (manual = false): Promise<void> => {
    if (state.kind === "working" || state.kind === "done" || disabled) return;
    if (manual) failures.delete(cacheKey); else { const known = failures.get(cacheKey); if (known) { fail(known); return; } }
    state = { kind: "working" }; paint();
    await transcriptionRuns.get(cacheKey);
    const running = schedule(async () => {
      try {
        const ready = cachedTranscript(cacheKey);
        if (ready) { result = ready; if (disposed) return; state = { kind: "done" }; onText(ready.text); paint(); return; }
        const seconds = message.mediaInfo?.durationSeconds;
        if (seconds != null && seconds > AUDIO_MAX_SECONDS) { fail("too_large"); return; }
        const audio = await locate();
        if (disposed) return;
        if (!audio) { state = { kind: "idle" }; paint(); return; }
        if (audio.size > AUDIO_MAX_BYTES) { fail("too_large"); return; }
        const response = await transcribe(audio);
        // A transcript the CRM issued is kept even when the preview was closed meanwhile, so reopening it never pays twice; only the DOM work is skipped.
        if (response.ok) { result = { text: response.text, transcriptionId: response.transcriptionId }; rememberTranscript(cacheKey, result); }
        else rememberFailure(cacheKey, response.reason);
        if (disposed) return;
        if (response.ok) { state = { kind: "done" }; onText(response.text); paint(); return; }
        fail(response.reason);
      } catch (error) {
        if (disposed) return;
        state = { kind: "error", message: `${error instanceof Error && error.message ? error.message : "No se pudo transcribir el audio."} El audio se registra sin transcribir si seguís.`, retry: true }; paint();
      }
    });
    transcriptionRuns.set(cacheKey, running);
    try { await running; } finally { transcriptionRuns.delete(cacheKey); }
  };
  paint();
  if (result) onText(result.text);
  return { node, setDisabled: value => { disabled = value; paint(); }, transcript: () => result, start: () => run(), dispose: () => { disposed = true; } };
}

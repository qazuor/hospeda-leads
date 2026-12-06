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
  too_large: "El audio es demasiado largo para transcribirlo.",
  unsupported: "No se pudo leer el formato del audio.",
  timeout: "La transcripción tardó demasiado.",
  empty: "No se entendió nada en el audio.",
  provider_error: "No se pudo transcribir el audio.",
};
export const transcriptionError = (reason: TranscribeFailure): string => REASONS[reason];

/** The proof is valid for 24 h on the CRM; a transcript is reused (reopening the preview never pays for the same voice note twice) for 23 h. */
const CACHE_MS = 23 * 3600_000;
const cache = new Map<string, { at: number; transcript: AudioTranscript }>();
export const cachedTranscript = (key: string, now = Date.now()): AudioTranscript | null => { const hit = cache.get(key); if (!hit) return null; if (now - hit.at > CACHE_MS) { cache.delete(key); return null; } return hit.transcript; };
export const rememberTranscript = (key: string, transcript: AudioTranscript, now = Date.now()): void => { cache.set(key, { at: now, transcript }); if (cache.size > 200) cache.delete(cache.keys().next().value!); };
export const forgetTranscripts = (): void => cache.clear();

/**
 * The `blob:` URL of a voice note the seller already played. WhatsApp renders no `<audio>` until the first play, then keeps one with a `blob:` source
 * in the message row; the lookup is tolerant (the element, its `<source>`, the row or its list item) and never looks at other messages' players.
 * Null means «not played yet», not an error.
 */
export function playedAudioUrl(externalId: string, doc: Document = document): string | null {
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

/** Reads the played audio as a Blob typed `audio/*` (WhatsApp serves `audio/ogg; codecs=opus`); a missing or odd type is declared ogg. Null when not played. */
export async function readPlayedAudio(externalId: string, doc: Document = document, fetchImpl: typeof fetch = fetch): Promise<Blob | null> {
  const url = playedAudioUrl(externalId, doc); if (!url) return null;
  const blob = await (await fetchImpl(url)).blob();
  return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: "audio/ogg" });
}

/**
 * Extra line of a voice note in the register preview (spec 114 §5.1). Outside the row's `<label>`, so its buttons never toggle the checkbox.
 * A played audio is transcribed on its own («🎤 Transcribiendo…»); otherwise the seller is asked to play it and «Volver a leer» looks again.
 * Failures show the reason and «Reintentar» (never automatic; none for a disabled provider). It never blocks the register: an untranscribed audio goes as
 * the placeholder. `locate` returns the audio or null when it was not played; `transcribe` is the CRM call; `onText` repaints the row's text.
 */
export function previewAudioLine({ message, cacheKey, locate, transcribe, onText }: { message: ChatMessage; cacheKey: string; locate: () => Promise<Blob | null>; transcribe: (audio: Blob) => Promise<TranscribeResponse>; onText: (text: string) => void }): { node: HTMLElement; setDisabled: (disabled: boolean) => void; transcript: () => AudioTranscript | null; start: () => void; dispose: () => void } {
  const node = document.createElement("div"); node.className = "medialine";
  type State = { kind: "idle" } | { kind: "working" } | { kind: "done" } | { kind: "error"; message: string; retry: boolean };
  let state: State = { kind: "idle" }, disabled = false, disposed = false, result: AudioTranscript | null = cachedTranscript(cacheKey);
  if (result) state = { kind: "done" };
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => { const item = document.createElement(tag); if (className) item.className = className; if (text) item.textContent = text; return item; };
  const button = (text: string, onClick: () => void) => { const item = make("button", "btn small", text); item.type = "button"; item.disabled = disabled; item.addEventListener("click", onClick); return item; };
  const paint = () => {
    if (disposed) return;
    const line = make("div", "mediachoice"), actions = make("span", "actions"), seconds = message.mediaInfo?.durationSeconds;
    const label = state.kind === "working" ? "🎤 Transcribiendo…" : state.kind === "done" ? "🎤 Audio transcripto" : state.kind === "error" ? state.message : AUDIO_NOT_PLAYED;
    const text = make("span", "muted", label); text.setAttribute("aria-live", "polite"); line.append(text);
    if (state.kind === "idle") actions.append(button("Volver a leer", () => void run()));
    else if (state.kind === "error" && state.retry) actions.append(button("Reintentar", () => void run()));
    line.append(actions); node.replaceChildren(line);
    void seconds;
  };
  const run = async () => {
    if (state.kind === "working" || state.kind === "done" || disabled) return;
    state = { kind: "working" }; paint();
    try {
      const seconds = message.mediaInfo?.durationSeconds;
      if (seconds != null && seconds > AUDIO_MAX_SECONDS) { state = { kind: "error", message: transcriptionError("too_large"), retry: false }; paint(); return; }
      const audio = await locate();
      if (disposed) return;
      if (!audio) { state = { kind: "idle" }; paint(); return; }
      if (audio.size > AUDIO_MAX_BYTES) { state = { kind: "error", message: transcriptionError("too_large"), retry: false }; paint(); return; }
      const response = await transcribe(audio);
      if (disposed) return;
      if (response.ok) { result = { text: response.text, transcriptionId: response.transcriptionId }; rememberTranscript(cacheKey, result); state = { kind: "done" }; onText(response.text); paint(); return; }
      state = { kind: "error", message: transcriptionError(response.reason), retry: response.reason !== "disabled" }; paint();
    } catch (error) {
      if (disposed) return;
      state = { kind: "error", message: `${error instanceof Error && error.message ? error.message : "No se pudo transcribir el audio."} El audio se registra sin transcribir si seguís.`, retry: true }; paint();
    }
  };
  paint();
  if (result) onText(result.text);
  return { node, setDisabled: value => { disabled = value; paint(); }, transcript: () => result, start: () => void run(), dispose: () => { disposed = true; } };
}

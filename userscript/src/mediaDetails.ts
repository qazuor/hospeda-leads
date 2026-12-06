import { dhashFromImage } from "../../src/helpers/dhash";
import type { Media } from "./api";

/** Spec 114 §6.4: what the script reads from a media bubble and sends as `mediaInfo` (§7.1). */
export type MediaInfo = { fileName?: string; durationSeconds?: number; dhash?: string; materialId?: string; transcribed?: boolean; transcriptionId?: string; uploadId?: string };

/** A quoted reply carries a copy of the original's media: nothing inside it describes this message. */
export const QUOTED = "[data-testid^='quoted'], [aria-label*='citado' i]";
const LOCATION = "[data-testid*='location'], [data-testid*='map']";
/** Elements of the bubble itself matching `selector`, never those inside a quoted block. */
// The row itself counts too: WhatsApp puts `data-testid='image-album'` (and its label) on the `[data-id]` row of an album, not inside it.
const own = (row: Element, selector: string): Element[] => [...(row.matches(selector) ? [row] : []), ...row.querySelectorAll(selector)].filter(node => !node.closest(QUOTED));
const hasOwn = (row: Element, selector: string): boolean => own(row, selector).length > 0;

const STICKER = "[data-testid*='sticker']", ALBUM = "[data-testid='image-album']";
// Emoji inside text and link previews are images too: only a bubble's own picture counts.
const NOT_PICTURE = ".selectable-text, [data-testid='selectable-text'], [data-testid*='sticker'], [data-testid*='link-preview'], [data-testid^='quoted'], [aria-label*='citado' i]";

export const isAlbum = (row: Element): boolean => hasOwn(row, ALBUM);
export const isSticker = (row: Element): boolean => hasOwn(row, STICKER);

/** An inline `data:` icon (emoji are 20px GIFs) is not a picture of the chat. */
function tinyInline(img: HTMLImageElement): boolean {
  const declared = Number(img.getAttribute("width")) || img.naturalWidth;
  return img.src.startsWith("data:") && (img.src.startsWith("data:image/gif") || (declared > 0 && declared <= 40));
}
const bubblePictures = (row: Element): HTMLImageElement[] => [...row.querySelectorAll<HTMLImageElement>("img")].filter(img => !img.closest(NOT_PICTURE) && !tinyInline(img));

/** The kind of file the bubble carries. Albums (decision D7), stickers and emoji are not media. */
export function mediaKindOf(row: Element): Media {
  if (isAlbum(row) || isSticker(row)) return null;
  if (hasOwn(row, "[data-testid*='document'], [data-icon^='document-']")) return "document";
  if (hasOwn(row, "[data-testid*='audio'], [data-testid*='ptt'], audio")) return "audio";
  if (hasOwn(row, "[data-testid*='video'], video")) return "video";
  if (hasOwn(row, LOCATION)) return null;
  if (hasOwn(row, "[data-testid*='image'], [data-testid='media-url-provider']") || bubblePictures(row).some(img => img.src.startsWith("blob:"))) return "image";
  return null;
}

/** File name of a document bubble: the card's title (`Ver "name.pdf"`), else its plain name span. Never the size or the pages. */
export function documentName(row: Element): string | null {
  const thumb = own(row, "[data-testid='document-thumb']")[0], title = thumb?.getAttribute("title")?.match(/["“](.+)["”]\s*$/)?.[1]?.trim();
  if (title) return title.slice(0, 300);
  const details = own(row, "[data-testid='document-thumb-details']")[0] ?? thumb;
  const span = [...(details?.querySelectorAll("span") ?? [])].find(node => !node.children.length && !node.closest("[title], [data-testid='type']") && !node.hasAttribute("data-icon") && !!node.textContent?.trim());
  return span?.textContent?.trim().slice(0, 300) || null;
}

const clock = (text: string): number | null => { const match = text.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/); return match ? Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null; };
/** Length of a voice note in seconds: the player's slider max, else an `m:ss` text inside the audio body (never the message time). */
export function audioSeconds(row: Element): number | null {
  const max = Number(own(row, "[role='slider']")[0]?.getAttribute("aria-valuemax"));
  if (Number.isFinite(max) && max > 0) return Math.round(max);
  const body = own(row, "[data-testid*='audio'], [data-testid*='ptt']")[0], times: number[] = [];
  const walker = document.createTreeWalker(body ?? row, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) { if (!(node.parentElement?.closest("[data-testid='msg-meta'], " + QUOTED))) { const value = clock(node.textContent || ""); if (value !== null) times.push(value); } }
  const legacy = clock(own(row, "[data-duration]")[0]?.getAttribute("data-duration") || "");
  return times.length ? Math.max(...times) : legacy;
}
/** `94` → `1:34`. */
export const formatDuration = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Photos in an album: the count in the grid's label, else the visible cells (the last one carries the «+N» overflow, so it is not counted twice). */
export function albumCount(row: Element): number | null {
  const label = own(row, ALBUM)[0]?.getAttribute("aria-label")?.match(/(\d+)(?!.*\d)/)?.[1];
  if (label) return Number(label);
  const cells = own(row, "[data-testid='media-album-grid-cell']").length, overflow = own(row, "[data-testid='media-album-overflow-count-container']")[0];
  if (!cells) return null;
  const extra = Number(overflow?.textContent?.match(/\d+/)?.[0] ?? 0);
  return extra ? cells - (overflow?.closest("[data-testid='media-album-grid-cell']") ? 1 : 0) + extra : cells;
}

/** The loaded picture of an image bubble: the largest `blob:` image (the blurred `data:` placeholder is never used). */
export function bubbleImage(row: Element): HTMLImageElement | null {
  return bubblePictures(row).filter(img => img.src.startsWith("blob:") && img.naturalWidth > 40).sort((a, b) => b.naturalWidth - a.naturalWidth)[0] ?? null;
}
const hashes = new WeakMap<HTMLImageElement, string>();
/** dHash of the bubble's picture, or null when it is not loaded or the canvas cannot read it (no hash is sent then). */
export function imageHash(row: Element): string | null {
  const image = bubbleImage(row); if (!image) return null;
  const known = hashes.get(image); if (known) return known;
  const hash = dhashFromImage({ image })?.hash ?? null; if (hash) hashes.set(image, hash);
  return hash;
}

/** `mediaInfo` for a media bubble (§7.1): document → fileName, image → dhash, audio → durationSeconds. Undefined when nothing was read. */
export function mediaDetails(row: Element): MediaInfo | undefined {
  const kind = mediaKindOf(row), info: MediaInfo = {};
  if (kind === "document") { const fileName = documentName(row); if (fileName) info.fileName = fileName; }
  else if (kind === "image") { const dhash = imageHash(row); if (dhash) info.dhash = dhash; }
  else if (kind === "audio") { const seconds = audioSeconds(row); if (seconds !== null && seconds <= 3600) info.durationSeconds = seconds; }
  return Object.keys(info).length ? info : undefined;
}

/** Fixed text of a bubble without its own text (§8: the register text is never invented). Null for plain text and location. */
export function placeholderText(row: Element): string | null {
  if (isAlbum(row)) { const count = albumCount(row); return count ? `[álbum: ${count} fotos]` : "[álbum]"; }
  if (isSticker(row)) return "[sticker]";
  const kind = mediaKindOf(row);
  if (kind === "audio") { const seconds = audioSeconds(row); return `[audio${seconds !== null ? ` ${formatDuration(seconds)}` : ""}]`; }
  if (kind === "video") return "[video]";
  if (kind === "document") return `[documento: ${documentName(row) || "archivo"}]`;
  if (kind === "image") return "[imagen]";
  return null;
}

import { normalizePhone, parseCode } from "./parse";
import { QUOTED, mediaDetails, mediaKindOf, placeholderText, type MediaInfo } from "./mediaDetails";

export type ChatMessage = { externalId: string; direction: "in" | "out"; text: string; sentAt: string | null; author: string | null; media?: import("./api").Media; mediaInfo?: MediaInfo };
export function outboundDeliveryState(row:Element):"pending"|"failed"|"sent" { if(row.querySelector("[data-icon*='error'], [data-testid='msg-error']"))return "failed";if(row.querySelector("[data-icon='msg-time']"))return "pending";return "sent"; }
export type ChatRead = { ok: true; title: string; phone: string | null; code: string | null; group: false; messages: ChatMessage[] } | { ok: false; reason: "unsupported-group" | "unreadable" };

export function getConversationPanel(doc: Document = document): HTMLElement | null { return doc.querySelector<HTMLElement>("#main"); }
export function getAppRoot(doc: Document = document): HTMLElement { return doc.querySelector<HTMLElement>("#app") || doc.body; }
export function getConversationHeader(doc: Document = document): HTMLElement | null { return getConversationPanel(doc)?.querySelector<HTMLElement>("header") || null; }
export function getWhatsAppComposer(doc:Document=document):HTMLElement|null{return doc.querySelector<HTMLElement>("footer [contenteditable='true']");}
export const getCaptionEditor=(doc:Document=document):HTMLElement|null=>[...doc.querySelectorAll<HTMLElement>("[data-testid='media-caption-input-container'] [contenteditable='true'][role='textbox'], [contenteditable='true'][role='textbox']")].find(editor=>!editor.closest("footer")&&editor.getClientRects().length>0)||null;
export const getMediaSendButton=(doc:Document=document):HTMLElement|null=>doc.querySelector<HTMLElement>("[aria-label='Enviar 1 seleccionado']");
export const getMediaCloseButton=(doc:Document=document):HTMLElement|null=>doc.querySelector<HTMLElement>("[data-testid='drawer-middle'] [aria-label='Cerrar']")||doc.querySelector<HTMLElement>("[aria-label='Cerrar']");
export const getDiscardDialog=(doc:Document=document):HTMLElement|null=>[...doc.querySelectorAll<HTMLElement>("[role='dialog']")].find(dialog=>{const labels=[...dialog.querySelectorAll("button")].map(button=>button.textContent?.trim());return labels.includes("Descartar")&&labels.includes("Cancelar");})||null;
export const mediaPreviewOpen=(doc:Document=document):boolean=>!!doc.querySelector("[data-testid='drawer-middle'] [data-testid='media-caption-input-container']")||!!getCaptionEditor(doc);
export function phoneDigits(phone:string|null):string{return(phone||"").replace(/\D/g,"");}
/** Like the CRM's phone search: the same number in another format shares its last 8 digits, also when stored with the local "15" after the area code. */
const phoneKeys=(digits:string)=>new Set([digits,digits.replace(/^(\d*?\d{2,4})15(\d{6,8})$/,"$1$2")].map(value=>value.slice(-8)));
/** Preserve the text-paste rule: saved-name chats often hide their phone, so an unreadable phone must not block an attach. The captured header title/data-id identity is re-validated after download and guards against a chat switch. */
export function chatMatchesRecipient(chatPhone:string|null,recipient:string):boolean{const chat=phoneDigits(chatPhone),target=phoneDigits(recipient);if(chat.length<8||target.length<8)return true;const keys=phoneKeys(target);return [...phoneKeys(chat)].some(key=>keys.has(key));}
const composerText=(editor:HTMLElement)=>editor.innerText||editor.textContent||"";
/** Compared without whitespace: WhatsApp's editor turns line breaks into paragraphs, so its text spacing differs from the source. */
export const holdsText=(editor:HTMLElement,text:string)=>composerText(editor).replace(/\s+/g,"").includes(text.replace(/\s+/g,""));
/** The composer holds exactly `text` (spacing aside): nothing typed before or after it. */
export const composerEquals=(editor:HTMLElement,text:string)=>!!text.trim()&&composerText(editor).replace(/\s+/g,"")===text.replace(/\s+/g,"");
/** Selects everything in the composer and deletes it, as the seller would with Ctrl+A and Delete. True when it ends up empty. */
export function clearComposer(editor:HTMLElement):boolean{
 editor.focus();const selection=document.getSelection();
 if(selection){const range=document.createRange();range.selectNodeContents(editor);selection.removeAllRanges();selection.addRange(range);}
 try{document.execCommand("delete");}catch{}
 return !composerText(editor).trim();
}
/**
 * Writes `text` into an empty composer, keeping its line breaks. First a native paste (what Ctrl+V does, WhatsApp's editor keeps the lines),
 * then line by line with soft line breaks (Shift+Enter semantics). Never Enter, which would send. Never over text the seller already typed.
 */
export function pasteIntoComposer(editor:HTMLElement,text:string,allowReplace=false):boolean{
 if(composerText(editor).trim()&&!allowReplace)return false;
 if(allowReplace&&composerText(editor).trim()){
  editor.focus();const range=document.createRange();range.selectNodeContents(editor);const selection=document.getSelection();selection?.removeAllRanges();selection?.addRange(range);
  try{document.execCommand("delete");}catch{}
  // Lexical may ignore execCommand after WhatsApp moves a discarded caption into the footer.
  if(composerText(editor).trim())return false;
 }
 editor.focus();
 try{const data=new DataTransfer();data.setData("text/plain",text);editor.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));}catch{}
 if(holdsText(editor,text))return true;
 if(composerText(editor).trim())return false;
 text.split("\n").forEach((line,index)=>{try{if(index)document.execCommand("insertLineBreak");if(line)document.execCommand("insertText",false,line);}catch{}});
 return holdsText(editor,text);
}

/** Attributes that describe structure, not content: their values are kept (digit runs masked) so selectors can be fixed from a diagnostic. */
const STRUCTURAL_ATTRS = new Set(["data-testid", "data-icon", "role", "dir", "data-tab", "data-virtualized"]);

export function redactedSnapshot(doc: Document = document): string {
  const main = getConversationPanel(doc);
  if (!main) return "No hay un chat abierto.";
  const snapshot = (node: Element): unknown => ({
    tag: node.tagName.toLowerCase(), classes: [...node.classList],
    attrs: [...node.attributes].map(attr => ({
      name: attr.name,
      value: attr.name === "data-id" ? attr.value.replace(/\d{4,}/g, digits => `${"*".repeat(digits.length - 3)}${digits.slice(-3)}`).replace(/_[^_]+$/, "_…") : attr.name === "data-pre-plain-text" ? "[redactado]" : attr.name === "title" ? `${attr.value.length} caracteres` : STRUCTURAL_ATTRS.has(attr.name) ? attr.value.replace(/\d{4,}/g, digits => "*".repeat(digits.length)).slice(0, 80) : attr.name,
      length: attr.name === "data-pre-plain-text" || attr.name === "title" ? attr.value.length : undefined,
    })),
    children: [...node.children].slice(0, 100).map(snapshot),
    textLength: [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).reduce((length, child) => length + (child.textContent || "").length, 0),
  });
  return JSON.stringify(snapshot(main), null, 2);
}

/** The message bubble body: WhatsApp keeps the time/author attribute and the text on an inner `.copyable-text` node, not on the row. */
function copyable(row: HTMLElement): HTMLElement { return row.matches("[data-pre-plain-text]") ? row : row.querySelector<HTMLElement>("[data-pre-plain-text]") || row; }

/** WhatsApp draws emoji as `<img alt="😀">`, which `innerText` drops: read their `alt` so an emoji-only message keeps its text. */
function textWithEmoji(node: HTMLElement): string {
  if (!node.querySelector("img[alt], br")) return node.innerText || node.textContent || "";
  const copy = node.cloneNode(true) as HTMLElement;
  // `textContent` drops `<br>` (innerText does not): keep the line break.
  copy.querySelectorAll("br").forEach(br => br.replaceWith(document.createTextNode("\n")));
  copy.querySelectorAll("img[alt]").forEach(img => img.replaceWith(document.createTextNode(img.getAttribute("alt") || "")));
  return copy.textContent || "";
}

function textOf(row: HTMLElement): string {
  // Only the message's own selectable text: `span[dir]` also matched the bubble time, and a quoted reply carries the original's text.
  const caption=row.querySelector<HTMLElement>("[data-testid='document-caption selectable-text']");
  const nodes = [...(caption?[caption]:copyable(row).querySelectorAll<HTMLElement>("[data-testid='selectable-text'], .selectable-text"))].filter(node => !node.closest(QUOTED));
  const outer = nodes.filter(node => !nodes.some(other => other !== node && other.contains(node)));
  const parts = [...new Set(outer.map(node => textWithEmoji(node).trim()).filter(Boolean))];
  if (parts.length) return parts.join(" ").trim();
  const placeholder = placeholderText(row);
  if (placeholder) return placeholder;
  return [...row.querySelectorAll("[data-testid*='location'], [data-testid*='map']")].some(node => !node.closest(QUOTED)) ? "[ubicación]" : "";
}

/** Parses `[14:05, 23/10/2026] Name: ` and the 12-hour variant `[2:05 p. m., 23/10/26] Name: ` as local time. Day comes before month. */
export function parsePrePlainText(raw: string | null): { sentAt: string | null; author: string | null } {
  const match = raw?.match(/^\[(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s*m\.?)?,\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\]\s*(.*?):\s*$/i);
  if (!match) return { sentAt: null, author: null };
  const [, rawHour, minute, meridiem, day, month, rawYear, author] = match;
  let hour = Number(rawHour);
  if (meridiem) hour = meridiem.toLowerCase() === "p" ? (hour % 12) + 12 : hour % 12;
  const year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  const date = new Date(year, Number(month) - 1, Number(day), hour, Number(minute));
  const valid = !Number.isNaN(date.getTime()) && date.getDate() === Number(day) && date.getMonth() === Number(month) - 1 && hour < 24;
  return { sentAt: valid ? date.toISOString() : null, author: author.trim() || null };
}

/** `clock` is set when the row shows only a time (voice notes, documents, albums carry no `data-pre-plain-text`): its day comes from the neighbours. */
function metadata(row: HTMLElement): { sentAt: string | null; author: string | null; clock?: string } {
 const fromAttribute=parsePrePlainText(copyable(row).getAttribute("data-pre-plain-text"));if(fromAttribute.sentAt||fromAttribute.author)return fromAttribute;
 const meta=row.querySelector<HTMLElement>("[data-testid='msg-meta']"),title=meta?.querySelector<HTMLElement>("[title]")?.getAttribute("title")||"",time=title.match(/\d{1,2}:\d{2}/)?.[0]||meta?.textContent?.match(/\d{1,2}:\d{2}/)?.[0]||[...row.querySelectorAll<HTMLElement>("span")].map(span=>span.textContent?.trim()??"").find(text=>/^\d{1,2}:\d{2}$/.test(text))||null;
 const tail=row.querySelector("[data-icon^='tail-']")?.getAttribute("data-icon");return {sentAt:time?new Date(`${new Date().toDateString()} ${time}`).toISOString():null,author:row.querySelector("[aria-label$=':']")?.getAttribute("aria-label")?.replace(/:$/,'')||(tail==="tail-out"?"Tú":null),...(time?{clock:time}:{})};
}

const minutesOf=(clock:string)=>{const [hour,minute]=clock.split(":").map(Number);return hour*60+minute;};
const localMinutes=(iso:string)=>{const date=new Date(iso);return date.getHours()*60+date.getMinutes();};
const withClock=(iso:string,clock:string)=>{const date=new Date(iso),[hour,minute]=clock.split(":").map(Number);date.setHours(hour,minute,0,0);return date.toISOString();};

/**
 * Rows that show only a time get the day of a dated neighbour instead of today's (a voice note from last week is not from today).
 * The previous dated row wins when the time does not go backwards from it; otherwise the next dated row (the chat crossed a day). With no dated
 * neighbour the row keeps today's date, as before.
 */
export function inheritDays<T extends { sentAt: string | null; clock?: string }>(rows: readonly T[]): T[] {
 const dated=rows.map(row=>row.clock?null:row.sentAt);
 return rows.map((row,index)=>{
  if(!row.clock)return row;
  const previous=dated.slice(0,index).reverse().find(Boolean)??null,next=dated.slice(index+1).find(Boolean)??null,mine=minutesOf(row.clock);
  const base=previous&&(mine>=localMinutes(previous)||!next)?previous:next??previous;
  return base?{...row,sentAt:withClock(base,row.clock)}:row;
 });
}

/** An album the account sent: WhatsApp labels it «Tú Álbum de archivos multimedia N fotos» (or «You …» in English). */
function ownAlbum(row: HTMLElement): boolean { return row.matches("[data-testid='image-album']") && /^\s*(Tú|You)\s/.test(row.getAttribute("aria-label") || ""); }

const mediaOf=(row:HTMLElement):import("./api").Media=>mediaKindOf(row);

/**
 * Message direction. The legacy id carried it (`true_`/`false_`); current WhatsApp ids are bare, so the bubble tail decides. Only the
 * first bubble of a run has a tail: the rest fall back to the side of the panel the bubble sits on. Null when nothing tells.
 */
function directionOf(row: HTMLElement, externalId: string, main: HTMLElement): "in" | "out" | null {
  if (externalId.startsWith("true_")) return "out";
  if (externalId.startsWith("false_")) return "in";
  const tail = row.querySelector("[data-icon^='tail-']")?.getAttribute("data-icon");
  if (tail === "tail-out") return "out";
  if (tail === "tail-in") return "in";
  if (row.classList.contains("message-out") || row.querySelector(".message-out")) return "out";
  if (row.classList.contains("message-in") || row.querySelector(".message-in")) return "in";
  // Albums carry an `album-…` id, no tail and no msg-container: the photo grid's side decides. The «Tú …» label is only a fallback when the
  // layout cannot be measured, because it is free text: a contact saved as «Tú …» must not turn a received album into a sent one.
  const bubble = row.querySelector<HTMLElement>("[data-testid='msg-container'], [data-testid='media-album-grid-cell']")?.getBoundingClientRect(), panel = main.getBoundingClientRect();
  if (!bubble || !bubble.width || !panel.width) return ownAlbum(row) ? "out" : null;
  return bubble.left - panel.left > panel.right - bubble.right ? "out" : "in";
}

/** The chat name in the header. A bare `[title]` is avoided: the first one is the avatar button («Información del perfil»). */
function chatTitle(header: HTMLElement | null): string {
  if (!header) return "";
  for (const selector of ["[data-testid='conversation-info-header-chat-title']", "span[dir='auto']", "span[title]"]) {
    const node = header.querySelector<HTMLElement>(selector);
    const value = (node?.getAttribute("title") || node?.innerText || node?.textContent || "").trim();
    if (value) return value;
  }
  return "";
}

export function readChat(doc: Document = document): ChatRead {
  try {
    const main = getConversationPanel(doc);
    const title = chatTitle(getConversationHeader(doc));
    if (!main || !title) return { ok: false, reason: "unreadable" };
    const rows = [...main.querySelectorAll<HTMLElement>("[data-id]")].filter(row => !row.parentElement?.closest("[data-id]"));
    const ids = rows.map(row => row.getAttribute("data-id") || "");
    if (ids.some(id => /@g\.us_/i.test(id))) return { ok: false, reason: "unsupported-group" };
    const numberTitle = /^\+?[\d\s().-]{8,}$/.test(title) ? title : null;
    const phoneId = ids.map(id => id.match(/^(?:true|false)_(\d+)@c\.us_/i)?.[1]).find(Boolean);
    const phone = normalizePhone(numberTitle || phoneId || "");
    const read = rows.flatMap(row => {
      // Without WhatsApp's message id there is no idempotency key: skip the row instead of failing the whole batch.
      const externalId = (row.getAttribute("data-id") || "").slice(0, 300);
      if (!externalId) return [];
      const direction = directionOf(row, externalId, main);
      if (!direction) return [];
      const { sentAt, author: read, clock } = metadata(row);
      // An album has no author node: it is «Tú» only once the layout (or the fallback) decided it was sent, never from its free-text label alone.
      const author = read ?? (direction === "out" && row.matches("[data-testid='image-album']") ? "Tú" : null);
      const media=mediaOf(row),mediaInfo=media?mediaDetails(row):undefined,text=textOf(row).slice(0, 10000);
      // A deleted message («Eliminaste este mensaje») has no selectable text nor media: the server rejects it as empty, so it is never offered.
      if (!text && !media) return [];
      return [{ externalId, direction, text, sentAt, author: author?.slice(0, 200) ?? null,...(media?{media}:{}),...(mediaInfo?{mediaInfo}:{}),...(clock?{clock}:{}) }];
    });
    const messages: ChatMessage[] = inheritDays(read).map(({ clock: _clock, ...message }) => message);
    // Current ids no longer name the chat: several different senders among received messages means a group.
    if (new Set(messages.filter(message => message.direction === "in" && message.author).map(message => message.author)).size > 1) return { ok: false, reason: "unsupported-group" };
    return { ok: true, title, phone, code: parseCode(title), group: false, messages };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

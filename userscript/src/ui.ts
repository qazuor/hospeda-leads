import { fetchMaterials, registerCommunicationUrl, transcribeAudio, uploadMediaCopy, type Match, type ContextResponse, type RegisterResult } from "./api";
import type { ChatMessage } from "./selectors";
import { filterCached, RegisterController, summarizeResults } from "./register";
import { sentMatchesPrepared } from "./textMatch";
import { PANEL_CSS } from "./styles";
import { LOGO_SRC } from "./logo";
import { compareSemver } from "./parse";
import { UPDATE_PROMPT_ID } from "./updatePrompt";
import { openCompose, type ComposeMode } from "./compose";
import { openAutoList } from "./autoList";
import { inboxUrl, type AutoKind } from "./autoRegister";
import { taskDay } from "./badgeCard";
import { attachPlan, attachToChat, captureAttachContext, downloadMaterialFile, pasteTextAfterClosingPreview, validateAttachContext } from "./attach";
import { emptyMaterialListing } from "./materials";
import { hasMaterialLine, previewMediaLine, type MaterialChoice, type PreviewMaterials } from "./previewMedia";
import { createImageCopy, imageOfMessage, runCopyPhase, type ImageCopy } from "./imageCopy";
import { limiter, previewAudioLine, readPlayedAudio, type AudioTranscript } from "./previewAudio";
import { composerEquals, getWhatsAppComposer, pasteIntoComposer } from "./selectors";

const ID = "hospeda-userscript-banner";
let renderAllowed = () => true;
export function setRenderGuard(guard: () => boolean): void { renderAllowed = guard; }
const OPEN_KEY = "hospeda-userscript-open", AUTO_OPEN_KEY = "hospeda-userscript-auto-open", TOKEN_KEY = "hospeda-userscript-token", THEME_KEY = "hospeda-userscript-theme";
// Messages are bound to the chat the panel was rendered for; a chat switch must never register them to the previous business.
const CHAT_CHANGED = "El chat cambió. Volvé a abrir «Registrar mensajes» en este chat.";
export const NO_MATCH = "En el CRM usá «Copiar nombre para agendar» y agendá el contacto con ese nombre. También lo reconozco si el número está cargado en el negocio.";
export const NO_CHAT = "Abrí un chat individual para ver su negocio y registrar mensajes.";
const UNREADABLE = "No pude leer este chat. Registrá a mano desde el CRM y copiá el diagnóstico para el equipo.";
const GROUP = "Los chats grupales no se registran en el CRM.";
const DO_NOT_CONTACT = "Este negocio pidió no ser contactado. Los mensajes enviados no se van a registrar.";
const NOT_YOURS = "Solo el responsable del negocio o un administrador pueden escribirle.";


export type UiOptions = {
  context: ContextResponse | null; selected: Match | null; onSelect: (match: Match) => void; register: RegisterController | null;
  unreadable?: boolean; group?: boolean; error?: string; title?: string; phone?: string | null; isCurrentChat?: () => boolean; readMessages?: () => ChatMessage[];
  lastRegistered?: string | null; onPreviewChange?: (open: boolean) => void; crmBase?: string; version?: string;
  onSaveToken?: (token: string) => void; onClearToken?: () => void; onCopyDiagnostic?: () => void;
  /** Set when the server rejected this version (HTTP 426): updating is the only way forward. */
  requiredVersion?: string | null;
  autoStatus?:string;autoKind?:AutoKind;autoFlash?:string;
  autoTodayCount?:number;
  autoPreference?:boolean;autoDisabled?:boolean;onAutoPreference?:(enabled:boolean)=>Promise<void>|void;
  badgePreference?:boolean;badgeError?:string;onBadgePreference?:(enabled:boolean)=>void;
  onRegistered?:()=>void;
};
type View = "chat" | "settings" | "preview" | "compose" | "autoList";
let view: View = "chat", editingToken = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }
type Shape = readonly [string, Record<string, string>];
/** Icons are built node by node: WhatsApp may enforce Trusted Types, where assigning markup to innerHTML throws. */
function icon(label: string, shapes: readonly Shape[], onClick: () => void): HTMLButtonElement {
  const button = el("button", "icon"), ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"); button.type = "button"; button.setAttribute("aria-label", label); button.title = label;
  for (const [name, value] of Object.entries({ width: "18", height: "18", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(name, value);
  for (const [tag, attrs] of shapes) { const shape = document.createElementNS(ns, tag); for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value); svg.append(shape); }
  button.append(svg); button.addEventListener("click", onClick); return button;
}
const GEAR: Shape[] = [["path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }], ["circle", { cx: "12", cy: "12", r: "3" }]], MINUS: Shape[] = [["path", { d: "M5 12h14" }]], CLOSE: Shape[] = [["path", { d: "M18 6 6 18M6 6l12 12" }]], BACK: Shape[] = [["path", { d: "m15 18-6-6 6-6" }]];
const hasToken = () => !!GM_getValue<string>(TOKEN_KEY, "");
const freshMessages = (options: UiOptions) => options.readMessages ? filterCached(options.readMessages()) : [];
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const timeOf = (message: ChatMessage) => message.sentAt ? new Date(message.sentAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "Sin hora";

export type Theme = "auto" | "light" | "dark";
const THEMES: readonly [Theme, string][] = [["auto", "Automático (como WhatsApp)"], ["light", "Claro"], ["dark", "Oscuro"]];
export function getTheme(): Theme { const value = GM_getValue<string>(THEME_KEY, "auto"); return value === "light" || value === "dark" ? value : "auto"; }
/** Auto follows WhatsApp's own theme (`body.dark`); before WhatsApp sets it, the system preference decides. */
export function isDark(theme: Theme = getTheme()): boolean {
  if (theme !== "auto") return theme === "dark";
  if (document.body.classList.contains("dark")) return true;
  if (document.body.classList.contains("light")) return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}
/** Re-applies the theme without re-rendering, so a WhatsApp theme switch never wipes what the seller is doing in the panel. */
export function applyTheme(): void { for (const id of [ID, UPDATE_PROMPT_ID]) document.getElementById(id)?.classList.toggle("dark", isDark()); }
/** Back to the chat view with nothing being edited, as on a fresh page load. */
export function resetPanelState(): void { view = "chat"; editingToken = false; }
export function isAutoOpen(): boolean { return GM_getValue<boolean>(AUTO_OPEN_KEY, true); }
export function setPanelOpen(open: boolean): void { GM_setValue(OPEN_KEY, open); }
/** Opens the settings view (the extension menu's "Configurar token" lands here). */
export function openSettings(): void { view = "settings"; editingToken = true; setPanelOpen(true); }
/** True while the seller is typing in the panel: re-rendering then would wipe what they wrote. */
export function isEditing(): boolean { const active = document.getElementById(ID)?.shadowRoot?.activeElement; return !!active && ["INPUT", "SELECT"].includes(active.tagName) && (active as HTMLInputElement).type !== "checkbox"; }

/** Renders the always-visible launcher and, when open, the panel. Lives on `document.body`, outside WhatsApp's React tree. */
export function renderBanner(options: UiOptions): HTMLElement {
  if (!renderAllowed()) return document.createElement("hospeda-crm");
  let host = document.getElementById(ID) as HTMLElement | null;
  // An own tag, not a div: WhatsApp's element selectors and variables must not style the host.
  if (!host) { host = document.createElement("hospeda-crm"); host.id = ID; host.attachShadow({ mode: "open" }); }
  if (view === "preview" || view === "compose" || view === "autoList") view = "chat"; // detail views belong to the chat they were opened from
  host.classList.toggle("dark", isDark());
  const root = host.shadowRoot!, open = GM_getValue<boolean>(OPEN_KEY, true);
  root.replaceChildren(el("style", undefined, PANEL_CSS), launcher(options, open));
  if (open) root.append(panel(options));
  if (!host.isConnected) document.body.append(host);
  return host;
}

const logo = (className: string) => { const image = el("img", className); image.src = LOGO_SRC; image.alt = ""; return image; };
/**
 * WhatsApp's left rail, read only for its position: the launcher is laid over it (fixed, on our own host) instead of being inserted
 * into WhatsApp's React tree, which would remove or trip over a foreign node. Null when the rail is not on screen.
 */
function railSlot(): { left: number; top: number } | null {
  const footer = document.querySelector("[data-testid='navbar-footer-section']")?.getBoundingClientRect();
  // While WhatsApp animates its loading screen the rail is drawn off screen; only a fully visible rail counts.
  return footer && footer.width > 0 && footer.left >= 0 && footer.top > 120 && footer.top + 40 <= window.innerHeight ? { left: Math.round(footer.left), top: Math.round(footer.top - 52) } : null;
}
let resizeBound = false, railTimer = 0, railDeadline = Date.now() + 15_000;
/** How long the launcher stays hidden waiting for WhatsApp's rail before it falls back to floating. Starts at page load. */
export function waitForRail(ms: number): void { railDeadline = Date.now() + ms; }
/**
 * WhatsApp draws its rail seconds after the script starts. Until it shows up (or the wait runs out) the launcher stays hidden and re-checks,
 * so it appears straight in the rail instead of floating bottom-right and jumping there.
 */
function placeLauncher(button: HTMLElement): void {
  const slot = railSlot(), waiting = !slot && Date.now() < railDeadline;
  button.classList.toggle("rail", !!slot); button.classList.toggle("waiting", waiting); button.style.left = slot ? `${slot.left}px` : ""; button.style.top = slot ? `${slot.top}px` : "";
  // Keeps following the rail: WhatsApp moves it without any event we could listen to (loading animation, layout changes).
  window.clearTimeout(railTimer);
  railTimer = window.setTimeout(() => { const current = document.getElementById(ID)?.shadowRoot?.querySelector<HTMLElement>(".launcher"); if (current) placeLauncher(current); }, waiting ? 250 : document.hidden ? 5000 : 1000);
}
function launcher(options: UiOptions, open: boolean): HTMLButtonElement {
  const fresh = freshMessages(options).length;
  const [label, tone] = !hasToken() ? ["Falta el token", "warn"] : options.unreadable ? ["No pude leer el chat", "error"] : options.error ? ["Revisá la conexión", "error"]
    : options.selected ? [`${options.selected.code}${fresh ? ` · ${plural(fresh, "nuevo", "nuevos")}` : ""}`, options.selected.doNotContact || options.selected.restrictionActive ? "error" : "ok"]
    : pendingUpdate(options) ? ["Hay una actualización", "warn"] : ["Hospeda", options.context ? "ok" : ""];
  const button = el("button", "launcher"); button.type = "button"; button.setAttribute("aria-expanded", String(open)); button.setAttribute("aria-label", `Hospeda CRM: ${label}. ${open ? "Ocultar" : "Mostrar"} panel`);
  button.title = `Hospeda CRM: ${label}`; button.append(logo("logo"), el("span", "label", label), el("span", `dot ${tone}`)); placeLauncher(button);
  if (!resizeBound) { resizeBound = true; window.addEventListener("resize", () => { const current = document.getElementById(ID)?.shadowRoot?.querySelector<HTMLElement>(".launcher"); if (current) placeLauncher(current); }); }
  button.addEventListener("click", () => { setPanelOpen(!open); const wasPreview = view === "preview" || view === "compose"; view = "chat"; if (wasPreview && options.onPreviewChange) options.onPreviewChange(false); else renderBanner(options); });
  return button;
}

function bar(options: UiOptions, title?: { main: string; sub?: string }): HTMLElement {
  const header = el("div", "bar");
  if (title) { const box = el("div", "title"); box.append(el("strong", undefined, title.main)); if (title.sub) box.append(el("span", undefined, title.sub)); header.append(box); }
  else { const brand = el("div", "brand"); brand.append(logo("mark"), document.createTextNode("Hospeda CRM")); header.append(brand); }
  const actions = el("div", "actions");
  if (view === "settings" && hasToken()) actions.append(icon("Volver al chat", BACK, () => { view = "chat"; editingToken = false; renderBanner(options); }));
  else if (view === "compose" || view === "autoList") actions.append(icon("Volver al negocio", BACK, () => { const wasList = view === "autoList"; view = "chat"; if (wasList && options.onPreviewChange) options.onPreviewChange(false); else if (options.onPreviewChange) options.onPreviewChange(false); else renderBanner(options); }));
  else if (view === "chat") actions.append(icon("Ajustes", GEAR, () => { view = "settings"; renderBanner(options); }));
  actions.append(icon("Minimizar", MINUS, () => { setPanelOpen(false); renderBanner(options); }));
  header.append(actions); return header;
}

function panel(options: UiOptions): HTMLElement {
  const wrap = el("div", "panel"), card = el("section", "card"); card.setAttribute("aria-label", "Hospeda CRM"); wrap.append(card);
  if (!hasToken()) { view = "settings"; editingToken = true; }
  if (view === "settings") card.append(bar(options, { main: "Ajustes de Hospeda CRM" }), settings(options));
  else if (view === "compose") card.append(bar(options, { main: "Mandar un mensaje", sub: options.selected?.name }), el("div", "body"));
  else if (view === "autoList" && options.selected) openAutoList(card, options, options.selected, () => { view = "chat"; if (options.onPreviewChange) options.onPreviewChange(false); else renderBanner(options); }, title => bar(options, { main: title, sub: options.selected?.name }));
  else card.append(bar(options), chat(options, card));
  return wrap;
}

/** The version to update to: the one the server requires, else a newer published one. Null when the installed script is current. */
export function pendingUpdate(options: Pick<UiOptions, "context" | "version" | "requiredVersion">): string | null {
  if (options.requiredVersion) return options.requiredVersion;
  const latest = options.context?.latestVersion;
  return latest && options.version && compareSemver(latest, options.version) > 0 ? latest : null;
}
/** Opening the served script hands it to Tampermonkey, which shows its update page; the seller confirms there with one click. */
function updateNotice(options: UiOptions): HTMLElement | null {
  const next = pendingUpdate(options); if (!next || !options.crmBase) return null;
  const box = el("div", `note ${options.requiredVersion ? "warn" : "info"} update`), text = el("span", undefined, options.requiredVersion ? `Esta versión ya no funciona con el CRM. Actualizá a la ${next}.` : `Hay una versión nueva del script (${next}).`);
  const link = el("a", "btn small", "Actualizar"); link.href = `${options.crmBase}/userscripts/hospeda-crm.user.js`; link.target = "_blank"; link.rel = "noopener noreferrer";
  box.append(text, link); return box;
}
function chat(options: UiOptions, card: HTMLElement): HTMLElement {
  const body = el("div", "body"), status = el("p", "muted"); status.setAttribute("aria-live", "polite");
  const update = updateNotice(options); if (update) body.append(update);
  if (options.group) body.append(el("p", "muted", GROUP));
  else if (options.unreadable) { body.append(el("p", "note warn", UNREADABLE)); const copy = el("button", "btn small", "Copiar diagnóstico del chat"); copy.type = "button"; copy.addEventListener("click", () => options.onCopyDiagnostic?.()); body.append(copy); }
  else if (!options.title) body.append(el("p", "muted", NO_CHAT));
  else {
    const matches = options.context?.matches || [], selected = options.selected;
    if (matches.length > 1) {
      const field = el("label", "field", "Hay varios negocios con este número"), select = el("select"); select.setAttribute("aria-label", "Elegir negocio");
      if (!selected) { const placeholder = el("option", undefined, "Elegí el negocio"); placeholder.value = ""; select.append(placeholder); }
      for (const match of matches) { const option = el("option", undefined, `${match.name} · ${match.code}`); option.value = match.accountId; option.selected = match.accountId === selected?.accountId; select.append(option); }
      select.addEventListener("change", () => { const match = matches.find(item => item.accountId === select.value); if (match) options.onSelect(match); }); field.append(select); body.append(field);
    }
    if (selected) business(options, selected, body, card, status);
    else if (!options.error && !matches.length && (options.context?.hiddenMatches ?? 0) > 0) {
      body.append(el("span", "eyebrow", "NEGOCIO NO VISIBLE"), el("span", "name", options.title), el("p", "note warn", "Este número está en un negocio que no podés ver. Consultá a un administrador antes de escribirle."));
    }
    else if (!options.error && matches.length < 2) {
      noBusiness(options, body);
    }
  }
  if (options.error) status.textContent = options.error;
  body.append(status); return body;
}

/**
 * A chat the CRM could not match: a block that cannot be missed, with «Crear negocio» as the main action. It opens the CRM's own «Agregar negocio»
 * prefilled, so the duplicate and similarity checks run there exactly as for any new business; this panel never creates anything.
 */
function noBusiness(options: UiOptions, body: HTMLElement): void {
  const box = el("section", "nobiz"); box.setAttribute("aria-label", "Chat sin negocio");
  box.append(el("strong", "nobiz-title", "Este chat no está en el CRM"), el("span", "name", options.title), el("p", "nobiz-text", "Creá el negocio para registrar sus mensajes y seguirlo desde el CRM."));
  if (options.crmBase) {
    const create = el("a", "btn primary big", "Crear negocio"); create.href = whatsappCreateBusinessUrl({ base: options.crmBase, title: options.title ?? "", phone: options.phone ?? null }); create.target = "_blank"; create.rel = "noopener noreferrer";
    const search = el("a", "btn", "Buscar en el CRM"); search.href = whatsappSearchOrCreateUrl({ base: options.crmBase, phone: options.phone ?? null }); search.target = "_blank"; search.rel = "noopener noreferrer";
    box.append(create, search);
  }
  box.append(el("p", "muted", NO_MATCH)); body.append(box);
}

/**
 * Auto-registration state of the business, always visible: a green notice with today's count, «Ver» and «Ver en la Bandeja» while it works, or a
 * notice that says why it does not (with «Activar» when the seller turned it off). A just-accepted batch shows a brief confirmation above it.
 */
function autoNotice(options: UiOptions, selected: Match, body: HTMLElement, card: HTMLElement): void {
  const active = options.autoKind === "active" || (!options.autoKind && options.autoStatus!.startsWith("Registro automático activo"));
  if (options.autoFlash) { const flash = el("p", "note ok", `✓ ${options.autoFlash}`); flash.setAttribute("role", "status"); body.append(flash); }
  if (options.autoKind === "auto_disabled" || options.autoKind === "global_disabled") { strongAutoOff(options, body); return; }
  const box = el("div", `note ${active ? "ok" : "warn"} auto`), text = el("span", undefined, active ? `Registro automático activo · ${options.autoTodayCount ?? 0} registrados hoy` : options.autoStatus), actions = el("div", "actions");
  box.append(text);
  if (active && !options.autoStatus!.startsWith("Registro automático activo")) box.append(el("span", "muted", options.autoStatus));
  if (active) {
    const see = el("button", "btn small", "Ver"); see.type = "button";
    see.addEventListener("click", () => { view = "autoList"; options.onPreviewChange?.(true); openAutoList(card, options, selected, () => { view = "chat"; options.onPreviewChange?.(false); }, title => bar(options, { main: title, sub: selected.name })); });
    actions.append(see);
    if (options.crmBase) actions.append(inboxLink(options.crmBase, selected.accountId));
  } else if (options.crmBase && selected.accountId) actions.append(inboxLink(options.crmBase, selected.accountId));
  if (actions.childElementCount) box.append(actions);
  body.append(box);
}
/** Auto-registration is off: a loud warning, with a large «Prender» when the seller can switch it back on (an administrator's switch has none). */
function strongAutoOff(options: UiOptions, body: HTMLElement): void {
  const box = el("div", "note alert auto"); box.setAttribute("role", "alert");
  const text = el("span", undefined, options.autoStatus); box.append(el("strong", "alert-title", "Registro automático APAGADO"), text);
  if (options.autoKind === "auto_disabled" && options.onAutoPreference) {
    const on = el("button", "btn primary big", "Prender"); on.type = "button";
    on.addEventListener("click", async () => { on.disabled = true; try { await options.onAutoPreference!(true); } catch { on.disabled = false; text.textContent = "No pude prenderlo. Probá de nuevo."; } });
    box.append(on);
  }
  body.append(box);
}
function inboxLink(base: string, accountId: string): HTMLAnchorElement { const link = el("a", "btn small", "Ver en la Bandeja"); link.href = inboxUrl({ base, accountId }); link.target = "_blank"; link.rel = "noopener noreferrer"; return link; }

function business(options: UiOptions, selected: Match, body: HTMLElement, card: HTMLElement, status: HTMLElement): void {
  body.append(el("span", "eyebrow", `${selected.code}${selected.city ? ` · ${selected.city}` : ""}`), el("span", "name", selected.name));
  if(options.autoStatus) autoNotice(options,selected,body,card);
  const chips = el("div", "chips"); chips.append(el("span", "chip", `Responsable: ${selected.assignedUserName || "Sin responsable"}`));
  if (selected.statusLabel) chips.append(el("span", "chip", selected.statusLabel));
  if (selected.verified !== undefined) chips.append(el("span", "chip", selected.verified ? "Verificado" : "Sin verificar"));
  body.append(chips);
  // Spec 111 contract v2: the business's next task replaces the open managements.
  const task = el("div", "box"); task.append(el("span", "label", "Próxima tarea"), el("span", undefined, selected.nextTask ? `${selected.nextTask.title} · ${taskDay(selected.nextTask.dueDate)}` : "Sin tareas pendientes")); body.append(task);
  if (selected.doNotContact || selected.restrictionActive) body.append(el("p", "note danger", DO_NOT_CONTACT));
  const fresh = freshMessages(options).length, meta = el("div", "meta");
  meta.append(el("span", undefined, fresh ? `${plural(fresh, "mensaje nuevo", "mensajes nuevos")} en este chat` : "Sin mensajes nuevos"), el("span", undefined, options.lastRegistered ? `Último registro: ${options.lastRegistered}` : ""));
  body.append(meta);
  const actions = el("div", "actions grid");
  const openAttempt=(selected.openWhatsapp||[]).find(item=>Date.now()-new Date(item.openedAt).getTime()<=15*60_000&&!!item.body&&attachPlan(item.materials,item.body).kind==="attach");
  if(openAttempt&&openAttempt.body&&options.crmBase&&!selected.doNotContact&&!selected.restrictionActive&&!selected.archived){
    const plan=attachPlan(openAttempt.materials,openAttempt.body);
    if(plan.kind==="attach"&&plan.material.shareId){
      const meta=plan.material.attach!,editor=getWhatsAppComposer(),attach=el("button","btn","Adjuntar archivo");attach.type="button";attach.disabled=!hasToken()||!editor||!composerEquals(editor,openAttempt.body);attach.title=attach.disabled?"La caja de WhatsApp debe conservar el texto abierto desde el CRM":"Adjuntar el material del mensaje abierto desde el CRM";
      attach.addEventListener("click",async()=>{attach.disabled=true;const snapshot=captureAttachContext(options.phone||"",document,()=>!options.isCurrentChat||options.isCurrentChat());if(!snapshot){status.textContent="El chat, el destinatario o el texto cambiaron. No pegué nada; volvé a intentarlo.";attach.disabled=false;return;}const download=downloadMaterialFile(options.crmBase!,GM_getValue<string>(TOKEN_KEY,""),openAttempt.messageId,plan.material.shareId!,{fileName:meta.fileName!,mimeType:meta.mimeType!,byteSize:meta.byteSize!},(loaded,total)=>{status.textContent=`Bajando el archivo… ${Math.min(99,Math.floor(loaded/Math.max(total,1)*100))} %`;});const cancel=el("button","btn small","Cancelar");cancel.type="button";cancel.addEventListener("click",()=>download.abort());actions.append(cancel);let file:File|null=null;try{file=(await download.promise).file;cancel.remove();if(!validateAttachContext(snapshot)){file=null;status.textContent="El chat, el destinatario o el texto cambiaron mientras bajaba el archivo. No pegué nada; volvé a intentarlo.";return;}const result=await attachToChat(file,openAttempt.body!,document,true);file=null;status.textContent=result.state==="A"?"Revisá la vista previa de WhatsApp y apretá Enviar. Si al final no lo mandás, avisalo acá.":result.state==="C"?"La vista previa de WhatsApp quedó abierta sin el texto. Cerrala con la X (no la envíes) y tocá «Pegar solo el texto».":result.state==="error"?result.message:"No pude adjuntar el archivo en WhatsApp: pegué el texto con el enlace.";if(result.state==="C"){const textOnly=el("button","btn","Pegar solo el texto");textOnly.type="button";textOnly.addEventListener("click",async()=>{textOnly.disabled=true;const restored=await pasteTextAfterClosingPreview(openAttempt.body!,document);status.textContent=restored?"No pude adjuntar el archivo en WhatsApp: pegué el texto con el enlace.":"Cerrá la vista previa con la X (no la envíes) y probá «Pegar solo el texto» de nuevo.";textOnly.disabled=false;});actions.append(textOnly);}if(result.state==="error"){const link=el("button","btn","Pegar solo con el enlace");link.type="button";link.addEventListener("click",()=>{if(!validateAttachContext(snapshot,document,true)){status.textContent="El chat, el destinatario o el texto cambiaron. No pegué nada; volvé a intentarlo.";return;}const composer=getWhatsAppComposer();if(composer&&(composerEquals(composer,openAttempt.body!)||pasteIntoComposer(composer,openAttempt.body!)))status.textContent="No pude adjuntar el archivo en WhatsApp: pegué el texto con el enlace.";else status.textContent="No pude escribir en la caja de WhatsApp. Copialo y pegalo con Ctrl+V.";});actions.append(link);}}catch(error){status.textContent=error instanceof Error?error.message:"No pude bajar el archivo.";const link=el("button","btn","Pegar solo con el enlace");link.type="button";link.addEventListener("click",()=>{if(!validateAttachContext(snapshot,document,true)){status.textContent="El chat, el destinatario o el texto cambiaron. No pegué nada; volvé a intentarlo.";return;}const composer=getWhatsAppComposer();if(composer&&(composerEquals(composer,openAttempt.body!)||pasteIntoComposer(composer,openAttempt.body!)))status.textContent="No pude adjuntar el archivo en WhatsApp: pegué el texto con el enlace.";else status.textContent="No pude escribir en la caja de WhatsApp. Copialo y pegalo con Ctrl+V.";});actions.append(link);}finally{file=null;cancel.remove();attach.disabled=false;}});actions.append(attach);
    }
  }
  if (options.register && options.readMessages) {
    const button = el("button", "btn primary", "Registrar mensajes"); button.type = "button";
    button.addEventListener("click", () => {
      if (options.isCurrentChat && !options.isCurrentChat()) { status.textContent = CHAT_CHANGED; return; }
      const messages = filterCached(options.readMessages!()); if (!messages.length) { status.textContent = "No hay mensajes nuevos para registrar."; return; }
      view = "preview"; options.onPreviewChange?.(true); showPreview(card, messages, options, selected);
    });
    actions.append(button);
  }
  const link = el("a", "btn", "Abrir en CRM"); link.href = selected.url; link.target = "_blank"; link.rel = "noopener noreferrer"; actions.append(link);
  // Spec 111: the result of the conversation is registered in the CRM; the business page opens «Registrar comunicación» with WhatsApp chosen.
  if (!selected.doNotContact && !selected.archived && selected.canContact !== false) { const record = el("a", "btn", "Registrar comunicación"); record.href = registerCommunicationUrl(selected); record.target = "_blank"; record.rel = "noopener noreferrer"; record.title = "Anotá en el CRM cómo fue la conversación"; actions.append(record); }
  // Spec 84: the same rules as «Contactar» in the CRM; the server checks them again when preparing. Spec 111: every draft is a contact of the
  // business with a purpose; the compose view shows the CRM's reason when it cannot prepare one.
  const blockedReason = !options.crmBase || !hasToken() ? "Conectá el script para usar los modelos." : selected.doNotContact || selected.restrictionActive ? DO_NOT_CONTACT : selected.canContact === false ? NOT_YOURS : "";
  const compose = (mode: ComposeMode) => () => { view = "compose"; options.onPreviewChange?.(true); openCompose(card, options, selected, () => { view = "chat"; options.onPreviewChange?.(false); }, title => bar(options, { main: title, sub: `${selected.name} · ${selected.code}` }), mode); };
  const send = el("button", "btn", "Mandar un mensaje"); send.type = "button"; send.disabled = !!blockedReason; send.title = blockedReason || "Elegí un modelo del CRM y pegalo en el chat";
  send.addEventListener("click", compose("template"));
  // Spec 98 §4.1: the material first, then a free draft with its link; the model is optional.
  const material = el("button", "btn", "Enviar material"); material.type = "button"; material.disabled = !!blockedReason; material.title = blockedReason || "Elegí un material del CRM y pegá su enlace en el chat";
  material.addEventListener("click", compose("material"));
  actions.insertBefore(send, link); actions.insertBefore(material, link);
  body.append(actions);
}

function settings(options: UiOptions): HTMLElement {
  const body = el("div", "body"), connection = el("div", "section"); connection.append(el("h3", undefined, "CONEXIÓN"));
  if (editingToken || !hasToken()) connection.append(tokenForm(options));
  else {
    const state = el("div", "status"), user = options.context?.user.displayName;
    state.append(el("span", `dot ${options.error ? "error" : user ? "ok" : ""}`), document.createTextNode(options.error ? options.error : user ? `Conectado como ${user}` : "Token guardado"));
    connection.append(state); if (options.crmBase) connection.append(el("span", "muted", new URL(options.crmBase).host));
    const actions = el("div", "actions"), change = el("button", "btn small", "Cambiar token"), clear = el("button", "btn small danger", "Desconectar"); change.type = clear.type = "button";
    change.addEventListener("click", () => { editingToken = true; renderBanner(options); }); clear.addEventListener("click", () => { editingToken = true; options.onClearToken?.(); });
    actions.append(change, clear); connection.append(actions);
  }
  const script = el("div", "section"), toggle = el("label", "toggle", "Abrir el panel al entrar a un chat"), auto = el("input"); auto.type = "checkbox"; auto.checked = isAutoOpen();
  auto.addEventListener("change", () => GM_setValue(AUTO_OPEN_KEY, auto.checked)); toggle.append(auto);
  const themeField = el("label", "field", "Tema"), theme = el("select"); theme.setAttribute("aria-label", "Tema");
  for (const [value, label] of THEMES) { const option = el("option", undefined, label); option.value = value; option.selected = value === getTheme(); theme.append(option); }
  theme.addEventListener("change", () => { GM_setValue(THEME_KEY, theme.value); applyTheme(); }); themeField.append(theme);
  const update = updateNotice(options), installed = el("span", undefined, `Versión ${options.version || "—"}${update ? "" : options.context ? " · al día" : ""}`);
  const autoSection=el("div","section"),autoToggle=el("label","toggle","Registrar solo los chats seguros"),autoInput=el("input"),autoError=el("p","note warn");autoInput.type="checkbox";autoInput.checked=options.autoPreference??false;autoInput.disabled=options.autoDisabled??false;autoInput.title=autoInput.disabled?"Desactivado por un administrador":"";autoToggle.append(autoInput);autoInput.addEventListener("change",()=>{const before=!!options.autoPreference,next=autoInput.checked;autoInput.disabled=true;autoError.textContent="";void Promise.resolve(options.onAutoPreference?.(next)).catch(error=>{autoInput.checked=before;autoError.textContent=error instanceof Error?error.message:"No se pudo guardar la preferencia.";}).finally(()=>{autoInput.disabled=options.autoDisabled??false;});});autoSection.append(autoToggle);if(autoInput.disabled)autoSection.append(el("span","muted","Desactivado por un administrador"));autoSection.append(autoError);
  const reasons=el("span","muted",["Registrados solos","Era de otro negocio","Mensaje personal","Otro"].join(" · "));
  const badgeToggle=el("label","toggle","Mostrar insignias en la lista de chats"),badgeInput=el("input");badgeInput.type="checkbox";badgeInput.checked=options.badgePreference??true;badgeInput.addEventListener("change",()=>options.onBadgePreference?.(badgeInput.checked));badgeToggle.append(badgeInput);
  script.append(el("h3", undefined, "SCRIPT"), installed); if (update) script.append(update); script.append(themeField, toggle,autoSection,badgeToggle);if(options.badgeError)script.append(el("p","note warn",options.badgeError));script.append(reasons);
  const help = el("div", "section"), copy = el("button", "btn small", "Copiar diagnóstico del chat"); copy.type = "button"; copy.addEventListener("click", () => options.onCopyDiagnostic?.());
  help.append(el("h3", undefined, "AYUDA"), copy);
  if (options.crmBase) { const guide = el("a", undefined, "Guía de instalación y problemas frecuentes"); guide.href = `${options.crmBase}/guide?topic=whatsapp-userscript&article=install-userscript`; guide.target = "_blank"; guide.rel = "noopener noreferrer"; help.append(guide); }
  body.append(connection, script, help); return body;
}

function tokenForm(options: UiOptions): HTMLFormElement {
  const form = el("form", "section"), field = el("label", "field", "Token"), input = el("input"), error = el("p", "note danger"); error.setAttribute("aria-live", "polite");
  input.type = "password"; input.placeholder = "hcu_…"; input.autocomplete = "off"; input.required = true; field.append(input);
  const actions = el("div", "actions"), save = el("button", "btn primary", "Conectar"); save.type = "submit"; actions.append(save);
  if (hasToken()) { const cancel = el("button", "btn", "Cancelar"); cancel.type = "button"; cancel.addEventListener("click", () => { editingToken = false; renderBanner(options); }); actions.prepend(cancel); }
  form.append(el("p", "muted", "Creá un token en el CRM, en «User script de WhatsApp», y pegalo acá. Se guarda solo en este navegador."), field, error, actions);
  form.addEventListener("submit", event => { event.preventDefault(); const value = input.value.trim(); if (!/^hcu_[\w-]+$/.test(value)) { error.textContent = "El token empieza con hcu_. Copialo de nuevo desde el CRM."; return; } editingToken = false; view = "chat"; options.onSaveToken?.(value); });
  return form;
}

/** Same window the CRM uses to complete an opened WhatsApp: prepared at most 24 h before the send and at most 10 min after it. */
const OPENED_WINDOW_MS = 24 * 60 * 60_000, OPENED_SKEW_MS = 10 * 60_000;
/**
 * Warns that a sent message completes the WhatsApp the seller opened from "Contactar" instead of being recorded twice. Only attempts a
 * previewed sent message can actually complete count (a message without time is treated as sent now, as the CRM does); null when none.
 */
export function openWhatsappNotice(open: readonly { openedAt: string; body?: string | null }[] | undefined, messages: readonly ChatMessage[], now = Date.now()): string | null {
  const sends = messages.filter(message => message.direction === "out").map(message => ({ at: message.sentAt ? new Date(message.sentAt).getTime() : now, text: message.text }));
  const matching = (open || []).filter(item => { const opened = new Date(item.openedAt).getTime(); return sends.some(sent => opened >= sent.at - OPENED_WINDOW_MS && opened <= sent.at + OPENED_SKEW_MS && sentMatchesPrepared(item.body, sent.text)); });
  if (!matching.length) return null;
  const first = new Date(matching[0]!.openedAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
  const count = matching.length === 1 ? "un WhatsApp abierto" : `${matching.length} WhatsApp abiertos`;
  return `Tenés ${count} desde el CRM para este número (el primero, ${first}). El mensaje enviado lo completa en el CRM y no se registra dos veces.`;
}

/** A transcribed voice note registers with its text as the message text and the CRM's proof (spec 114 §7.1); anything else goes untouched. */
export function withTranscript(message: ChatMessage, transcript: AudioTranscript | null): ChatMessage {
  if (message.media !== "audio" || !transcript) return message;
  return { ...message, text: transcript.text.slice(0, 10000), mediaInfo: { ...message.mediaInfo, transcribed: true, transcriptionId: transcript.transcriptionId } };
}

/** An image whose copy the CRM stored registers with the proof of that upload (spec 114 §7.1); anything else goes untouched. */
export function withCopy(message: ChatMessage, uploadId: string | null): ChatMessage {
  if (message.media !== "image" || !uploadId) return message;
  return { ...message, mediaInfo: { ...message.mediaInfo, uploadId } };
}

function showPreview(card: HTMLElement, messages: ChatMessage[], options: UiOptions, selected: Match): void {
  const close = () => { disposers.forEach(dispose => dispose()); copyDisposers.forEach(dispose => dispose()); view = "chat"; if (options.onPreviewChange) options.onPreviewChange(false); else renderBanner(options); };
  const header = el("div", "bar"), title = el("div", "title"); title.append(el("strong", undefined, "Registrar en el CRM"), el("span", undefined, `${selected.name} · ${selected.code}`)); header.append(title, icon("Cerrar vista previa", CLOSE, close));
  // The CRM runs at most 2 transcriptions per user at once; more played audios wait their turn instead of tripping that cap.
  const audioQueue = limiter(2), compressQueue = limiter(1), uploadQueue = limiter(2), copies = new Map<string, { copy: ImageCopy; wanted: () => boolean }>(), copyDisposers: (() => void)[] = [], inputs: HTMLInputElement[] = [], lines: ((disabled: boolean) => void)[] = [], transcripts = new Map<string, () => AudioTranscript | null>(), disposers: (() => void)[] = [], updates: (() => void)[] = [], choices = new Map<string, MaterialChoice>(), materialListing: PreviewMaterials = { listing: emptyMaterialListing(), catalog: null }, list = el("div", "list"); list.setAttribute("role", "group"); list.setAttribute("aria-label", "Mensajes a registrar");
  for (const message of messages) {
    const row = el("label", "row"), input = el("input"), content = el("span", "content"), meta = el("span", "meta"); input.type = "checkbox"; input.checked = true; inputs.push(input);
    meta.append(el("span", `dir ${message.direction}`, message.direction === "out" ? "Enviado" : "Recibido"), el("span", undefined, timeOf(message)));
    const textNode = el("span", "text", message.text.slice(0, 280)); content.append(meta, textNode); row.append(input, content);
    if (message.media === "audio" && options.crmBase) {
      // Spec 114 §5.1: a played voice note is transcribed here, before registering; the line sits outside the label like the material line.
      const base = options.crmBase, token = () => GM_getValue<string>(TOKEN_KEY, "");
      const audio = previewAudioLine({ message, cacheKey: `${selected.accountId}:${message.externalId}`, locate: () => readPlayedAudio(message.externalId), transcribe: blob => transcribeAudio(base, token(), { accountId: selected.accountId, externalId: message.externalId, durationSeconds: message.mediaInfo?.durationSeconds, audio: blob }), onText: text => { textNode.textContent = text.slice(0, 280); }, schedule: audioQueue });
      lines.push(audio.setDisabled); transcripts.set(message.externalId, audio.transcript); disposers.push(audio.dispose); void audio.start();
      const item = el("div", "item"); item.append(row, audio.node); list.append(item); continue;
    }
    if (!hasMaterialLine(message)) { list.append(row); continue; }
    // Spec 114: the material line sits next to the label, never inside it, so its buttons do not toggle the checkbox.
    const search = options.crmBase ? (term: string) => fetchMaterials(options.crmBase!, GM_getValue<string>(TOKEN_KEY, ""), selected.accountId, term) : null;
    // Spec 114 §5.1 (D6): an image with no material gets a compressed copy, prepared now and uploaded when the seller taps «Registrar».
    const base = options.crmBase, copy = message.media === "image" && base ? createImageCopy({ locate: () => imageOfMessage(message.externalId), upload: blob => uploadMediaCopy(base, GM_getValue<string>(TOKEN_KEY, ""), { accountId: selected.accountId, externalId: message.externalId, image: blob }), schedule: compressQueue }) : undefined;
    const line = previewMediaLine({ message, search, shared: materialListing, copy, onChange: choice => { if (choice) choices.set(message.externalId, choice); else choices.delete(message.externalId); } });
    if (copy) { copies.set(message.externalId, { copy, wanted: line.copyWanted }); copyDisposers.push(copy.dispose); }
    lines.push(line.setDisabled); updates.push(line.update); const item = el("div", "item"); item.append(row, line.node); list.append(item);
  }
  // The catalog (no search) is fetched once per preview: the lines match against it with the CRM's own rules, and the picker reuses it.
  if (updates.length && options.crmBase) void fetchMaterials(options.crmBase, GM_getValue<string>(TOKEN_KEY, ""), selected.accountId, "").then(response => {
    if (response.blocked) return;
    materialListing.catalog = response.materials; materialListing.listing = { search: "", materials: response.materials, truncated: !!response.truncated, error: "" }; updates.forEach(update => update());
  }, () => {});
  const sent = messages.filter(message => message.direction === "out").length, head = el("div", "selectall"), all = el("label"), toggle = el("input"), counter = el("span");
  toggle.type = "checkbox"; toggle.checked = true; all.append(toggle, counter); const chips = el("span", "chips"); chips.append(el("span", "chip sent", plural(sent, "enviado", "enviados")), el("span", "chip received", plural(messages.length - sent, "recibido", "recibidos"))); head.append(all, chips);
  const footer = el("div", "footer"), status = el("p", "muted"), actions = el("div", "actions"), cancel = el("button", "btn", "Cancelar"), confirm = el("button", "btn primary"); status.setAttribute("aria-live", "polite"); cancel.type = confirm.type = "button";
  const sync = () => { const count = inputs.filter(input => input.checked).length; counter.textContent = `${count} de ${messages.length} seleccionados`; toggle.checked = count === messages.length; toggle.indeterminate = count > 0 && count < messages.length; confirm.textContent = `Registrar ${plural(count, "mensaje", "mensajes")}`; confirm.disabled = !count; };
  toggle.addEventListener("change", () => { inputs.forEach(input => input.checked = toggle.checked); sync(); }); inputs.forEach(input => input.addEventListener("change", sync)); sync();
  cancel.addEventListener("click", close);
  confirm.addEventListener("click", async () => {
    const chosen = messages.filter((_, index) => inputs[index]!.checked); if (!chosen.length || options.register?.isSubmitting) return;
    if (options.isCurrentChat && !options.isCurrentChat()) { status.textContent = CHAT_CHANGED; return; }
    const proofs = new Map(chosen.map(message => [message.externalId, transcripts.get(message.externalId)?.() ?? null] as const));
    confirm.disabled = cancel.disabled = true; confirm.textContent = "Registrando…"; status.textContent = ""; lines.forEach(setDisabled => setDisabled(true));
    try {
      // Copies first (queue of 2). A failure stops here once, so the seller sees it and can «Reintentar»; tapping «Registrar» again goes on without that copy.
      // The audio work is stopped only when the batch is really sent, so a failed copy never kills an in-flight transcription.
      const wantsCopies = chosen.some(message => copies.get(message.externalId)?.wanted());
      if (wantsCopies) status.textContent = "Subiendo las copias de las imágenes…";
      const { uploaded, failed } = await runCopyPhase({ chosen, copies, queue: uploadQueue, beforeRegister: () => disposers.forEach(dispose => dispose()) });
      if (failed.length) {
        status.textContent = `No se pudo subir la copia de ${plural(failed.length, "imagen", "imágenes")}. Tocá «Reintentar» en cada una, o «Registrar» de nuevo para registrar sin copia.`;
        cancel.disabled = false; lines.forEach(setDisabled => setDisabled(false)); sync(); return;
      }
      if (wantsCopies) status.textContent = "";
      const results: RegisterResult[] = await options.register!.submit(selected.accountId, { title: options.title || "", phone: options.phone || null }, chosen.map(message => withCopy(withTranscript(choices.has(message.externalId) ? { ...message, mediaInfo: { ...message.mediaInfo, materialId: choices.get(message.externalId)!.id } } : message, proofs.get(message.externalId) ?? null), uploaded.get(message.externalId) ?? null)));
      options.onRegistered?.();
      status.textContent = summarizeResults(results);
      for (const item of results.filter(result => result.status === "rejected")) { const original = messages.find(message => message.externalId === item.externalId); footer.insertBefore(el("p", "note warn", `${original ? timeOf(original) : "Sin hora"} · ${(original?.text || "").slice(0, 80)} · ${item.reason || "Motivo no informado"}`), actions); }
      inputs.forEach(input => input.disabled = true); toggle.disabled = true; confirm.remove(); cancel.disabled = false; cancel.textContent = "Cerrar";
    } catch (error) { status.textContent = `${error instanceof Error ? error.message : "Error al registrar."} Podés reintentar.`; cancel.disabled = false; lines.forEach(setDisabled => setDisabled(false)); sync(); }
  });
  actions.append(cancel, confirm); footer.append(status);
  const notice = openWhatsappNotice(selected.openWhatsapp, messages); if (notice) { const note = el("p", "note info", notice); note.setAttribute("role", "note"); footer.append(note); }
  footer.append(actions); card.replaceChildren(header, head, list, footer);
}

/**
 * «Crear negocio» from a chat without a business: the CRM's «Agregar negocio» (`/accounts/new`) with the chat title as the business name and the
 * chat phone (6+ digits, with `+` when the chat shows one) as the search. A title that is only a phone is not a name and is left out. Never submits.
 */
export function whatsappCreateBusinessUrl({ base, title, phone }: { base: string; title: string; phone: string | null }): string {
  const params = new URLSearchParams(), name = title.replace(/\s*·\s*H\d+\s*$/, "").replace(/\s+/g, " ").trim().slice(0, 120), digits = (phone ?? "").replace(/\D/g, "");
  if (name && !/^[\d\s()+\-.]+$/.test(name)) params.set("nombre", name);
  if (digits.length >= 6) params.set("telefono", `${phone!.trim().startsWith("+") ? "+" : ""}${digits}`.slice(0, 21));
  const query = params.toString(); return `${base}/accounts/new${query ? `?${query}` : ""}`;
}
/**
 * Spec 98 §17: «Buscar en el CRM» from a chat without a business. Opens Negocios searching the chat's phone (digits, with `+` when the
 * chat shows one: the CRM phone search compares the last 8 digits) and carries it as the creation prefill. Without a readable phone (6+ digits)
 * it opens Negocios as before. The CRM never creates anything by itself.
 */
export function whatsappSearchOrCreateUrl({ base, phone }: { base: string; phone: string | null }): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 6) return `${base}/accounts`;
  const value = `${phone!.trim().startsWith("+") ? "+" : ""}${digits}`;
  return `${base}/accounts?${new URLSearchParams({ q: value, createPhone: value })}`;
}

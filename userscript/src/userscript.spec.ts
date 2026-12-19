import saved from "../fixtures/saved-name.html?raw";
import number from "../fixtures/unsaved-number.html?raw";
import mixed from "../fixtures/mixed-media.html?raw";
import missing from "../fixtures/missing-metadata.html?raw";
import group from "../fixtures/group.html?raw";
import unknown from "../fixtures/unrecognizable.html?raw";
import currentSaved from "../fixtures/current-saved-name.html?raw";
import currentNumber from "../fixtures/current-unsaved-number.html?raw";
import currentGroup from "../fixtures/current-group.html?raw";
import documentCaption from "../fixtures/document-caption.html?raw";
import { fromChatModel, internalChat } from "./internals";
import { compareSemver, normalizePhone, parseCode } from "./parse";
import { parsePrePlainText, readChat, redactedSnapshot } from "./selectors";
import { NO_CHAT, NO_MATCH, isDark, pendingUpdate, waitForRail, openWhatsappNotice, renderBanner, resetPanelState, whatsappCreateBusinessUrl, whatsappSearchOrCreateUrl } from "./ui";
import { PANEL_CSS } from "./styles";
import { AUTO_MESSAGES } from "./autoRegister";
import { announceInstalled, INSTALLED_ATTRIBUTE, INSTALLED_EVENT } from "./announce";
import { resetUpdatePrompt, showUpdatePrompt, throttled, UPDATE_PROMPT_ID } from "./updatePrompt";
import { batches, filterCached, mergeResults, RegisterController, summarizeResults, messageFingerprint } from "./register";
import { request, fetchStatus, setCrmRequestGuard, ApiError, type Match } from "./api";
import { whatsappAccountState } from "./whatsappAccount";
import { USERSCRIPT_VERSION } from "./version";
import { copyDiagnostic } from "./diagnostic";
import {chatMatchesRecipient,getWhatsAppComposer,pasteIntoComposer} from './selectors';
import {initialScope,canPasteTemplate} from './compose';

const gmValues = new Map<string, unknown>();
beforeAll(() => {
  vi.stubGlobal("GM_xmlhttpRequest", () => ({ abort() {} }));
  vi.stubGlobal("GM_getValue", (key: string, fallback: unknown) => gmValues.get(key) ?? fallback);
  vi.stubGlobal("GM_setValue", (key: string, value: unknown) => gmValues.set(key, value));
});
afterAll(() => vi.unstubAllGlobals());

function parse(html: string) { const doc = new DOMParser().parseFromString(html, "text/html"); return readChat(doc); }

describe("userscript parsing", () => {
  it("parses CRM suffix, spacing, lowercase and rejects trailing text", () => {
    expect(parseCode("Cabañas · H1234")).toBe("H1234");
    expect(parseCode("Cabañas ·   h42  ")).toBe("H42");
    expect(parseCode("Cabañas · H42 extra")).toBeNull();
  });
  it("normalizes phones and compares semantic versions", () => {
    expect(normalizePhone("+54 (9) 3442-123456")).toBe("+5493442123456");
    expect(normalizePhone("123")).toBeNull();
    expect(compareSemver("1.0.0", "1.0.1")).toBe(-1);
    expect(compareSemver("1.2.0", "1.1.9")).toBe(1);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
  });
});

describe('CRM template compose helpers',()=>{
 it('starts with the default purpose, its recommended model and the default person',()=>{expect(initialScope({blocked:null,businessPhone:null,defaultPurpose:'resume',templates:[],purposes:[{value:'first_contact',label:'Presentación',templates:[{id:'t0',name:'Hola',recommended:true,body:'Hola'}]},{value:'resume',label:'Retomar',templates:[{id:'t1',name:'General',recommended:false,body:"Hola"},{id:'t2',name:'Seguimiento',recommended:true,body:"Hola"}]}],contacts:[{id:'c1',name:'Ana',phone:'+5491111111111',default:true}]})).toEqual({purpose:'resume',otherPurpose:'',templateId:'t2',contactId:'c1'});});
 it('blocks pasting when CRM says blocked or variables remain unresolved',()=>{const prepared={messageId:'id',revision:1,body:'Hola {{nombre}}',recipient:'54911111111',recipientName:'Ana',unresolved:[]};expect(canPasteTemplate(prepared,'No contactar')).toBe(false);expect(canPasteTemplate({...prepared,unresolved:['nombre']},null)).toBe(false);expect(canPasteTemplate(prepared,null)).toBe(true);});
 it('blocks known phone mismatches and permits an unknown chat phone',()=>{expect(chatMatchesRecipient('+54 9 11 1234-5678','5491112345678')).toBe(true);expect(chatMatchesRecipient('+54 9 3442 45-3797','3442 453797')).toBe(true);expect(chatMatchesRecipient('+54 9 3442 45-3797','03442 15 453797')).toBe(true);expect(chatMatchesRecipient('+54 9 11 1234-5678','5491112345679')).toBe(false);expect(chatMatchesRecipient(null,'5491112345678')).toBe(true);});
 it('writes only into an empty footer composer and never invokes WhatsApp send controls',()=>{document.body.innerHTML='<div id="main"><footer><div contenteditable="true"></div><button data-testid="send">Enviar</button></footer></div>';const editor=getWhatsAppComposer()!;const exec=vi.fn((_command:string,_show?:boolean,value?:string)=>{editor.textContent=value||'';return true;});Object.defineProperty(document,'execCommand',{configurable:true,value:exec});const send=document.querySelector('button')!,clicked=vi.fn();send.addEventListener('click',clicked);const pressed: string[]=[];editor.addEventListener('keydown',event=>pressed.push(event.key));expect(pasteIntoComposer(editor,'Texto de prueba')).toBe(true);expect(editor.textContent).toBe('Texto de prueba');expect(pasteIntoComposer(editor,'No pisar')).toBe(false);expect(exec).toHaveBeenCalledTimes(1);expect(clicked).not.toHaveBeenCalled();expect(pressed).toEqual([]);});
});

describe("WhatsApp fixture readers", () => {
  it("skips rows without a WhatsApp message id instead of sending an empty idempotency key", () => {
    const result = parse('<div id="main"><header><span title="Cabañas del Río · H1234">Cabañas del Río · H1234</span></header><div class="message-in"><span class="selectable-text">Sin id</span></div><div data-id="false_5493442123456@c.us_3EB0AAA111"><span class="selectable-text">Con id</span></div></div>');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.messages.map(message => message.externalId)).toEqual(["false_5493442123456@c.us_3EB0AAA111"]);
  });
  it("reads saved title, CRM code, phone, direction, text, author and local ISO time", () => {
    const result = parse(saved);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.title).toBe("Cabañas del Río · H1234");
    expect(result.code).toBe("H1234");
    expect(result.phone).toBe("+5493442123456");
    expect(result.messages[0]).toMatchObject({ externalId: "false_5493442123456@c.us_3EB0ABC123", direction: "in", text: "Hola", author: "Juan" });
    expect(result.messages[0].sentAt).toMatch(/^2026-10-23T/);
  });
  it("reads an unsaved number chat", () => { const result = parse(number); expect(result.ok && result.phone).toBe("+5493442123456"); });
  it("extracts mixed text and media placeholders in both directions", () => {
    const result = parse(mixed);
    expect(result.ok && result.messages.map(message => [message.direction, message.text])).toEqual([["out", "Hola"], ["in", "[imagen]"], ["in", "[audio 0:12]"]]);
  });
  it("returns null metadata when the pre-plain-text attribute is missing", () => {
    const result = parse(missing); expect(result.ok && result.messages[0]).toMatchObject({ sentAt: null, author: null });
  });
  it("reads document caption media and metadata from msg-meta when pre-plain-text is absent",()=>{const result=parse(documentCaption);expect(result.ok).toBe(true);if(!result.ok)return;expect(result.messages[0]).toMatchObject({text:"Prueba Hospeda (no enviar)",media:"document",direction:"out",author:"Tú"});expect(result.messages[0]?.sentAt).not.toBeNull();});
  it("marks group chats unsupported and unknown DOM unreadable", () => {
    expect(parse(group)).toEqual({ ok: false, reason: "unsupported-group" });
    expect(parse(unknown)).toEqual({ ok: false, reason: "unreadable" });
  });
});

describe("D1 attachment from openWhatsapp context",()=>{
 it("revalidates the chat after downloading and pastes nothing if it switched",async()=>{
  const body="Texto con https://crm.example/m/abc";document.body.innerHTML='<div id="app"><div id="main"><header><span data-testid="conversation-info-header-chat-title">+5493442123456</span></header><footer><div contenteditable="true" role="textbox"></div></footer></div></div>';
  const editor=document.querySelector<HTMLElement>("footer [contenteditable]")!;editor.textContent=body;const headerTitle=document.querySelector<HTMLElement>("[data-testid='conversation-info-header-chat-title']")!;const held={shareId:"share-1",materialId:"material-1",title:"Folleto",attach:{eligible:true,reason:null,fileName:"Folleto.pdf",mimeType:"application/pdf",byteSize:4,kind:"document" as const}};
  gmValues.set("hospeda-userscript-token","hcu_test");let request:Parameters<typeof GM_xmlhttpRequest>[0]|null=null;vi.stubGlobal("GM_xmlhttpRequest",(options:Parameters<typeof GM_xmlhttpRequest>[0])=>{request=options;return{abort(){}};});
  const selected={accountId:"1234",code:"H1234",name:"Cabañas",city:null,status:"contacted",statusLabel:"Contactado",verified:true,canContact:true,nextTask:null,assignedUserName:null,doNotContact:false,restrictionActive:false,archived:false,url:"https://crm.example/accounts/1234",openWhatsapp:[{messageId:"message-1",openedAt:new Date().toISOString(),body,materials:[held]}]};const host=renderBanner({context:{minVersion:"1.2.0",user:{email:"a@b.c",displayName:"Ana"},matches:[selected]},selected,register:null,title:"+5493442123456",phone:"+5493442123456",crmBase:"https://crm.example",isCurrentChat:()=>true,onSelect:()=>{}});
  const attach=[...host.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find(item=>item.textContent==="Adjuntar archivo")!;expect(attach.disabled).toBe(false);attach.click();await Promise.resolve();expect(request).not.toBeNull();headerTitle.textContent="+5491155550101";request!.onload({status:200,response:new Uint8Array([1,2,3,4]).buffer,responseText:"",responseHeaders:"Content-Type: application/pdf\r\nX-Hospeda-Material-Version: 1"});await vi.waitFor(()=>expect(host.shadowRoot!.textContent).toContain("No pegué nada"));expect(editor.textContent).toBe(body);expect(document.querySelector("[contenteditable]:not(footer [contenteditable])")).toBeNull();
 });
});

describe("current WhatsApp Web DOM (captured 25/10/2026)", () => {
  it("reads the chat name instead of the avatar button title and the inner time/author attribute", () => {
    const result = parse(currentSaved);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.title).toBe("Cabañas del Río · H1234");
    expect(result.code).toBe("H1234");
    expect(result.phone).toBeNull();
    expect(result.messages[0]).toMatchObject({ externalId: "3EB0A1B2C3D4E5F60001", direction: "out", text: "Hola, te escribo de Hospeda", author: "Negocio" });
    expect(result.messages[0].sentAt).toBe(new Date(2026, 9, 25, 15, 12).toISOString());
    expect(result.messages.at(-1)).toMatchObject({ direction: "in", text: "Sí, contame", author: "Juan Pérez" });
  });
  it("skips a bubble without tail when the layout cannot tell its side, and uses the side when it can", () => {
    const doc = new DOMParser().parseFromString(currentSaved, "text/html");
    expect((() => { const result = readChat(doc); return result.ok ? result.messages.map(message => message.externalId) : []; })()).toEqual(["3EB0A1B2C3D4E5F60001", "3EB0A1B2C3D4E5F60003"]);
    const rect = (left: number, right: number) => ({ left, right, width: right - left, top: 0, bottom: 10, height: 10, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    doc.querySelector<HTMLElement>("#main")!.getBoundingClientRect = () => rect(0, 1000);
    for (const bubble of doc.querySelectorAll<HTMLElement>("[data-testid='msg-container']")) bubble.getBoundingClientRect = () => rect(700, 980);
    const result = readChat(doc);
    expect(result.ok && result.messages.map(message => [message.externalId, message.direction])).toEqual([["3EB0A1B2C3D4E5F60001", "out"], ["3EB0A1B2C3D4E5F60002", "out"], ["3EB0A1B2C3D4E5F60003", "in"]]);
  });
  it("keeps only the message text, not the bubble time", () => {
    const result = parse(currentNumber);
    expect(result.ok && result.messages.map(message => message.text)).toEqual(["Buenas"]);
    expect(result.ok && result.phone).toBe("+5493442123456");
  });
  it("treats received messages from several senders as a group", () => { expect(parse(currentGroup)).toEqual({ ok: false, reason: "unsupported-group" }); });
  it("parses 24-hour, 12-hour and two-digit-year headers as local time and rejects impossible dates", () => {
    expect(parsePrePlainText("[2:05 p. m., 23/10/26] Juan: ")).toEqual({ sentAt: new Date(2026, 9, 23, 14, 5).toISOString(), author: "Juan" });
    expect(parsePrePlainText("[12:30\u202fa.\u00a0m., 1/2/2026] Ana: ").sentAt).toBe(new Date(2026, 1, 1, 0, 30).toISOString());
    expect(parsePrePlainText("[14:05, 31/02/2026] Juan: ")).toEqual({ sentAt: null, author: "Juan" });
    expect(parsePrePlainText(null)).toEqual({ sentAt: null, author: null });
  });
});

describe("internal chat fallback", () => {
  it("reads the real number of a @lid chat and flags groups", () => {
    expect(fromChatModel({ contact: { id: { _serialized: "123456789012345@lid" }, phoneNumber: { _serialized: "5493442453797@c.us", user: "5493442453797" } } })).toEqual({ phone: "+5493442453797", group: false });
    expect(fromChatModel({ id: { _serialized: "5493442123456@c.us" } })).toEqual({ phone: "+5493442123456", group: false });
    expect(fromChatModel({ id: { _serialized: "120363041234567890@g.us" } })).toEqual({ phone: null, group: true });
    expect(fromChatModel({ id: { _serialized: "123456789012345@lid" } })).toEqual({ phone: null, group: false });
  });
  it("walks the header's fiber ancestors and fails closed", () => {
    const header = document.createElement("header");
    Object.assign(header, { "__reactFiber$abc": { memoizedProps: {}, return: { memoizedProps: { chat: { contact: { phoneNumber: { user: "5493442453797" } } } } } } });
    expect(internalChat(header)).toEqual({ phone: "+5493442453797", group: false });
    expect(internalChat(document.createElement("header"))).toBeNull();
    expect(internalChat(null)).toBeNull();
  });
});

describe("registration helpers", () => {
  const messages = Array.from({ length: 120 }, (_, index) => ({ externalId: `id-${index}`, direction: "in" as const, text: "x", sentAt: null, author: null }));
  it("filters cached ids and splits requests into 50/50/20", () => {
    expect(filterCached(messages, ["id-0", "id-2"])).toHaveLength(118);
    expect(batches(messages).map(batch => batch.length)).toEqual([50, 50, 20]);
  });
  it("merges successful and duplicate results without caching rejected ids", () => {
    expect(mergeResults(["old"], [{ externalId: "new", status: "created" }, { externalId: "dup", status: "duplicate" }, { externalId: "bad", status: "rejected" }])).toEqual(["old", "new", "dup"]);
  });
  it("summarizes created, duplicate, and rejected results in Spanish", () => {
    expect(summarizeResults([{ externalId: "a", status: "created" }, { externalId: "b", status: "duplicate" }, { externalId: "c", status: "rejected" }])).toBe("1 registrados · 1 ya estaban · 1 rechazados");
  });
  it("prevents a concurrent second submit", async () => {
    const controller = new RegisterController("https://crm.test", "token");
    const fake = vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { setTimeout(() => options.onload({ status: 200, response: { results: [] }, responseText: "" }), 0); return { abort() {} }; });
    const first = controller.submit("1", { title: "Chat", phone: null }, [messages[0]!]);
    expect(controller.isSubmitting).toBe(true);
    await expect(controller.submit("1", { title: "Chat", phone: null }, [messages[0]!])).rejects.toThrow("Ya hay un registro en curso.");
    await first; expect(fake).toHaveBeenCalledTimes(1); fake.mockRestore();
  });
});

describe("chat refresh and diagnostic fallback", () => {
  it("fingerprints title, first and last message ids, and count", () => {
    expect(messageFingerprint("Chat", [{ externalId: "first" }, { externalId: "last" }])).toBe("Chat:first:last:2");
    expect(messageFingerprint("Chat", [{ externalId: "first" }, { externalId: "new" }])).not.toBe(messageFingerprint("Chat", [{ externalId: "first" }, { externalId: "last" }]));
  });
  it("opens the fallback with the redacted snapshot when clipboard rejects", async () => {
    const fallback = vi.fn(), success = vi.fn(), clipboard = { writeText: vi.fn().mockRejectedValue(new Error("no activation")) };
    await copyDiagnostic("redacted snapshot", clipboard, fallback, success);
    expect(fallback).toHaveBeenCalledWith("redacted snapshot"); expect(success).not.toHaveBeenCalled();
  });
});

describe("userscript API transport", () => {
  afterEach(() => { vi.restoreAllMocks(); setCrmRequestGuard(() => true); });
  it("blocks every CRM request for mismatch/unknown while allowing status and normal account states", async () => {
    const stub = vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { options.onload({ status: 200, response: {}, responseText: "{}" }); return { abort() {} }; });
    for (const state of [whatsappAccountState({ expected: "5493442123456", loggedIn: "5491112345678" }), whatsappAccountState({ expected: "5493442123456", loggedIn: null })]) {
      setCrmRequestGuard(() => state === "ok" || state === "unconfigured");
      await expect(request("https://crm.test/context", "token")).rejects.toMatchObject({ status: 409 });
    }
    expect(stub).not.toHaveBeenCalled();
    await fetchStatus("https://crm.test", "token"); expect(stub).toHaveBeenCalledOnce();
    setCrmRequestGuard(() => true); await request("https://crm.test/context", "token"); expect(stub).toHaveBeenCalledTimes(2);
  });
  it("sends token and version headers", async () => {
    const stub = vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { expect(options.headers).toMatchObject({ Authorization: "Bearer private-token", "X-Hospeda-Userscript-Version": USERSCRIPT_VERSION }); options.onload({ status: 200, response: { ok: true }, responseText: "" }); return { abort() {} }; });
    await expect(request("https://crm.test", "private-token")).resolves.toEqual({ ok: true }); expect(stub).toHaveBeenCalledTimes(1);
  });
  it.each([[401, "Token inválido"], [403, "permiso"], [503, "no está disponible"]] as const)("maps HTTP %s", async (status, message) => {
    vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { options.onload({ status, response: {}, responseText: "{}" }); return { abort() {} }; });
    await expect(request("https://crm.test", "token")).rejects.toThrow(message);
  });
  it("maps 426 and carries minVersion, plus timeout", async () => {
    vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { options.onload({ status: 426, response: { minVersion: "2.0.0" }, responseText: "" }); return { abort() {} }; });
    await expect(request("https://crm.test", "token")).rejects.toMatchObject({ minVersion: "2.0.0" });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "GM_xmlhttpRequest").mockImplementation(options => { options.ontimeout(); return { abort() {} }; });
    await expect(request("https://crm.test", "token")).rejects.toThrow("tardó demasiado");
  });
});

describe("userscript safety", () => {
  it("masks every long digit run in the diagnostic snapshot", () => {
    const doc = new DOMParser().parseFromString('<div id="main"><div data-id="false_5493442123456@c.us_3EB0ABC123"></div><div data-id="true_120363041234567890@g.us_3EB0DEF456_5493442999888@c.us"></div></div>', "text/html");
    const snapshot = redactedSnapshot(doc);
    expect(snapshot).not.toMatch(/\d{4,}/);
    expect(snapshot).toContain("456@");
  });
});

describe("panel", () => {
  const match: Match = { accountId: "1234", code: "H1234", name: "Cabañas del Río", city: "Colón", status: "contacted", statusLabel: "Contactado", verified: true, canContact: true, nextTask: null, assignedUserName: null, doNotContact: false, restrictionActive: false, archived: false, url: "https://crm.example/accounts/1234" };
  const context = (matches = [match]) => ({ minVersion: "1.2.0", user: { email: "a@b.c", displayName: "Ana" }, matches });
  const message = (externalId: string, direction: "in" | "out", text: string) => ({ externalId, direction, text, sentAt: null, author: null });
  const shadow = (host: HTMLElement) => host.shadowRoot!;
  const button = (host: HTMLElement, text: string) => [...shadow(host).querySelectorAll("button")].find(item => item.textContent?.startsWith(text));
  beforeEach(() => { gmValues.clear(); gmValues.set("hospeda-userscript-token", "hcu_test"); resetPanelState(); waitForRail(0); document.getElementById("hospeda-userscript-banner")?.remove(); });

  it("contract v2: shows the business status, «Verificado» and its next task, and links «Registrar comunicación» with WhatsApp chosen", () => {
    const selected = { ...match, status: "interested", statusLabel: "Interesado", verified: false, nextTask: { title: "Mandar tarifas", dueDate: "2026-12-04" } };
    const host = renderBanner({ context: context([selected]), selected, register: null, title: "Cabañas", onSelect: () => {}, crmBase: "https://crm.example" });
    const text = shadow(host).textContent ?? "";
    for (const part of ["H1234", "Interesado", "Sin verificar", "Próxima tarea", "Mandar tarifas · 04/12"]) expect(text).toContain(part);
    expect(text).not.toMatch(/gesti[oó]n/i);
    const record = [...shadow(host).querySelectorAll<HTMLAnchorElement>("a")].find(a => a.textContent === "Registrar comunicación")!;
    expect(record.href).toBe("https://crm.example/accounts/1234?register=whatsapp"); expect(record.target).toBe("_blank");
    const blocked = renderBanner({ context: context([{ ...selected, doNotContact: true }]), selected: { ...selected, doNotContact: true }, register: null, title: "Cabañas", onSelect: () => {}, crmBase: "https://crm.example" });
    expect([...shadow(blocked).querySelectorAll("a")].some(a => a.textContent === "Registrar comunicación")).toBe(false);
  });
  it("keeps the launcher and panel on the page without an open chat", () => {
    const host = renderBanner({ context: null, selected: null, register: null, onSelect: () => {} });
    expect(host.parentElement).toBe(document.body);
    expect(shadow(host).querySelector<HTMLButtonElement>(".launcher")?.getAttribute("aria-label")).toMatch(/^Hospeda CRM: Hospeda/);
    expect(shadow(host).textContent).toContain(NO_CHAT);
  });
  it("asks for the token in the panel, validates it and saves it", () => {
    gmValues.set("hospeda-userscript-token", "");
    const onSaveToken = vi.fn(), host = renderBanner({ context: null, selected: null, register: null, onSelect: () => {}, onSaveToken });
    expect(shadow(host).querySelector<HTMLButtonElement>(".launcher")?.getAttribute("aria-label")).toContain("Falta el token");
    const input = shadow(host).querySelector<HTMLInputElement>("input[type=password]")!, form = shadow(host).querySelector("form")!;
    input.value = "otra-cosa"; form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(onSaveToken).not.toHaveBeenCalled(); expect(shadow(host).textContent).toContain("empieza con hcu_");
    input.value = " hcu_abc-123 "; form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(onSaveToken).toHaveBeenCalledWith("hcu_abc-123");
  });
  it("opens the settings from the gear and disconnects", () => {
    const onClearToken = vi.fn(), host = renderBanner({ context: context(), selected: null, register: null, onSelect: () => {}, onClearToken, version: "1.2.0", crmBase: "https://crm.example" });
    shadow(host).querySelector<HTMLButtonElement>("button[aria-label='Ajustes']")!.click();
    expect(shadow(host).textContent).toContain("Conectado como Ana");
    expect(shadow(host).textContent).toContain("Versión 1.2.0");
    expect(shadow(host).querySelector<HTMLAnchorElement>("a")!.href).toBe("https://crm.example/guide?topic=whatsapp-userscript&article=install-userscript");
    button(host, "Desconectar")!.click(); expect(onClearToken).toHaveBeenCalledTimes(1);
  });
  it("warns that the number belongs to a business the seller cannot see, without offering to link it", () => {
    const host = renderBanner({ context: { ...context([]), hiddenMatches: 1 }, selected: null, register: null, title: "Juan", crmBase: "https://crm.example", onSelect: () => {} });
    expect(shadow(host).textContent).toContain("NEGOCIO NO VISIBLE"); expect(shadow(host).textContent).toContain("Consultá a un administrador antes de escribirle.");
    expect(shadow(host).textContent).not.toContain("SIN ASOCIAR"); expect(shadow(host).querySelector(".body a")).toBeNull();
  });
  it("explains how to link a chat the CRM could not match, even when there was nothing to look up", () => {
    for (const lookup of [context([]), null]) {
      const host = renderBanner({ context: lookup, selected: null, register: null, title: "Juan", crmBase: "https://crm.example", onSelect: () => {} });
      expect(shadow(host).textContent).toContain("Este chat no está en el CRM"); expect(shadow(host).textContent).toContain(NO_MATCH);
      expect(shadow(host).querySelector<HTMLAnchorElement>(".body a.big")!.href).toBe("https://crm.example/accounts/new?nombre=Juan");
    }
  });
  it("shows a prominent «Crear negocio» that opens the CRM's Agregar negocio prefilled with the chat name and phone", () => {
    const host = renderBanner({ context: context([]), selected: null, register: null, title: "Hostería del Río", phone: "+54 9 3442 45-3797", crmBase: "https://crm.example", onSelect: () => {} });
    const create = shadow(host).querySelector<HTMLAnchorElement>(".nobiz a.btn.primary.big")!;
    expect(create.textContent).toBe("Crear negocio"); expect(create.target).toBe("_blank");
    const url = new URL(create.href); expect(url.pathname).toBe("/accounts/new"); expect(url.searchParams.get("nombre")).toBe("Hostería del Río"); expect(url.searchParams.get("telefono")).toBe("+5493442453797");
    expect(shadow(host).querySelector(".nobiz")!.firstElementChild!.textContent).toBe("Este chat no está en el CRM");
  });
  it("shows a loud «Registro automático APAGADO» with a large «Prender» that turns it on", () => {
    const onAutoPreference = vi.fn().mockResolvedValue(undefined), message = "Los mensajes de este chat NO se registran en el CRM hasta que lo prendas.";
    const host = renderBanner({ context: context(), selected: match, register: null, title: "Cabañas", autoStatus: message, autoKind: "auto_disabled", autoPreference: false, onAutoPreference, crmBase: "https://crm.example", onSelect: () => {} });
    const alert = shadow(host).querySelector(".note.alert")!;
    expect(alert.getAttribute("role")).toBe("alert"); expect(alert.querySelector("strong")!.textContent).toBe("Registro automático APAGADO"); expect(alert.textContent).toContain(message);
    const on = alert.querySelector<HTMLButtonElement>("button.btn.primary.big")!; expect(on.textContent).toBe("Prender"); on.click(); expect(onAutoPreference).toHaveBeenCalledWith(true);
  });
  it("shows the same strong warning without a button when an administrator turned it off", () => {
    const host = renderBanner({ context: context(), selected: match, register: null, title: "Cabañas", autoStatus: AUTO_MESSAGES.global_disabled, autoKind: "global_disabled", onAutoPreference: vi.fn(), crmBase: "https://crm.example", onSelect: () => {} });
    const alert = shadow(host).querySelector(".note.alert")!;
    expect(alert.textContent).toContain("Registro automático APAGADO"); expect(alert.textContent).toContain("Un administrador"); expect(alert.querySelector("button")).toBeNull();
  });
  it("keeps the calm notice for the other auto-register kinds", () => {
    const host = renderBanner({ context: context(), selected: match, register: null, title: "Cabañas", autoStatus: AUTO_MESSAGES.archived, autoKind: "archived", crmBase: "https://crm.example", onSelect: () => {} });
    expect(shadow(host).querySelector(".note.alert")).toBeNull(); expect(shadow(host).querySelector(".note.auto")!.textContent).toContain("archivado");
  });
  it("builds the create URL without a name when the title is only a phone, and drops the saved-contact code", () => {
    expect(whatsappCreateBusinessUrl({ base: "https://crm.example", title: "+54 9 3442 45-3797", phone: "+5493442453797" })).toBe("https://crm.example/accounts/new?telefono=%2B5493442453797");
    expect(whatsappCreateBusinessUrl({ base: "https://crm.example", title: "Cabañas Sol · H123", phone: null })).toBe("https://crm.example/accounts/new?nombre=Caba%C3%B1as+Sol");
    expect(whatsappCreateBusinessUrl({ base: "https://crm.example", title: "", phone: "12-34" })).toBe("https://crm.example/accounts/new");
    expect(new URL(whatsappCreateBusinessUrl({ base: "https://crm.example", title: "x".repeat(500), phone: null })).searchParams.get("nombre")!.length).toBe(120);
  });
  it("«Buscar en el CRM» searches the chat's phone and carries it as the creation prefill (spec 98 §17)", () => {
    // Arrange
    const host = renderBanner({ context: context([]), selected: null, register: null, title: "+54 9 3442 45-3797", phone: "+54 9 3442 45-3797", crmBase: "https://crm.example", onSelect: () => {} });
    // Act
    const link = [...shadow(host).querySelectorAll<HTMLAnchorElement>(".body a")].find(a => a.textContent === "Buscar en el CRM")!;
    // Assert
    expect(link.textContent).toBe("Buscar en el CRM"); expect(link.target).toBe("_blank");
    expect(link.href).toBe("https://crm.example/accounts?q=%2B5493442453797&createPhone=%2B5493442453797");
    expect(new URL(link.href).searchParams.get("createPhone")).toBe("+5493442453797");
  });
  it("builds the search link only from a readable phone", () => {
    expect(whatsappSearchOrCreateUrl({ base: "https://crm.example", phone: "3442 45-3797" })).toBe("https://crm.example/accounts?q=3442453797&createPhone=3442453797");
    expect(whatsappSearchOrCreateUrl({ base: "https://crm.example", phone: null })).toBe("https://crm.example/accounts");
    expect(whatsappSearchOrCreateUrl({ base: "https://crm.example", phone: "12-34" })).toBe("https://crm.example/accounts");
  });
  it("offers an update only when a newer version is published or the server requires one", () => {
    expect(pendingUpdate({ context: { ...context(), latestVersion: "1.3.0" }, version: "1.2.0" })).toBe("1.3.0");
    expect(pendingUpdate({ context: { ...context(), latestVersion: "1.2.0" }, version: "1.2.0" })).toBeNull();
    expect(pendingUpdate({ context: { ...context(), latestVersion: "1.1.0" }, version: "1.2.0" })).toBeNull();
    expect(pendingUpdate({ context: null, version: "1.1.0", requiredVersion: "1.2.0" })).toBe("1.2.0");
    const host = renderBanner({ context: { ...context(), latestVersion: "1.3.0" }, selected: null, register: null, version: "1.2.0", crmBase: "https://crm.example", onSelect: () => {} });
    expect(shadow(host).textContent).toContain("Hay una versión nueva del script (1.3.0)");
    expect(shadow(host).querySelector<HTMLAnchorElement>(".update a")!.href).toBe("https://crm.example/userscripts/hospeda-crm.user.js");
    expect(shadow(host).querySelector(".launcher")!.getAttribute("aria-label")).toContain("Hay una actualización");
  });
  it("follows WhatsApp's theme in auto mode and honours a forced theme", () => {
    document.body.classList.add("dark");
    expect(isDark()).toBe(true); expect(renderBanner({ context: null, selected: null, register: null, onSelect: () => {} }).classList.contains("dark")).toBe(true);
    gmValues.set("hospeda-userscript-theme", "light"); expect(isDark()).toBe(false);
    document.body.classList.remove("dark"); gmValues.set("hospeda-userscript-theme", "dark"); expect(isDark()).toBe(true);
  });
  it("keeps its own prefixed tokens and host tag, so WhatsApp's --primary cannot recolor the panel", () => {
    expect(PANEL_CSS).not.toMatch(/--(?!hc-)[a-z]/);
    expect(renderBanner({ context: null, selected: null, register: null, onSelect: () => {} }).tagName).toBe("HOSPEDA-CRM");
  });
  it("no longer restricts a new business to received messages", () => {
    const host = renderBanner({ context: context(), selected: { ...match, status: "new", statusLabel: "Nuevo" }, register: null, title: "Cabañas", onSelect: () => {} });
    expect(shadow(host).textContent).not.toContain("solo se registran los mensajes recibidos");
  });
  // Spec 103 B1 (finding 19): the script side of the context contract: responsible, «No contactar» notice and blocked outputs.
  it("spec 103 B1: shows the responsible and, with No contactar, the notice and a disabled «Mandar un mensaje»", () => {
    const open = renderBanner({ context: context(), selected: { ...match, assignedUserName: "Marta Gómez" }, register: null, title: "Cabañas", crmBase: "https://crm.example", onSelect: () => {} });
    expect(shadow(open).textContent).toContain("Responsable: Marta Gómez"); expect(button(open, "Mandar un mensaje")!.disabled).toBe(false);
    const blocked = renderBanner({ context: context(), selected: { ...match, assignedUserName: "Marta Gómez", doNotContact: true }, register: null, title: "Cabañas", crmBase: "https://crm.example", onSelect: () => {} });
    expect(shadow(blocked).textContent).toContain("Responsable: Marta Gómez"); expect(shadow(blocked).textContent).toContain("Este negocio pidió no ser contactado");
    expect(button(blocked, "Mandar un mensaje")!.disabled).toBe(true); expect(button(blocked, "Enviar material")!.disabled).toBe(true);
  });
  it("shows the unified missing-owner copy", () => {
    const host = renderBanner({ context: context(), selected: { ...match, assignedUserName: null }, register: null, title: "Cabañas", onSelect: () => {} });
    expect(shadow(host).textContent).toContain("Responsable: Sin responsable"); expect(shadow(host).textContent).not.toContain("Sin asignar");
  });
  it("refuses to open the preview when the chat changed since the panel was rendered", () => {
    const readMessages = vi.fn(() => [message("A1", "in", "Hola")]);
    const host = renderBanner({ context: context(), selected: match, register: new RegisterController("https://crm.example", "hcu_test"), title: "Cabañas del Río · H1234", phone: null, readMessages, isCurrentChat: () => false, onSelect: () => {} });
    readMessages.mockClear(); button(host, "Registrar mensajes")!.click();
    expect(readMessages).not.toHaveBeenCalled();
    expect(shadow(host).textContent).toContain("El chat cambió");
    expect(shadow(host).querySelector(".list")).toBeNull();
  });
  it("previews, counts the selection and registers only the chosen messages", async () => {
    const register = new RegisterController("https://crm.example", "hcu_test");
    const submit = vi.spyOn(register, "submit").mockResolvedValue([{ externalId: "A1", status: "created" }]);
    const host = renderBanner({ context: context(), selected: match, register, title: "Cabañas del Río · H1234", phone: "+5493442123456", readMessages: () => [message("A1", "out", "Hola"), message("A2", "in", "Buenas")], isCurrentChat: () => true, onSelect: () => {} });
    expect(shadow(host).querySelector<HTMLButtonElement>(".launcher")?.getAttribute("aria-label")).toContain("H1234 · 2 nuevos");
    button(host, "Registrar mensajes")!.click();
    expect(shadow(host).textContent).toContain("1 enviado"); expect(shadow(host).textContent).toContain("1 recibido");
    const rows = [...shadow(host).querySelectorAll<HTMLInputElement>(".row input")]; rows[1]!.click();
    expect(shadow(host).textContent).toContain("1 de 2 seleccionados");
    button(host, "Registrar 1 mensaje")!.click(); await vi.waitFor(() => expect(shadow(host).textContent).toContain("1 registrados"));
    expect(submit).toHaveBeenCalledWith("1234", { title: "Cabañas del Río · H1234", phone: "+5493442123456" }, [message("A1", "out", "Hola")]);
    expect(button(host, "Cerrar")).toBeTruthy();
  });
  it("spec 114: a document matched by file name shows the automatic material, never sends it, and a manual choice overrides it", async () => {
    gmValues.set("hospeda-userscript-token", "hcu_test");
    const A = "6f1d3c0e-5a54-4f6e-9f53-2f7a4b1c9d10", B = "7a2e4d1f-6b65-4a7f-8a64-3a8b5c2d0e21";
    vi.stubGlobal("GM_xmlhttpRequest", (init: { onload: (response: unknown) => void }) => init.onload({ status: 200, response: { blocked: null, materials: [{ id: A, title: "Presentación", categories: [], format: "pdf", formatLabel: "PDF", version: 2, fileName: "a.pdf", dhash: null }, { id: B, title: "Otro", categories: [], format: "pdf", formatLabel: "PDF", version: 1, fileName: "b.pdf", dhash: null }] } }));
    const register = new RegisterController("https://crm.example", "hcu_test");
    const submit = vi.spyOn(register, "submit").mockResolvedValue([{ externalId: "A1", status: "created" }]);
    const doc = { ...message("A1", "out", "[documento: A.PDF]"), media: "document" as const, mediaInfo: { fileName: "A.PDF" } };
    const host = renderBanner({ context: context(), selected: match, register, title: "Cabañas del Río · H1234", phone: null, crmBase: "https://crm.example", readMessages: () => [doc, message("A2", "in", "Hola")], isCurrentChat: () => true, onSelect: () => {} });
    button(host, "Registrar mensajes")!.click();
    const line = shadow(host).querySelector(".medialine")!;
    expect(line.closest("label")).toBeNull(); expect(shadow(host).querySelectorAll(".medialine")).toHaveLength(1);
    await vi.waitFor(() => expect(line.textContent).toContain("📄 Presentación · material")); expect(button(host, "Quitar")).toBeUndefined();
    const input = shadow(host).querySelector<HTMLInputElement>(".row input")!;
    button(host, "Cambiar")!.click(); expect(input.checked).toBe(true);
    await vi.waitFor(() => expect(shadow(host).querySelectorAll(".medialine button").length).toBeGreaterThan(2));
    [...shadow(host).querySelectorAll<HTMLButtonElement>(".medialine .row button")].find(item => item.textContent === "Agregar" && item.closest(".row")?.textContent?.includes("Otro"))!.click();
    expect(shadow(host).querySelector(".medialine")!.textContent).toContain("📄 Otro · material (elegido)"); expect(button(host, "Quitar")).toBeTruthy(); expect(input.checked).toBe(true);
    button(host, "Registrar 2 mensajes")!.click(); await vi.waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0]![2][0]).toEqual({ ...doc, mediaInfo: { fileName: "A.PDF", materialId: B } });
    expect(submit.mock.calls[0]![2][1]).toEqual(message("A2", "in", "Hola"));
    vi.stubGlobal("GM_xmlhttpRequest", undefined);
  });
  it("spec 114: the automatic match alone sends no materialId", async () => {
    gmValues.set("hospeda-userscript-token", "hcu_test");
    vi.stubGlobal("GM_xmlhttpRequest", (init: { onload: (response: unknown) => void }) => init.onload({ status: 200, response: { blocked: null, materials: [{ id: "6f1d3c0e-5a54-4f6e-9f53-2f7a4b1c9d10", title: "Foto", categories: [], format: "image", formatLabel: "Imagen", version: 1, fileName: null, dhash: "00ff00ff00ff00ff" }] } }));
    const register = new RegisterController("https://crm.example", "hcu_test");
    const submit = vi.spyOn(register, "submit").mockResolvedValue([{ externalId: "A1", status: "created" }]);
    const photo = { ...message("A1", "in", "[imagen]"), media: "image" as const, mediaInfo: { dhash: "00ff00ff00ff00fe" } };
    const host = renderBanner({ context: context(), selected: match, register, title: "Cabañas del Río · H1234", phone: null, crmBase: "https://crm.example", readMessages: () => [photo], isCurrentChat: () => true, onSelect: () => {} });
    button(host, "Registrar mensajes")!.click();
    await vi.waitFor(() => expect(shadow(host).querySelector(".medialine")!.textContent).toContain("📄 Foto · material"));
    button(host, "Registrar 1 mensaje")!.click(); await vi.waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0]![2][0]).toEqual(photo);
    vi.stubGlobal("GM_xmlhttpRequest", undefined);
  });
  it("spec 114 phase 3: a played voice note is transcribed in the preview and registers as text with the CRM's proof; an unplayed one registers as the placeholder", async () => {
    gmValues.set("hospeda-userscript-token", "hcu_test");
    const realFetch = globalThis.fetch, PROOF = "7a2e4d1f-6b65-4a7f-8a64-3a8b5c2d0e21", sent: FormData[] = [];
    vi.stubGlobal("GM_xmlhttpRequest", (init: { data: FormData; url: string; onload: (response: unknown) => void }) => { sent.push(init.data); init.onload({ status: 200, response: { ok: true, text: "Hola, ¿tienen lugar?", transcriptionId: PROOF } }); return { abort() {} }; });
    vi.stubGlobal("fetch", async () => ({ blob: async () => new Blob([new Uint8Array(8)], { type: "audio/ogg; codecs=opus" }) }));
    document.body.innerHTML = `<div data-id="AUD1"><audio src="blob:https://web.whatsapp.com/x"></audio></div><div data-id="AUD2"><div data-testid="ptt_audio_body"></div></div>`;
    const register = new RegisterController("https://crm.example", "hcu_test");
    const submit = vi.spyOn(register, "submit").mockResolvedValue([{ externalId: "AUD1", status: "created" }]);
    const played = { ...message("AUD1", "in", "[audio 0:12]"), media: "audio" as const, mediaInfo: { durationSeconds: 12 } }, unplayed = { ...message("AUD2", "in", "[audio 0:05]"), media: "audio" as const, mediaInfo: { durationSeconds: 5 } };
    const host = renderBanner({ context: context(), selected: match, register, title: "Cabañas del Río · H1234", phone: null, crmBase: "https://crm.example", readMessages: () => [played, unplayed], isCurrentChat: () => true, onSelect: () => {} });
    button(host, "Registrar mensajes")!.click();
    const lines = [...shadow(host).querySelectorAll(".medialine")]; expect(lines).toHaveLength(2); expect(lines.every(line => !line.closest("label"))).toBe(true);
    await vi.waitFor(() => expect(lines[0]!.textContent).toContain("🎤 Audio transcripto"));
    expect(shadow(host).querySelector(".row .text")!.textContent).toBe("Hola, ¿tienen lugar?");
    expect(lines[1]!.textContent).toContain("Reproducí el audio en WhatsApp para transcribirlo");
    const input = shadow(host).querySelectorAll<HTMLInputElement>(".row input")[1]!; button(host, "Volver a leer")!.click(); expect(input.checked).toBe(true);
    expect(sent).toHaveLength(1); expect(sent[0]!.get("accountId")).toBe("1234"); expect(sent[0]!.get("externalId")).toBe("AUD1"); expect(sent[0]!.get("durationSeconds")).toBe("12"); expect((sent[0]!.get("file") as File).size).toBe(8);
    button(host, "Registrar 2 mensajes")!.click(); await vi.waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0]![2]).toEqual([{ ...played, text: "Hola, ¿tienen lugar?", mediaInfo: { durationSeconds: 12, transcribed: true, transcriptionId: PROOF } }, unplayed]);
    vi.stubGlobal("GM_xmlhttpRequest", undefined); vi.stubGlobal("fetch", realFetch); document.body.innerHTML = "";
  });
  it("waits hidden for WhatsApp's rail instead of floating first and jumping", () => {
    vi.useFakeTimers(); waitForRail(5000);
    const launcher = () => document.getElementById("hospeda-userscript-banner")!.shadowRoot!.querySelector<HTMLElement>(".launcher")!;
    renderBanner({ context: null, selected: null, register: null, onSelect: () => {} });
    expect(launcher().classList.contains("waiting")).toBe(true); expect(launcher().classList.contains("rail")).toBe(false);
    const footer = document.createElement("div"); footer.dataset.testid = "navbar-footer-section"; document.body.append(footer);
    footer.getBoundingClientRect = () => ({ top: 701, left: 12, width: 40, height: 100, bottom: 801, right: 52, x: 12, y: 701, toJSON: () => ({}) });
    vi.advanceTimersByTime(300);
    expect(launcher().classList.contains("rail")).toBe(true); expect(launcher().classList.contains("waiting")).toBe(false);
    footer.remove(); waitForRail(0); vi.useRealTimers();
  });
  it("ignores the rail while WhatsApp still draws it off screen and follows it once it settles", () => {
    vi.useFakeTimers(); waitForRail(5000);
    const footer = document.createElement("div"); footer.dataset.testid = "navbar-footer-section"; document.body.append(footer);
    let left = -379; footer.getBoundingClientRect = () => ({ top: 701, left, width: 40, height: 100, bottom: 801, right: left + 40, x: left, y: 701, toJSON: () => ({}) });
    renderBanner({ context: null, selected: null, register: null, onSelect: () => {} });
    const launcher = () => document.getElementById("hospeda-userscript-banner")!.shadowRoot!.querySelector<HTMLElement>(".launcher")!;
    expect(launcher().classList.contains("waiting")).toBe(true);
    left = 12; vi.advanceTimersByTime(300); expect(launcher().style.left).toBe("12px");
    left = 20; vi.advanceTimersByTime(1100); expect(launcher().style.left).toBe("20px");
    footer.remove(); waitForRail(0); vi.useRealTimers();
  });
  it("floats the launcher once the wait for the rail runs out", () => {
    vi.useFakeTimers(); waitForRail(1000);
    renderBanner({ context: null, selected: null, register: null, onSelect: () => {} });
    vi.advanceTimersByTime(1300);
    const launcher = document.getElementById("hospeda-userscript-banner")!.shadowRoot!.querySelector<HTMLElement>(".launcher")!;
    expect(launcher.classList.contains("waiting")).toBe(false); expect(launcher.classList.contains("rail")).toBe(false);
    waitForRail(0); vi.useRealTimers();
  });
  it("lays the launcher over WhatsApp's left rail when it is on screen, else floats it", () => {
    const floating = renderBanner({ context: null, selected: null, register: null, onSelect: () => {} }).shadowRoot!.querySelector<HTMLElement>(".launcher")!;
    expect(floating.classList.contains("rail")).toBe(false);
    const footer = document.createElement("div"); footer.dataset.testid = "navbar-footer-section"; document.body.append(footer);
    footer.getBoundingClientRect = () => ({ left: 12, top: 701, right: 52, bottom: 829, width: 40, height: 128, x: 12, y: 701, toJSON: () => ({}) }) as DOMRect;
    const rail = renderBanner({ context: null, selected: null, register: null, onSelect: () => {} }).shadowRoot!.querySelector<HTMLElement>(".launcher")!;
    expect(rail.classList.contains("rail")).toBe(true); expect([rail.style.left, rail.style.top]).toEqual(["12px", "649px"]);
    expect(footer.contains(rail)).toBe(false); footer.remove();
  });
  it("minimizes to the launcher and reopens", () => {
    const host = renderBanner({ context: null, selected: null, register: null, onSelect: () => {} });
    shadow(host).querySelector<HTMLButtonElement>("button[aria-label='Minimizar']")!.click();
    expect(shadow(host).querySelector(".panel")).toBeNull();
    shadow(host).querySelector<HTMLButtonElement>(".launcher")!.click(); expect(shadow(host).querySelector(".panel")).not.toBeNull();
  });
});

describe("open WhatsApp notice", () => {
  const out = { externalId: "true_1", direction: "out" as const, text: "Hola", sentAt: null, author: null };
  const incoming = { ...out, externalId: "false_1", direction: "in" as const };
  const now = new Date("2026-10-23T15:00:00.000Z").getTime();
  it("warns only when an attempt is open and the preview has a sent message", () => {
    expect(openWhatsappNotice(undefined, [out], now)).toBeNull();
    expect(openWhatsappNotice([], [out], now)).toBeNull();
    expect(openWhatsappNotice([{ openedAt: "2026-10-23T13:15:00.000Z" }], [incoming], now)).toBeNull();
    expect(openWhatsappNotice([{ openedAt: "2026-10-23T13:15:00.000Z" }], [out], now)).toMatch(/^Tenés un WhatsApp abierto desde el CRM .* no se registra dos veces\.$/);
    expect(openWhatsappNotice([{ openedAt: "2026-10-23T13:15:00.000Z" }, { openedAt: "2026-10-23T14:00:00.000Z" }], [out], now)).toMatch(/^Tenés 2 WhatsApp abiertos/);
  });
  it("counts only attempts the CRM would complete: opened within 24 h before a previewed send", () => {
    expect(openWhatsappNotice([{ openedAt: "2026-10-20T15:00:00.000Z" }], [out], now)).toBeNull();
    expect(openWhatsappNotice([{ openedAt: "2026-10-20T15:00:00.000Z" }], [{ ...out, sentAt: "2026-10-21T10:00:00.000Z" }], now)).toMatch(/^Tenés un WhatsApp abierto/);
    expect(openWhatsappNotice([{ openedAt: "2026-10-23T16:00:00.000Z" }], [out], now)).toBeNull();
  });
});

describe("CRM page announcement", () => {
  it("marks the page with the installed version and notifies it", () => {
    const listener = vi.fn(); document.addEventListener(INSTALLED_EVENT, listener);
    announceInstalled(document);
    expect(document.documentElement.getAttribute(INSTALLED_ATTRIBUTE)).toBe(USERSCRIPT_VERSION); expect(listener).toHaveBeenCalledTimes(1);
    document.removeEventListener(INSTALLED_EVENT, listener); document.documentElement.removeAttribute(INSTALLED_ATTRIBUTE);
  });
});

describe("proactive update prompt", () => {
  beforeEach(() => { gmValues.clear(); resetUpdatePrompt(); });
  const prompt = () => document.getElementById(UPDATE_PROMPT_ID)?.shadowRoot ?? null;
  const button = (root: ShadowRoot, text: string) => [...root.querySelectorAll("button")].find(item => item.textContent === text)!;
  const show = (input: { latest?: string | null; required?: string | null }) => showUpdatePrompt({ installed: "1.2.0", crmBase: "https://crm.example", dark: false, ...input });
  it("appears for a newer published version and links to the served script", () => {
    expect(show({ latest: "1.2.0" })).toBeNull(); expect(show({ latest: "1.1.9" })).toBeNull();
    show({ latest: "1.3.0" });
    expect(prompt()!.textContent).toContain("Hay una versión nueva de Hospeda");
    expect(prompt()!.querySelector<HTMLAnchorElement>("a.btn.primary")!.href).toBe("https://crm.example/userscripts/hospeda-crm.user.js");
  });
  it("snoozes a version for a day across page loads, but asks again for a newer one", () => {
    show({ latest: "1.3.0" }); button(prompt()!, "Más tarde").click();
    expect(document.getElementById(UPDATE_PROMPT_ID)).toBeNull();
    resetUpdatePrompt(); expect(show({ latest: "1.3.0" })).toBeNull();
    expect(show({ latest: "1.4.0" })).not.toBeNull();
  });
  it("never snoozes a version the server already rejects beyond this page load", () => {
    show({ required: "1.3.0" }); expect(prompt()!.textContent).toContain("ya no funciona con el CRM");
    button(prompt()!, "Más tarde").click(); expect(show({ required: "1.3.0" })).toBeNull();
    resetUpdatePrompt(); expect(show({ required: "1.3.0" })).not.toBeNull();
  });
  it("is rendered once per version instead of stacking on every check", () => {
    show({ latest: "1.3.0" }); show({ latest: "1.3.0" });
    expect(document.querySelectorAll(`#${UPDATE_PROMPT_ID}`)).toHaveLength(1);
  });
  it("checks again on returning to the tab, but not on every quick switch", () => {
    let now = 0; const check = vi.fn(), onVisible = throttled(check, 120_000, () => now);
    onVisible(); now = 30_000; onVisible(); expect(check).toHaveBeenCalledTimes(1);
    now = 130_000; onVisible(); expect(check).toHaveBeenCalledTimes(2);
  });
});

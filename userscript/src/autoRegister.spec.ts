import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, registerBatch, type Match } from "./api";
import { AUTO_MESSAGES, AutoRegisterController, autoEligibility, inboxUrl, registeredMessage, severalMessage } from "./autoRegister";
import { PANEL_CSS } from "./styles";
import { getConversationPanel, outboundDeliveryState, readChat } from "./selectors";
import { cacheAccepted, registrationMessages } from "./register";
import { forgetTranscripts, rememberTranscript } from "./previewAudio";

vi.mock("./api", async original => ({ ...(await original<typeof import("./api")>()), registerBatch: vi.fn() }));
vi.mock("./selectors", async original => ({ ...(await original<typeof import("./selectors")>()), getConversationPanel: vi.fn(), outboundDeliveryState: vi.fn(), readChat: vi.fn() }));
const match=(overrides:Partial<Match>={}):Match=>({accountId:"12",code:"H12",name:"Hospedaje",city:null,assignedUserName:null,doNotContact:false,restrictionActive:false,archived:false,url:"/accounts/12",autoRegister:{enabled:true,since:"2026-10-25T00:00:00.000Z"},...overrides});
const message=(externalId:string,direction:"in"|"out"="in",sentAt:string|null="2026-10-26T12:00:00.000Z")=>({externalId,direction,text:externalId,sentAt,author:null});
let panel:HTMLElement, current:string, status:ReturnType<typeof vi.fn>;
const gm=new Map<string,unknown>();
function setup(msgs= [message("one")]) { panel=document.createElement("main"); document.body.replaceChildren(panel); for(const id of ["one","two","three","four","five","six"]) { const row=document.createElement("div");row.dataset.id=id;panel.append(row); }current="chat";status=vi.fn();vi.mocked(getConversationPanel).mockReturnValue(panel);vi.mocked(readChat).mockReturnValue({ok:true,title:"Hospedaje",phone:null,code:"H12",group:false,messages:msgs});vi.mocked(outboundDeliveryState).mockReturnValue("sent");vi.mocked(registerBatch).mockResolvedValue({results:[]});return new AutoRegisterController("https://crm.test","hcu_test","12","2026-10-25T00:00:00.000Z","chat",()=>current,status); }
describe("automatic registration eligibility",()=>{
 it("sends media and its details for both directions and preserves legacy payloads",()=>{const doc={...message("doc","out"),media:"document" as const,mediaInfo:{fileName:"a.pdf"}},photo={...message("photo","in"),media:"image" as const};expect(registrationMessages([doc,photo,message("old")])).toEqual([doc,photo,message("old")]);});
 it("activates only for one server eligible business",()=>{expect(autoEligibility(match(),[match()],true).active).toBe(true);expect(autoEligibility(match(),[match(),match({accountId:"13"})],true).message).toContain("2 negocios");});
 it("explains administrator-off and manual reasons",()=>{expect(autoEligibility(match({autoRegister:{enabled:false,reason:"auto_disabled",since:"2026-10-25T00:00:00Z"}}),[match()],true).message).toBe(AUTO_MESSAGES.auto_disabled);expect(autoEligibility(match({autoRegister:{enabled:false,reason:"not_eligible",since:"2026-10-25T00:00:00Z"}}),[match()],true).message).toBe(AUTO_MESSAGES.not_eligible);});
});
describe("auto-register notices",()=>{
 const off=(reason:string,overrides:Partial<Match>={})=>match({autoRegister:{enabled:false,reason,since:"2026-10-25T00:00:00Z"},...overrides});
 it("names the exact reason",()=>{
  const kind=(m:Match|null,list:Match[]=m?[m]:[])=>autoEligibility(m,list,true).kind;
  expect(kind(match())).toBe("active");
  expect(kind(null)).toBe("no_business");
  expect(kind(match(),[match(),match({accountId:"13"})])).toBe("several");
  expect(kind(off("global_disabled"))).toBe("global_disabled");
  expect(kind(off("auto_disabled"))).toBe("auto_disabled");
  expect(kind(off("not_eligible",{doNotContact:true}))).toBe("do_not_contact");
  expect(kind(off("not_eligible",{restrictionActive:true}))).toBe("do_not_contact");
  expect(kind(off("not_eligible",{archived:true}))).toBe("archived");
  expect(kind(match({canContact:false}))).toBe("active");// a visible business of another seller registers by itself (2026-12-19)
  expect(kind(off("not_eligible",{canContact:false}))).toBe("not_eligible");
  expect(kind(off("not_eligible"))).toBe("not_eligible");
  expect(autoEligibility(match(),[match()],false).kind).toBe("auto_disabled");
 });
 it("has a distinct message per kind",()=>{expect(new Set(Object.values(AUTO_MESSAGES)).size).toBe(Object.keys(AUTO_MESSAGES).length);expect(severalMessage(3)).toContain("3 negocios");});
 it("builds the inbox link and the confirmation",()=>{expect(inboxUrl({base:"https://crm.example",accountId:"12"})).toBe("https://crm.example/inbox?account=12");expect(registeredMessage(1)).toBe("Se registró 1 mensaje en el CRM");expect(registeredMessage(3)).toBe("Se registraron 3 mensajes en el CRM");});
 it("calls onRegistered with only the newly created count (duplicates were already in the CRM)",async()=>{
  vi.useFakeTimers();vi.stubGlobal("GM_getValue",(k:string,f:unknown)=>f);vi.stubGlobal("GM_setValue",()=>{});
  const panel=document.createElement("main");const row=document.createElement("div");row.dataset.id="one";panel.append(row);document.body.replaceChildren(panel);
  vi.mocked(getConversationPanel).mockReturnValue(panel);vi.mocked(readChat).mockReturnValue({ok:true,title:"H",phone:null,code:"H12",group:false,messages:[message("one")]});
  vi.mocked(registerBatch).mockResolvedValue({results:[{externalId:"one",status:"created"},{externalId:"d",status:"duplicate"},{externalId:"x",status:"rejected",reason:"r"}]});
  const done=vi.fn();new AutoRegisterController("b","t","12","2026-10-25T00:00:00.000Z","chat",()=>"chat",()=>{},done).start();
  vi.setSystemTime(new Date("2026-10-26T12:00:00Z"));await vi.advanceTimersByTimeAsync(5000);expect(done).toHaveBeenCalledWith(1);
  vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();
 });
});
describe("panel styles for small screens",()=>{
 it("has short-height, narrow and touch rules",()=>{for(const rule of ["@media (max-height:820px)","@media (max-height:820px) and (pointer:coarse)","@media (max-width:1100px)","@media (pointer:coarse)",".tpl-list",".mat-list"])expect(PANEL_CSS).toContain(rule);});
});
describe("AutoRegisterController",()=>{
 beforeEach(()=>{gm.clear();vi.stubGlobal("GM_getValue",(key:string,fallback:unknown)=>gm.get(key)??fallback);vi.stubGlobal("GM_setValue",(key:string,value:unknown)=>gm.set(key,value));vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-26T12:00:00Z"));setup();});afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
 it("waits five quiet seconds and sends only timestamped messages since activation",async()=>{const controller=setup([message("old", "in","2026-10-24T00:00:00Z"),message("no-time","in",null),message("fresh")]);controller.start();await vi.advanceTimersByTimeAsync(4999);expect(registerBatch).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);expect(registerBatch).toHaveBeenCalledTimes(1);expect(vi.mocked(registerBatch).mock.calls[0]![2].messages).toEqual([message("fresh")]);controller.stop();});
 it("passes media end to end for sent and received rows (spec 114)",async()=>{const messages=[{...message("document","out"),media:"document" as const},{...message("photo","out"),media:"image" as const},{...message("incoming-photo","in"),media:"image" as const}];const controller=setup(messages);for(const id of ["document","photo"]){const row=document.createElement("div");row.dataset.id=id;panel.append(row);}controller.start();await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledOnce();expect(vi.mocked(registerBatch).mock.calls[0]![2].messages).toEqual([messages[0],messages[1],messages[2]]);controller.stop();});
 it("sends a note already transcribed with its text and reports the accepted ids",async()=>{const audio={...message("one"),text:"[audio 0:12]",media:"audio" as const,mediaInfo:{durationSeconds:12}};setup([audio]);vi.mocked(registerBatch).mockResolvedValue({results:[{externalId:"one",status:"created"},{externalId:"bad",status:"rejected"}]});rememberTranscript("12:one",{text:"Hola",transcriptionId:"p"});const accepted=vi.fn(),controller=new AutoRegisterController("b","t","12","2026-10-25T00:00:00.000Z","chat",()=>"chat",()=>{},()=>{},accepted);controller.start();await vi.advanceTimersByTimeAsync(5000);expect(vi.mocked(registerBatch).mock.calls[0]![2].messages).toEqual([{...audio,text:"Hola",mediaInfo:{durationSeconds:12,transcribed:true,transcriptionId:"p"}}]);expect(accepted).toHaveBeenCalledWith(["one"]);controller.stop();forgetTranscripts();});
 it("limits batches to 50 and skips pending and failed outbound messages",async()=>{const msgs=Array.from({length:53},(_,i)=>message(`m${i}`,i<2?"out":"in"));setup(msgs);const rows=[...panel.querySelectorAll<HTMLElement>("[data-id]")];vi.mocked(outboundDeliveryState).mockImplementation(row=>row===rows[0]?"pending":row===rows[1]?"failed":"sent");const controller=setup(msgs);controller.start();await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(1);expect(vi.mocked(registerBatch).mock.calls[0]![2].messages).toHaveLength(50);controller.stop();});
 it("debounces and respects one batch per ten seconds",async()=>{const controller=setup([message("one")]);controller.start();await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(1);vi.mocked(readChat).mockReturnValue({ok:true,title:"Hospedaje",phone:null,code:"H12",group:false,messages:[message("two")]});panel.append(document.createElement("div"));await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(2);controller.stop();});
 it("never resends cached or server-rejected ids",async()=>{cacheAccepted([{externalId:"cached",status:"created"}]);const controller=setup([message("cached"),message("voided")]);vi.mocked(registerBatch).mockResolvedValue({results:[{externalId:"voided",status:"rejected",reason:"Anulado"}]});vi.mocked(readChat).mockReturnValue({ok:true,title:"Hospedaje",phone:null,code:"H12",group:false,messages:[message("cached"),message("voided")]});controller.start();await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(1);expect(vi.mocked(registerBatch).mock.calls[0]![2].messages).toEqual([message("voided")]);vi.mocked(readChat).mockReturnValue({ok:true,title:"Hospedaje",phone:null,code:"H12",group:false,messages:[message("voided")]});panel.dispatchEvent(new Event("change"));await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).toHaveBeenCalledTimes(1);controller.stop();});
 it("cancels on chat switch and disconnects on stop",async()=>{const controller=setup();controller.start();current="other";await vi.advanceTimersByTimeAsync(5000);expect(registerBatch).not.toHaveBeenCalled();expect(controller["observer"]).toBeTruthy();controller.stop();expect(controller["observer"]).toBeNull();});
 it("retries network errors at most three times and stops on 409",async()=>{const controller=setup();vi.mocked(registerBatch).mockRejectedValue(new Error("network"));controller.start();await vi.advanceTimersByTimeAsync(5000);await vi.runAllTimersAsync();expect(registerBatch).toHaveBeenCalledTimes(3);expect(status).toHaveBeenCalledWith(expect.stringContaining("No pude registrar 1 mensajes"));controller.stop();const conflict=setup();vi.mocked(registerBatch).mockRejectedValue(new ApiError("Ya no es elegible",409));conflict.start();await vi.advanceTimersByTimeAsync(5000);await vi.runAllTimersAsync();expect(status).toHaveBeenCalledWith("Ya no es elegible");conflict.stop();});
});

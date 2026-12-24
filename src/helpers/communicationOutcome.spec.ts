import {describe,expect,it} from 'vitest';
import {communicationSummary,defaultHow,dueDateForChoice,formatTaskDay,nextChoices,nextNoAnswerStreak,nextStepOptions,outcomeVerifies,PAST_DATE_MESSAGE,planCommunication,resolveNextStep,SALE_REJECTED_RETAKE_HINT,soldInfo,taskForOutcome,type NextChoice} from './communicationOutcome';
import {communicationHows,communicationOutcomes} from './businessStatus';

const today='2026-12-02';

describe('step 3 options and defaults',()=>{
 it('follows the table of §Registrar comunicación',()=>{
  expect(nextStepOptions.no_answer).toMatchObject({question:'¿Cuándo volvés a intentar?',presets:['later_today','tomorrow','in_2_days'],pick:true,never:false,defaultNext:{kind:'preset',choice:'tomorrow'}});
  expect(nextStepOptions.talked).toMatchObject({question:'¿Cuándo lo volvés a contactar?',presets:['in_3_days','in_1_week','in_2_weeks'],defaultNext:{kind:'preset',choice:'in_1_week'}});
  expect(nextStepOptions.interested).toMatchObject({question:'¿Cuándo lo volvés a contactar?',presets:['tomorrow','in_3_days','in_1_week'],defaultNext:{kind:'preset',choice:'in_3_days'}});
  expect(nextStepOptions.not_interested).toMatchObject({question:'¿Lo retomamos más adelante?',presets:['in_3_months','in_6_months'],pick:true,never:true,defaultNext:{kind:'never'}});
  expect(nextStepOptions.sold).toEqual({question:null,presets:[],pick:false,never:false,defaultNext:{kind:'none'}});
 });
 it('only offers presets that exist, and every default is accepted by its own outcome',()=>{
  for(const outcome of communicationOutcomes){
   for(const choice of nextStepOptions[outcome].presets)expect(nextChoices).toContain(choice);
   expect(resolveNextStep({outcome,next:nextStepOptions[outcome].defaultNext,today}).ok).toBe(true);
  }
 });
 it('preselects the channel the dialog was opened from',()=>{
  expect(defaultHow({openedFrom:'whatsapp'})).toBe('whatsapp');
  expect(defaultHow({openedFrom:'call'})).toBe('call');
  expect(defaultHow({openedFrom:'general'})).toBeNull();
 });
 it('starts with Instagram on a business without phone that has Instagram, «Otro» without either (owner decision N16)',()=>{
  expect(defaultHow({openedFrom:'general',phoneless:true,instagram:true})).toBe('instagram');
  expect(defaultHow({openedFrom:'general',phoneless:true})).toBe('other');
  expect(defaultHow({openedFrom:'general',instagram:true})).toBeNull();
  expect(defaultHow({openedFrom:'whatsapp',phoneless:true,instagram:true})).toBe('whatsapp');
 });
});

describe('dueDateForChoice (Argentine calendar days)',()=>{
 const cases:[NextChoice,string,string][]=[
  ['later_today',today,'2026-12-02'],['tomorrow',today,'2026-12-03'],['in_2_days',today,'2026-12-04'],['in_3_days',today,'2026-12-05'],
  ['in_1_week',today,'2026-12-09'],['in_2_weeks',today,'2026-12-16'],['in_3_months',today,'2027-03-02'],['in_6_months',today,'2027-06-02'],
  ['in_1_week','2026-12-28','2027-01-04'],['tomorrow','2028-02-28','2028-02-29'],['tomorrow','2026-12-31','2027-01-01'],
  ['in_3_months','2026-11-30','2027-02-28'],['in_3_months','2027-11-30','2028-02-29'],['in_6_months','2026-08-31','2027-02-28'],['in_3_months','2027-01-31','2027-04-30'],
 ];
 for(const [choice,from,expected] of cases)it(`${choice} from ${from} → ${expected}`,()=>expect(dueDateForChoice({choice,today:from})).toBe(expected));
});

describe('automatic task, verification and streak',()=>{
 it('titles «No atendió» by channel',()=>{
  expect(communicationHows.map(how=>taskForOutcome({outcome:'no_answer',how}).title)).toEqual(['Volver a pasar','Volver a llamar','Volver a escribir','Volver a escribir por Instagram','Volver a contactar']);
 });
 it('maps every other outcome to its title and kind',()=>{
  expect(taskForOutcome({outcome:'talked',how:'call'})).toEqual({title:'Volver a contactar',kind:'next_contact'});
  expect(taskForOutcome({outcome:'interested',how:'call'})).toEqual({title:'Seguir con la propuesta',kind:'next_contact'});
  expect(taskForOutcome({outcome:'not_interested',how:'call'})).toEqual({title:'Retomar',kind:'retake'});
  expect(taskForOutcome({outcome:'sold',how:'call'})).toEqual({title:'Preguntarle cómo le va',kind:'sold_followup'});
 });
 it('verifies on every outcome except No atendió',()=>{
  expect(communicationOutcomes.filter(outcome=>outcomeVerifies({outcome}))).toEqual(['talked','interested','not_interested','sold']);
 });
 it('counts consecutive No atendió and resets on anything else',()=>{
  expect(nextNoAnswerStreak({streak:0,outcome:'no_answer'})).toBe(1);
  expect(nextNoAnswerStreak({streak:1,outcome:'no_answer'})).toBe(2);
  for(const outcome of ['talked','interested','not_interested','sold'] as const)expect(nextNoAnswerStreak({streak:4,outcome})).toBe(0);
 });
});

describe('resolveNextStep',()=>{
 it('rejects presets of another outcome, Nunca outside No le interesa and an empty answer',()=>{
  expect(resolveNextStep({outcome:'talked',next:{kind:'preset',choice:'later_today'},today})).toMatchObject({ok:false,error:{code:'INVALID_NEXT'}});
  expect(resolveNextStep({outcome:'interested',next:{kind:'never'},today})).toMatchObject({ok:false,error:{code:'INVALID_NEXT'}});
  expect(resolveNextStep({outcome:'no_answer',next:{kind:'none'},today})).toMatchObject({ok:false,error:{code:'INVALID_NEXT'}});
  expect(resolveNextStep({outcome:'sold',next:{kind:'preset',choice:'tomorrow'},today})).toMatchObject({ok:false,error:{code:'INVALID_NEXT'}});
 });
 it('accepts a picked date from today on and rejects past or invalid days',()=>{
  expect(resolveNextStep({outcome:'talked',next:{kind:'date',date:today},today})).toEqual({ok:true,dueDate:today});
  expect(resolveNextStep({outcome:'not_interested',next:{kind:'date',date:'2027-05-01'},today})).toEqual({ok:true,dueDate:'2027-05-01'});
  expect(resolveNextStep({outcome:'talked',next:{kind:'date',date:'2026-12-01'},today})).toEqual({ok:false,error:{code:'PAST_DATE',message:PAST_DATE_MESSAGE}});
  expect(resolveNextStep({outcome:'talked',next:{kind:'date',date:'2026-02-30'},today})).toMatchObject({ok:false,error:{code:'INVALID_NEXT'}});
 });
 it('schedules the Aceptó follow-up at +7 days and No le interesa + Nunca without a task',()=>{
  expect(resolveNextStep({outcome:'sold',next:{kind:'none'},today})).toEqual({ok:true,dueDate:'2026-12-09'});
  expect(resolveNextStep({outcome:'not_interested',next:{kind:'never'},today})).toEqual({ok:true,dueDate:null});
 });
});

describe('planCommunication (HU-01 to HU-04)',()=>{
 it('HU-01: Llamada + No atendió + Mañana moves Nuevo → Contactado, streak 1, «Volver a llamar» tomorrow, not verified',()=>{
  const result=planCommunication({status:'new',outcome:'no_answer',how:'call',next:{kind:'preset',choice:'tomorrow'},verified:false,noAnswerStreak:0,today});
  expect(result).toEqual({ok:true,plan:{previousStatus:'new',status:'contacted',statusChanged:true,verify:false,noAnswerStreak:1,task:{title:'Volver a llamar',kind:'next_contact',dueDate:'2026-12-03'},createSale:false,closeKinds:['next_contact','retake','trial_ended']}});
 });
 it('HU-02: Hablamos on Nuevo → En conversación, verified, streak 0, «Volver a contactar» at +7; on Interesado the status stays',()=>{
  const result=planCommunication({status:'new',outcome:'talked',how:'whatsapp',next:{kind:'preset',choice:'in_1_week'},verified:false,noAnswerStreak:2,today});
  expect(result.ok&&result.plan).toMatchObject({status:'in_conversation',statusChanged:true,verify:true,noAnswerStreak:0,task:{title:'Volver a contactar',dueDate:'2026-12-09'}});
  const interested=planCommunication({status:'interested',outcome:'talked',how:'call',next:{kind:'preset',choice:'in_3_days'},verified:true,noAnswerStreak:0,today});
  expect(interested.ok&&interested.plan).toMatchObject({status:'interested',statusChanged:false,verify:false});
 });
 it('HU-03: Le interesa default → «Seguir con la propuesta» at +3; No le interesa in 3 months → «Retomar» retake; Nunca → no task',()=>{
  const interested=planCommunication({status:'contacted',outcome:'interested',how:'call',next:nextStepOptions.interested.defaultNext,verified:true,noAnswerStreak:0,today});
  expect(interested.ok&&interested.plan).toMatchObject({status:'interested',task:{title:'Seguir con la propuesta',kind:'next_contact',dueDate:'2026-12-05'}});
  const retake=planCommunication({status:'interested',outcome:'not_interested',how:'call',next:{kind:'preset',choice:'in_3_months'},verified:true,noAnswerStreak:0,today});
  expect(retake.ok&&retake.plan).toMatchObject({status:'not_interested',task:{title:'Retomar',kind:'retake',dueDate:'2027-03-02'}});
  const never=planCommunication({status:'interested',outcome:'not_interested',how:'call',next:{kind:'never'},verified:true,noAnswerStreak:0,today});
  expect(never.ok&&never.plan.task).toBeNull();
 });
 it('HU-04: Aceptó → Aceptó with a pending sale and «Preguntarle cómo le va» at +7',()=>{
  const result=planCommunication({status:'interested',outcome:'sold',how:'in_person',next:{kind:'none'},verified:true,noAnswerStreak:0,today});
  expect(result.ok&&result.plan).toMatchObject({previousStatus:'interested',status:'sold_pending',createSale:true,task:{title:'Preguntarle cómo le va',kind:'sold_followup',dueDate:'2026-12-09'}});
  expect(result.ok&&result.plan.closeKinds).toEqual([]);// Owner decision N6: «Aceptó» keeps the pending tasks until the admin confirms.
 });
 it('rejects outcomes not offered for sold_pending/client (409) and past dates (400)',()=>{
  expect(planCommunication({status:'sold_pending',outcome:'sold',how:'call',next:{kind:'none'},verified:true,noAnswerStreak:0,today})).toMatchObject({ok:false,error:{code:'OUTCOME_NOT_ALLOWED'}});
  expect(planCommunication({status:'client',outcome:'interested',how:'call',next:{kind:'preset',choice:'tomorrow'},verified:true,noAnswerStreak:0,today})).toMatchObject({ok:false,error:{code:'OUTCOME_NOT_ALLOWED'}});
  expect(planCommunication({status:'client',outcome:'talked',how:'call',next:{kind:'date',date:'2026-11-30'},verified:true,noAnswerStreak:0,today})).toMatchObject({ok:false,error:{code:'PAST_DATE'}});
 });
});

describe('texts',()=>{
 it('formats days as «vie 4/12»',()=>{
  expect(formatTaskDay({day:'2026-12-04'})).toBe('vie 4/12');
  expect(formatTaskDay({day:'2027-01-03'})).toBe('dom 3/1');
 });
 it('builds the live summary',()=>{
  const changed=planCommunication({status:'new',outcome:'talked',how:'call',next:{kind:'preset',choice:'in_1_week'},verified:false,noAnswerStreak:0,today});
  const same=planCommunication({status:'new',outcome:'no_answer',how:'whatsapp',next:{kind:'preset',choice:'tomorrow'},verified:false,noAnswerStreak:0,today});
  const never=planCommunication({status:'interested',outcome:'not_interested',how:'call',next:{kind:'never'},verified:true,noAnswerStreak:0,today});
  expect(changed.ok&&communicationSummary({plan:changed.plan})).toBe('Va a quedar En conversación y te agendamos “Volver a contactar” para el mié 9/12.');
  expect(same.ok&&communicationSummary({plan:same.plan})).toBe('Va a quedar Contactado y te agendamos “Volver a escribir” para el jue 3/12.');
  expect(never.ok&&communicationSummary({plan:never.plan})).toBe('Va a quedar No le interesa.');
 });
 it('explains the Aceptó step',()=>{
  // Smoke 2: the follow-up task is said once, by the summary; the step-3 info does not repeat it.
  expect(soldInfo()).toBe('Falta que empiece en Hospeda. La venta cuenta cuando se suscriba y pague.');
  const sold=planCommunication({status:'interested',outcome:'sold',how:'call',next:{kind:'none'},verified:true,noAnswerStreak:0,today});
  expect(sold.ok&&communicationSummary({plan:sold.plan})).toContain('“Preguntarle cómo le va”');
 });
 it('describes both outcomes of a sale rejection (moved «Volver a contactar» or a new «Retomar» task)',()=>{
  expect(SALE_REJECTED_RETAKE_HINT).toContain('«Volver a contactar» pendiente');
  expect(SALE_REJECTED_RETAKE_HINT).toContain('«Retomar: el admin indicó que no aceptó»');
 });
});

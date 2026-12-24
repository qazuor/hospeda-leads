import {localDay} from './workDates';
import {businessStatusLabels,nextStatusForOutcome,type BusinessStatus,type CommunicationHow,type CommunicationOutcome} from './businessStatus';
import type {CrmTaskKind} from './schema';

/**
 * Spec 111 (D4, D5, §Registrar comunicación): pure rules of the three-step dialog. Step 3 options and defaults per outcome, due dates on
 * the Argentine calendar day (`localDay`), the automatic task, the verified auto-mark and the no-answer streak. The service
 * `registerCommunication` (Phase 2) applies `planCommunication` inside one transaction; the dialog uses the same functions for its live summary.
 */

/** Preset choices of step 3 (`next.kind='preset'`). */
export const nextChoices=['later_today','tomorrow','in_2_days','in_3_days','in_1_week','in_2_weeks','in_3_months','in_6_months'] as const;
/** A step-3 preset. */
export type NextChoice=(typeof nextChoices)[number];
/** Screen label of each preset, plus «Elegir…» (a date) and «Nunca». */
export const nextChoiceLabels:Readonly<Record<NextChoice|'pick'|'never',string>>={
 later_today:'Hoy más tarde',tomorrow:'Mañana',in_2_days:'En 2 días',in_3_days:'En 3 días',in_1_week:'En 1 semana',in_2_weeks:'En 2 semanas',
 in_3_months:'En 3 meses',in_6_months:'En 6 meses',pick:'Elegir…',never:'Nunca',
};

/** Step 3 answer, as the API receives it. */
export type NextStep={kind:'preset';choice:NextChoice}|{kind:'date';date:string}|{kind:'never'}|{kind:'none'};

/** Step 3 of one outcome: the question, the presets in screen order, whether «Elegir…» and «Nunca» are offered, and the default. */
export type NextStepOptions={question:string|null;presets:readonly NextChoice[];pick:boolean;never:boolean;defaultNext:NextStep};

/** Step 3 per «¿Qué pasó?» answer (table of §Registrar comunicación; ★ is `defaultNext`). Aceptó has no options. */
export const nextStepOptions:Readonly<Record<CommunicationOutcome,NextStepOptions>>={
 no_answer:{question:'¿Cuándo volvés a intentar?',presets:['later_today','tomorrow','in_2_days'],pick:true,never:false,defaultNext:{kind:'preset',choice:'tomorrow'}},
 talked:{question:'¿Cuándo lo volvés a contactar?',presets:['in_3_days','in_1_week','in_2_weeks'],pick:true,never:false,defaultNext:{kind:'preset',choice:'in_1_week'}},
 interested:{question:'¿Cuándo lo volvés a contactar?',presets:['tomorrow','in_3_days','in_1_week'],pick:true,never:false,defaultNext:{kind:'preset',choice:'in_3_days'}},
 not_interested:{question:'¿Lo retomamos más adelante?',presets:['in_3_months','in_6_months'],pick:true,never:true,defaultNext:{kind:'never'}},
 sold:{question:null,presets:[],pick:false,never:false,defaultNext:{kind:'none'}},
};

/** Title of the task the seller gets when the admin rejects an acceptance (owner decision N6). */
export const SALE_REJECTED_RETAKE_TITLE='Retomar: el admin indicó que no aceptó';
/** Days after «Aceptó» for the automatic «Preguntarle cómo le va» task. */
export const SOLD_FOLLOWUP_DAYS=7;
/** Result written on the automatic tasks closed by a new communication. */
export const RESOLVED_ON_REGISTER='Resuelta al registrar la comunicación';
/** Error for a step-3 date before today (HTTP 400). */
export const PAST_DATE_MESSAGE='La fecha no puede ser anterior a hoy';

const addDays=(day:string,days:number):string=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
const addMonths=(day:string,months:number):string=>{
 const [y,m,d]=day.split('-').map(Number);
 const first=new Date(Date.UTC(y!,m!-1+months,1,12));
 const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0,12)).getUTCDate();
 first.setUTCDate(Math.min(d!,last));
 return first.toISOString().slice(0,10);
};
const presetOffsets:Readonly<Record<NextChoice,{days?:number;months?:number}>>={
 later_today:{days:0},tomorrow:{days:1},in_2_days:{days:2},in_3_days:{days:3},in_1_week:{days:7},in_2_weeks:{days:14},in_3_months:{months:3},in_6_months:{months:6},
};

/**
 * Due date (YYYY-MM-DD) of a preset counted on the Argentine calendar `today`: calendar days, or months keeping the day of the month and
 * clamping to the last day when it does not exist (31/01 + 3 months → 30/04). «Hoy más tarde» is today, with no time.
 */
export function dueDateForChoice({choice,today}:{choice:NextChoice;today:string}):string {
 const offset=presetOffsets[choice];
 return offset.months?addMonths(today,offset.months):addDays(today,offset.days??0);
}

/** Title of the automatic «No atendió» task by channel. */
const noAnswerTitles:Readonly<Record<CommunicationHow,string>>={call:'Volver a llamar',whatsapp:'Volver a escribir',instagram:'Volver a escribir por Instagram',in_person:'Volver a pasar',other:'Volver a contactar'};

/** Title and kind of the task an outcome creates (before choosing the date). Every outcome creates one unless step 3 says «Nunca». */
export function taskForOutcome({outcome,how}:{outcome:CommunicationOutcome;how:CommunicationHow}):{title:string;kind:Exclude<CrmTaskKind,'manual'|'trial_ended'>} {
 switch(outcome){
  case 'no_answer':return {title:noAnswerTitles[how],kind:'next_contact'};
  case 'talked':return {title:'Volver a contactar',kind:'next_contact'};
  case 'interested':return {title:'Seguir con la propuesta',kind:'next_contact'};
  case 'not_interested':return {title:'Retomar',kind:'retake'};
  case 'sold':return {title:'Preguntarle cómo le va',kind:'sold_followup'};
 }
}

/** Every outcome but «No atendió» proves the business exists: it marks Verificado when it was not. */
export const outcomeVerifies=({outcome}:{outcome:CommunicationOutcome}):boolean=>outcome!=='no_answer';

/** Consecutive «No atendió» count after a communication: +1 on No atendió, 0 on anything else. */
export const nextNoAnswerStreak=({streak,outcome}:{streak:number;outcome:CommunicationOutcome}):number=>outcome==='no_answer'?Math.max(0,streak)+1:0;

/** Validation error of a step-3 answer. `OUTCOME_NOT_ALLOWED` maps to 409, the others to 400. */
export type NextStepError={code:'INVALID_NEXT'|'PAST_DATE'|'OUTCOME_NOT_ALLOWED';message:string};

const isDay=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;

/**
 * Resolves the step-3 answer of an outcome to a due date: presets must be offered for that outcome, «Nunca» only with No le interesa,
 * no answer (`none`) only with Aceptó (whose follow-up is always +7 days), and a picked date cannot be before `today`.
 */
export function resolveNextStep({outcome,next,today}:{outcome:CommunicationOutcome;next:NextStep;today:string}):{ok:true;dueDate:string|null}|{ok:false;error:NextStepError} {
 const options=nextStepOptions[outcome];
 const invalid=(message:string)=>({ok:false as const,error:{code:'INVALID_NEXT' as const,message}});
 if(outcome==='sold')return next.kind==='none'?{ok:true,dueDate:addDays(today,SOLD_FOLLOWUP_DAYS)}:invalid('Aceptó no lleva fecha: la tarea de seguimiento se agenda sola.');
 switch(next.kind){
  case 'preset':return options.presets.includes(next.choice)?{ok:true,dueDate:dueDateForChoice({choice:next.choice,today})}:invalid('Esa opción no corresponde a lo que pasó.');
  case 'date':
   if(!isDay(next.date))return invalid('La fecha no es válida.');
   return next.date<today?{ok:false,error:{code:'PAST_DATE',message:PAST_DATE_MESSAGE}}:{ok:true,dueDate:next.date};
  case 'never':return options.never?{ok:true,dueDate:null}:invalid('«Nunca» solo corresponde a No le interesa.');
  case 'none':return invalid('Elegí cuándo seguís.');
 }
}

/** What saving a communication does, computed before touching the database. */
export type CommunicationPlan={
 previousStatus:BusinessStatus;status:BusinessStatus;statusChanged:boolean;
 verify:boolean;noAnswerStreak:number;
 task:{title:string;kind:Exclude<CrmTaskKind,'manual'|'trial_ended'>;dueDate:string}|null;
 createSale:boolean;
 /** Pending automatic task kinds of the business, assigned to the responsible, that close as done with `RESOLVED_ON_REGISTER`. */
 closeKinds:readonly ('next_contact'|'retake'|'trial_ended')[];
};

/**
 * Pure core of «Registrar comunicación»: status transition, verified auto-mark, streak, the automatic task with its due date and whether a
 * pending sale is created. Fails with the same codes the API returns. `today` is the Argentine calendar day (defaults to `localDay()`).
 */
export function planCommunication({status,outcome,how,next,verified,noAnswerStreak,today=localDay()}:{status:BusinessStatus;outcome:CommunicationOutcome;how:CommunicationHow;next:NextStep;verified:boolean;noAnswerStreak:number;today?:string}):{ok:true;plan:CommunicationPlan}|{ok:false;error:NextStepError} {
 const transition=nextStatusForOutcome({status,outcome});
 if(!transition.ok)return {ok:false,error:{code:'OUTCOME_NOT_ALLOWED',message:'Ese resultado no se puede registrar con el estado actual del negocio.'}};
 const resolved=resolveNextStep({outcome,next,today});
 if(!resolved.ok)return resolved;
 const task=resolved.dueDate?{...taskForOutcome({outcome,how}),dueDate:resolved.dueDate}:null;
 return {ok:true,plan:{
  previousStatus:status,status:transition.status,statusChanged:transition.changed,
  verify:!verified&&outcomeVerifies({outcome}),noAnswerStreak:nextNoAnswerStreak({streak:noAnswerStreak,outcome}),
  // Owner decision N6: «Aceptó» keeps the pending tasks while the sale waits for the admin; confirming it cancels them (`decideSale`).
  task,createSale:outcome==='sold',closeKinds:outcome==='sold'?[]:['next_contact','retake','trial_ended'],
 }};
}

const weekdays=['dom','lun','mar','mié','jue','vie','sáb'] as const;
/** Short Argentine day label of a calendar day (YYYY-MM-DD → «vie 4/12»). */
export function formatTaskDay({day}:{day:string}):string {
 const d=new Date(`${day}T12:00:00Z`);
 return `${weekdays[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth()+1}`;
}

/** Live summary under the dialog: «Va a quedar {estado} y te agendamos “{tarea}” para el {día}.» or «No cambia el estado…». */
export function communicationSummary({plan}:{plan:CommunicationPlan}):string {
 const head=plan.statusChanged?`Va a quedar ${businessStatusLabels[plan.status]}`:'No cambia el estado';
 return plan.task?`${head} y te agendamos “${plan.task.title}” para el ${formatTaskDay({day:plan.task.dueDate})}.`:`${head}.`;
}

/** Info shown in step 3 for Aceptó. The follow-up task is told once, by the live summary below (smoke 2: it was repeated). */
export function soldInfo():string {
 return 'Falta que empiece en Hospeda. La venta cuenta cuando se suscriba y pague.';
}

/** What the admin's sale rejection does with the seller's next step (`decideSale`): an existing «Volver a contactar» moves, else a new task. */
export const SALE_REJECTED_RETAKE_HINT=`Si el vendedor ya tiene una tarea «Volver a contactar» pendiente en este negocio, la pasamos a ese día con tu motivo; si no, le dejamos la tarea «${SALE_REJECTED_RETAKE_TITLE}».`;

/** Step 1 default: the channel the dialog was opened from (WhatsApp chat/button, Llamar); none from the general button. */
export function defaultHow({openedFrom,phoneless=false,instagram=false}:{openedFrom:'whatsapp'|'call'|'general';/** The business has no phone (Instagram or email only): «Otro» starts selected (smoke N16). */phoneless?:boolean;/** It has Instagram: with no phone, Instagram starts selected instead of «Otro» (owner decision N16). */instagram?:boolean}):CommunicationHow|null {
 return openedFrom==='whatsapp'?'whatsapp':openedFrom==='call'?'call':phoneless?(instagram?'instagram':'other'):null;
}

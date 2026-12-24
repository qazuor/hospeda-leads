/**
 * Spec 111 (D3, D5): the business status, its labels and the transition rules. Pure, shared by the client and the server.
 * The status lives only in `crm_accounts.status`; «No contactar» and «Verificado» are independent marks, never statuses.
 */

/** Stored status keys, in the order of the sales path (not_interested last, outside the path). */
export const businessStatuses=['new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested'] as const;
/** A business status as stored in `crm_accounts.status`. */
export type BusinessStatus=(typeof businessStatuses)[number];

/** Screen label of each status (glossary of spec 111; Contactado, En conversación and Aceptó redefined by the owner on 2026-12-24). */
export const businessStatusLabels:Readonly<Record<BusinessStatus,string>>={
 new:'Nuevo',contacted:'Contactado',in_conversation:'En conversación',interested:'Interesado',sold_pending:'Aceptó',trial:'En prueba',client:'Cliente',not_interested:'No le interesa',
};

/** Plural labels used by the «Mis negocios» chips where the spec names them. */
export const businessStatusPluralLabels:Readonly<Partial<Record<BusinessStatus,string>>>={interested:'Interesados',client:'Clientes',not_interested:'No les interesa'};

/** Option label and hint of the manual status menu (tablero 6 A). Cliente is admin-only. */
export const manualStatusMenu:Readonly<Record<BusinessStatus,{label:string;hint:string}>>={
 new:{label:'Nuevo',hint:'todavía no le escribimos'},
 contacted:{label:'Contactado',hint:'le escribimos y no contestó'},
 in_conversation:{label:'En conversación',hint:'contestó o hablamos'},
 interested:{label:'Interesado',hint:'quiere saber más'},
 sold_pending:{label:'Aceptó',hint:'dijo que sí, falta que empiece en Hospeda'},
 trial:{label:'En prueba',hint:'lo cambia Hospeda'},
 client:{label:'Cliente',hint:'se suscribió y pagó'},
 not_interested:{label:'No le interesa',hint:'te preguntamos si retomar'},
};

/** Help text of the manual status menu. */
export const MANUAL_STATUS_HELP='Lo normal es que el estado cambie solo al registrar la comunicación. Este menú es para corregirlo.';
/** Shown to a seller when the status is sold_pending, trial or client. */
export const SELLER_STATUS_LOCKED='Solo un admin puede cambiarlo';

/** Step 2 of «Registrar comunicación» («¿Qué pasó?»). */
export const communicationOutcomes=['no_answer','talked','interested','not_interested','sold'] as const;
/** A «¿Qué pasó?» answer as stored in `crm_activities.outcome`. */
export type CommunicationOutcome=(typeof communicationOutcomes)[number];
/** Screen label of each outcome. */
export const communicationOutcomeLabels:Readonly<Record<CommunicationOutcome,string>>={no_answer:'No atendió',talked:'Hablamos',interested:'Le interesa',not_interested:'No le interesa',sold:'Aceptó'};

/** Step 1 of «Registrar comunicación» («¿Cómo fue?»). */
export const communicationHows=['in_person','call','whatsapp','instagram','other'] as const;
/** A «¿Cómo fue?» answer as stored in `crm_activities.how`. */
export type CommunicationHow=(typeof communicationHows)[number];
/** Screen label of each channel. */
export const communicationHowLabels:Readonly<Record<CommunicationHow,string>>={in_person:'En persona',call:'Llamada',whatsapp:'WhatsApp',instagram:'Instagram',other:'Otro'};

/** Narrows an unknown value to a stored business status. */
export const isBusinessStatus=(value:unknown):value is BusinessStatus=>typeof value==='string'&&(businessStatuses as readonly string[]).includes(value);

/** sold_pending, trial (spec 113) and client: a seller cannot change them by hand, and only «No atendió» / «Hablamos» can be registered. */
export const isSellerLockedStatus=({status}:{status:BusinessStatus}):boolean=>status==='sold_pending'||status==='trial'||status==='client';

/** The «¿Qué pasó?» options offered for a business in `status` (sold_pending/trial/client only offer No atendió and Hablamos). */
export function allowedOutcomes({status}:{status:BusinessStatus}):readonly CommunicationOutcome[] {
 return isSellerLockedStatus({status})?['no_answer','talked']:communicationOutcomes;
}

/** Result of applying an outcome to a status. `OUTCOME_NOT_ALLOWED` maps to HTTP 409. */
export type OutcomeTransition={ok:true;status:BusinessStatus;changed:boolean}|{ok:false;code:'OUTCOME_NOT_ALLOWED'};

/**
 * Transition table of a registered communication (spec 111, owner decision 2026-12-24). No atendió moves only Nuevo → Contactado; Hablamos
 * moves Nuevo and Contactado → En conversación; Le interesa → Interesado; No le interesa → No le interesa; Aceptó → Aceptó. Automatic
 * transitions never move back along Nuevo → Contactado → En conversación → Interesado; leaving to No le interesa is explicit. Outcomes not offered for the status are rejected.
 */
export function nextStatusForOutcome({status,outcome}:{status:BusinessStatus;outcome:CommunicationOutcome}):OutcomeTransition {
 if(!allowedOutcomes({status}).includes(outcome))return {ok:false,code:'OUTCOME_NOT_ALLOWED'};
 const next:BusinessStatus=outcome==='talked'?(status==='new'||status==='contacted'?'in_conversation':status)
  :outcome==='no_answer'?(status==='new'?'contacted':status)
  :outcome==='interested'?'interested'
  :outcome==='not_interested'?'not_interested'
  :outcome==='sold'?'sold_pending'
  :status;
 return {ok:true,status:next,changed:next!==status};
}

/** Manual change by a seller (tablero 6 A): any other status except Cliente and En prueba, and never out of sold_pending, trial or client. */
export function canSellerSetStatus({from,to}:{from:BusinessStatus;to:BusinessStatus}):boolean {
 return from!==to&&to!=='client'&&to!=='trial'&&!isSellerLockedStatus({status:from});
}

/**
 * Manual change by role: an admin may make any transition, including to Cliente and into or out of En prueba (spec 113 §Estado del
 * negocio: only an admin sets or removes it by hand), except En prueba → Aceptó (a sale cannot start from En prueba) and Aceptó → En
 * prueba (the pending sale is resolved by linking the Hospeda client, not by hand); a seller follows `canSellerSetStatus`.
 */
export function canSetStatusManually({role,from,to}:{role:'admin'|'user';from:BusinessStatus;to:BusinessStatus}):boolean {
 return role==='admin'?from!==to&&!(from==='trial'&&to==='sold_pending')&&!(from==='sold_pending'&&to==='trial'):canSellerSetStatus({from,to});
}

/** Statuses offered by the manual menu for this role and current status (empty for a seller on sold_pending/client). */
export function manualStatusOptions({role,from}:{role:'admin'|'user';from:BusinessStatus}):BusinessStatus[] {
 return businessStatuses.filter(to=>canSetStatusManually({role,from,to}));
}

/** Statuses a sale can return to on rejection (`crm_account_sales.previous_status`). */
export const salePreviousStatuses=['new','contacted','in_conversation','interested','not_interested'] as const;
/** The status a business had before a sale was marked. */
export type SalePreviousStatus=(typeof salePreviousStatuses)[number];
/** Narrows the status before a sale; sold_pending, trial and client cannot start a new sale. */
export const isSalePreviousStatus=(status:BusinessStatus):status is SalePreviousStatus=>(salePreviousStatuses as readonly string[]).includes(status);

/**
 * Whether the status a form was opened with still holds. A confirmed send moves Nuevo → Contactado by itself (maybe while the form is
 * open), and both allow the same answers with the same result, so that change is not a conflict.
 */
export const isExpectedStatus=({expected,current}:{expected:BusinessStatus;current:BusinessStatus}):boolean=>expected===current||(expected==='new'&&current==='contacted');

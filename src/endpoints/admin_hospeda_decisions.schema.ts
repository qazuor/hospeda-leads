import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';

/** What the admin decides in «Para decidir» (spec 113 R5, P9, D2, P4, P13). */
export const hospedaDecisionKinds=['refund','complement','upgrade','return'] as const;
/** A decision kind. */
export type HospedaDecisionKind=(typeof hospedaDecisionKinds)[number];

const eventId=z.string().uuid('Identificador inválido.');
/**
 * POST /_api/admin/hospeda/decisions/:id (`:id` = the Hospeda event of the refund, complement, upgrade or return). `decision`: for a refund,
 * true = discount it from the seller; for a complement, upgrade or return, true = the seller caused it. A decision can be changed later.
 */
export const decisionSchema=z.object({decision:z.boolean(),note:z.string().trim().max(1000).optional()}).strict();
/** Body of a decision. */
export type DecisionInput=z.input<typeof decisionSchema>;

/** One item of «Para decidir». Amounts charged to the client appear here only because the screen is admin-only (D6). */
export type HospedaDecisionItem={
 id:string;kind:HospedaDecisionKind;occurredAt:Date;vertical:string;linkId:string;
 account:{id:string;code:string;name:string}|null;seller:{email:string;name:string}|null;
 /** «Devolución parcial de $ 6.000 del pago 1», «Complemento Destacado», «Suba de Básico a Profesional». */detail:string;
 /** «¿Descontar al vendedor?», «¿Lo provocó el vendedor?» or «¿La vuelta la provocó el vendedor?». */question:string;
 decision:boolean|null;decidedAt:Date|null;decidedByName:string|null;note:string|null;
 /** Why the case is closed and can no longer be decided (P15: «Contracargo revertido a favor de Hospeda»), or null. */closedReason:string|null;
};
/** GET /_api/admin/hospeda/decisions: waiting items first, then the decided ones (newest first). */
export type DecisionsOutput={pending:HospedaDecisionItem[];decided:HospedaDecisionItem[]};
/** Decision response: the item as it stands now and how many ledger rows the recalculation added. */
export type DecideDecisionOutput={item:HospedaDecisionItem;inserted:number};
/** Query key of «Para decidir». */
export const HOSPEDA_DECISIONS_QUERY_KEY=['hospeda-decisions'] as const;

/** Loads «Para decidir». */
export const getHospedaDecisions=(init:RequestInit={}):Promise<DecisionsOutput>=>apiJson<DecisionsOutput>('/_api/admin/hospeda/decisions',init,{fallback:'No se pudieron cargar las decisiones pendientes.'});
/** Saves one decision (it recalculates the seller's earnings). */
export const decideHospedaDecision=(id:string,body:DecisionInput):Promise<DecideDecisionOutput>=>
 postJson<DecideDecisionOutput>(`/_api/admin/hospeda/decisions/${encodeURIComponent(eventId.parse(id))}`,decisionSchema.parse(body),{fallback:'No se pudo guardar la decisión.'});

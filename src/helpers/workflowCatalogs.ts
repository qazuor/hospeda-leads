import type {CrmNoticeKind} from './schema';

/**
 * Spec 111 catalogs shared by server helpers and client endpoint schemas. Kept free of runtime imports: the `*.schema.ts` files ship to
 * the browser, and importing these lists from the server helpers (kysely, session) pulled server code into the bundle.
 */

/** Chips of «Mis negocios» (URL `chip=`). */
export const myBusinessChips=['all','replied','today','never','contacted','in_conversation','interested','retake','clients','not_interested','unverified'] as const;
/** «Ordenar por» options of «Mis negocios». */
export const myBusinessSorts=['urgent','last_contact_asc','last_contact_desc','next_task','name','recent'] as const;
/** Rubros of the basic mode (`crm_account_classifications.tipo`). */
export const myBusinessRubros=['Alojamiento','Gastronomía','Experiencias'] as const;
/** «Posponer» reasons (chips of the dialog). */
export const postponeReasons=['no_answer','asked_other_day','not_reached','other'] as const;
/** Screen label of each «Posponer» reason. */
export const postponeReasonLabels:Readonly<Record<(typeof postponeReasons)[number],string>>={no_answer:'No atendió',asked_other_day:'Me pidió otro día',not_reached:'No llegué',other:'Otro'};
/** Notice kinds, in the order of the Configuración screen. */
export const noticeKinds=['business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned','referral_changed','hospeda_link_decided','payout_recorded'] as const satisfies readonly CrmNoticeKind[];
/** Text of each event in Configuración → Avisos (client-safe copy; `notices.ts` re-exports it). */
export const noticeKindLabels:Readonly<Record<(typeof noticeKinds)[number],string>>={
 business_replied:'Un negocio te responde',task_assigned:'El admin te asigna una tarea',tasks_today:'Tenés tareas para hoy',task_overdue:'Una tarea se venció',
 sale_decided:'El admin confirma una venta',request_decided:'Te aprueban o rechazan un pedido de negocio',business_assigned:'Te asignan un negocio nuevo',referral_changed:'El admin cierra tu ayuda, te devuelve un negocio o cambia cómo lo derivaste',
 hospeda_link_decided:'El admin te atribuye una venta que llegó desde Hospeda',payout_recorded:'El admin anota un pago de tus ganancias',
};

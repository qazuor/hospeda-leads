import type {CrmNoticeKind} from './schema';

/**
 * Spec 111 catalogs shared by server helpers and client endpoint schemas. Kept free of runtime imports: the `*.schema.ts` files ship to
 * the browser, and importing these lists from the server helpers (kysely, session) pulled server code into the bundle.
 */

/** Chips of «Mis negocios» (URL `chip=`). */
export const myBusinessChips=['all','replied','today','never','contacted','interested','retake','clients','not_interested','unverified'] as const;
/** «Ordenar por» options of «Mis negocios». */
export const myBusinessSorts=['urgent','last_contact_asc','last_contact_desc','next_task','name','recent'] as const;
/** Rubros of the basic mode (`crm_account_classifications.tipo`). */
export const myBusinessRubros=['Alojamiento','Gastronomía','Experiencias'] as const;
/** «Posponer» reasons (chips of the dialog). */
export const postponeReasons=['no_answer','asked_other_day','not_reached','other'] as const;
/** Screen label of each «Posponer» reason. */
export const postponeReasonLabels:Readonly<Record<(typeof postponeReasons)[number],string>>={no_answer:'No atendió',asked_other_day:'Me pidió otro día',not_reached:'No llegué',other:'Otro'};
/** Notice kinds, in the order of the Configuración screen. */
export const noticeKinds=['business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned'] as const satisfies readonly CrmNoticeKind[];

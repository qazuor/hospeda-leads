import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';

const eventId=z.string().uuid('Evento inválido.');

/** POST /_api/admin/hospeda/events/reprocess (spec 113): retry a pending or failed event now, from attempt zero. */
export const reprocessSchema=z.object({eventId}).strict();
/** POST /_api/admin/hospeda/events/skip: mark a pending or failed event as processed without effect; who and why are recorded. */
export const skipSchema=z.object({eventId,reason:z.string().trim().min(3,'Contá por qué lo salteás.').max(500)}).strict();
/** Reprocess input. */
export type ReprocessInput=z.infer<typeof reprocessSchema>;
/** Skip input. */
export type SkipInput=z.infer<typeof skipSchema>;

/** A failing event in diagnostics: type, subject, error and attempts; never its data. */
export type HospedaFailedEvent={eventId:string;seq:string;type:string;occurredAt:Date;subjectUserId:string|null;subjectVertical:string|null;error:string;attempts:number;nextAttemptAt:Date|null;givenUp:boolean};
/** GET /_api/admin/hospeda/sync: configuration flags (never values), pull state and event counts. */
export type SyncOutput={
 config:{enabled:boolean;pushConfigured:boolean;pullConfigured:boolean};
 state:{lastSeq:string;lastPullAt:Date|null;lastSuccessAt:Date|null;lastError:string|null};
 counts:{pending:number;failing:number;givenUp:number;processed:number;skipped:number};
 failed:HospedaFailedEvent[];
 /** Latest processed events with a phase 1b note (what the linking hook skipped and why), newest first. */
 notes:{eventId:string;seq:string;type:string;occurredAt:Date;subjectUserId:string|null;subjectVertical:string|null;note:string}[];
};
/** Result of reprocess / skip. */
export type EventActionOutput={eventId:string};

/** Loads the integration diagnostics (admin). */
export const fetchHospedaSync=():Promise<SyncOutput>=>apiJson<SyncOutput>('/_api/admin/hospeda/sync',{},{fallback:'No se pudo leer el estado de la integración con Hospeda.'});
/** Retries an event now (admin). */
export const reprocessHospedaEvent=(body:ReprocessInput):Promise<EventActionOutput>=>postJson<EventActionOutput>('/_api/admin/hospeda/events/reprocess',reprocessSchema.parse(body),{fallback:'No se pudo reprocesar el evento.'});
/** Skips an event (admin). */
export const skipHospedaEvent=(body:SkipInput):Promise<EventActionOutput>=>postJson<EventActionOutput>('/_api/admin/hospeda/events/skip',skipSchema.parse(body),{fallback:'No se pudo saltear el evento.'});

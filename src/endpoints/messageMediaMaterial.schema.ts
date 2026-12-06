import type {MatchSource,MediaKind} from '../helpers/messageMediaMatch';

/**
 * Spec 114 §7.6: the media a WhatsApp message carried, as the history reads it (business timeline and Bandeja). `material` is the sales material
 * it was associated with; `versionId` is its current version (what «Abrir» opens) and `archived` tells it was archived or deleted afterwards.
 * `revision` is the row's `updated_at`, the concurrency token of the «Cambiar material» action.
 */
export type MessageMediaView={id:string;kind:MediaKind;fileName:string|null;durationSeconds:number|null;transcribed:boolean;material:{id:string;title:string;kind:'deliverable'|'internal'|'social';archived:boolean;versionId:string|null}|null;hasCopy:boolean;matchSource:MatchSource|null;revision:string};

import {z} from 'zod';
import {postJson} from '../helpers/apiClient';
/** POST /_api/message_media/material (spec 114 §7.5): `materialId: null` removes the association. `revision` is the `MessageMediaView.revision` the screen read. */
export const messageMediaMaterialInput=z.object({mediaId:z.string().uuid(),materialId:z.string().uuid().nullable(),revision:z.string().min(1).max(64)}).strict();
export type MessageMediaMaterialInput=z.infer<typeof messageMediaMaterialInput>;
/** The row after the change: its new `revision` and the material it now points to (null when removed). */
export type MessageMediaMaterialResult={revision:string;material:{id:string;title:string}|null};
/** «Cambiar material» / «Elegir material» / «Quitar»: a manual association (409 when the row changed since it was read). */
export async function postMessageMediaMaterial(input:MessageMediaMaterialInput):Promise<MessageMediaMaterialResult>{return postJson('/_api/message_media/material',messageMediaMaterialInput.parse(input));}

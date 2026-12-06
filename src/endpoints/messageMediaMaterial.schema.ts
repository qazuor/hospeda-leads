import type {MatchSource,MediaKind} from '../helpers/messageMediaMatch';

/**
 * Spec 114 §7.6: the media a WhatsApp message carried, as the history reads it (business timeline and Bandeja). `material` is the sales material
 * it was associated with; `versionId` is its current version (what «Abrir» opens) and `archived` tells it was archived or deleted afterwards.
 * `revision` is the row's `updated_at`, the concurrency token of the «Cambiar material» action.
 */
export type MessageMediaView={id:string;kind:MediaKind;fileName:string|null;durationSeconds:number|null;transcribed:boolean;material:{id:string;title:string;kind:'deliverable'|'internal'|'social';archived:boolean;versionId:string|null}|null;hasCopy:boolean;matchSource:MatchSource|null;revision:string};

// Spec 114 §6.2: picks the sales material a captured WhatsApp media message carries. Pure: callers load the candidates.
import {DHASH_PATTERN,hammingDistance} from './dhash';
import {normalizeSearchText} from './searchText';

export type MediaKind='image'|'document'|'video'|'audio';
export type MatchSource='share'|'file_name'|'dhash'|'manual';

/** An image matches a material version when their dHashes differ in at most this many bits. Tuned with real images in phase 2. */
export const DHASH_MAX_DISTANCE=10;
/** The closest image wins only when the second closest is at least this many bits further away. */
export const DHASH_MIN_MARGIN=4;

/** A send of material recorded for the same message (crm_sales_material_shares.message_id). */
export type MediaShare={readonly materialId:string;readonly attach:boolean;readonly attachedVersion:number|null;readonly sentVersion:number|null};
/**
 * The current version of a sales material. The eligibility filter (active, not deleted, not internal) applies to the manual, file-name and
 * dHash rules only: a material really sent with the message (share rule) counts even if it was archived or revoked later.
 */
export type MediaCandidate={
 readonly materialId:string;readonly version:number;readonly fileName:string|null;readonly title:string;readonly dhash:string|null;
 readonly kind:string;readonly status:string;readonly deleted:boolean;
};
export type MediaMatch={readonly materialId:string;readonly version:number|null;readonly source:MatchSource};

/** Whether a material may be associated to a message: active (not archived), not deleted and not internal. */
export const eligibleCandidate=(c:MediaCandidate):boolean=>c.status==='active'&&!c.deleted&&c.kind!=='internal';

/** Name comparison of the search (case and accents ignored, ñ distinct from n) with repeated whitespace collapsed. */
export const normalizeMediaName=(value:string):string=>normalizeSearchText(value).replace(/\s+/gu,' ');
/** Strips only a real extension: a final dot and 2–5 characters with at least one letter ("Plan 2.5" keeps ".5"). */
export const fileStem=(fileName:string):string=>fileName.replace(/\.(?=[^.\s]{2,5}$)[^.\s]*\p{L}[^.\s]*$/u,'');
const only=<T extends {materialId:string}>(rows:readonly T[]):T|null=>new Set(rows.map(r=>r.materialId)).size===1?rows[0]!:null;

function byShare(shares:readonly MediaShare[],candidates:readonly MediaCandidate[]):MediaMatch|null{
 const attached=shares.filter(s=>s.attach),pool=attached.length?attached:shares.filter(s=>s.sentVersion!==null);
 const one=only(pool);if(!one)return null;
 const versions=pool.map(s=>s.attach?s.attachedVersion??s.sentVersion:s.sentVersion).filter((v):v is number=>v!==null);
 const version=versions.length?Math.max(...versions):candidates.find(c=>c.materialId===one.materialId)?.version??null;
 return {materialId:one.materialId,version,source:'share'};
}

function byFileName(fileName:string,candidates:readonly MediaCandidate[]):MediaMatch|null{
 const name=normalizeMediaName(fileName);if(!name)return null;
 const exact=candidates.filter(c=>c.fileName!==null&&normalizeMediaName(c.fileName)===name);
 if(exact.length){const one=only(exact);return one?{materialId:one.materialId,version:one.version,source:'file_name'}:null;}
 const title=normalizeMediaName(fileStem(fileName.trim()));if(!title)return null;
 const one=only(candidates.filter(c=>normalizeMediaName(c.title)===title));
 return one?{materialId:one.materialId,version:one.version,source:'file_name'}:null;
}

function byDhash(dhash:string,candidates:readonly MediaCandidate[]):MediaMatch|null{
 if(!DHASH_PATTERN.test(dhash))return null;
 const ranked=candidates.filter(c=>c.dhash!==null&&DHASH_PATTERN.test(c.dhash)).map(c=>({c,distance:hammingDistance({a:dhash,b:c.dhash!})})).sort((x,y)=>x.distance-y.distance);
 const best=ranked[0];if(!best||best.distance>DHASH_MAX_DISTANCE)return null;
 const second=ranked.find(r=>r.c.materialId!==best.c.materialId);
 if(second&&second.distance-best.distance<DHASH_MIN_MARGIN)return null;
 return {materialId:best.c.materialId,version:best.c.version,source:'dhash'};
}

/**
 * Picks the sales material for a captured media message. Rules in order; the first that yields exactly one material wins:
 * a valid manual choice; the material sends of the same message (attached ones first, else those with a sent version);
 * for documents the file name (exact against the current version's file name, else the name without extension against the title);
 * for images the closest dHash within DHASH_MAX_DISTANCE and at least DHASH_MIN_MARGIN bits ahead of the next material.
 * Ties never guess: they leave the message without material.
 */
export function pickMaterial(input:{
 readonly kind:MediaKind;
 readonly shares:readonly MediaShare[];
 readonly fileName:string|null;
 readonly dhash:string|null;
 readonly candidates:readonly MediaCandidate[];
 readonly manualMaterialId?:string|null;
}):{readonly match:MediaMatch|null}{
 const candidates=input.candidates.filter(eligibleCandidate);
 if(input.manualMaterialId){const chosen=candidates.find(c=>c.materialId===input.manualMaterialId);if(chosen)return {match:{materialId:chosen.materialId,version:chosen.version,source:'manual'}};}
 const share=byShare(input.shares,input.candidates);if(share)return {match:share};
 if(input.kind==='document'&&input.fileName){const m=byFileName(input.fileName,candidates);if(m)return {match:m};}
 if(input.kind==='image'&&input.dhash){const m=byDhash(input.dhash,candidates);if(m)return {match:m};}
 return {match:null};
}

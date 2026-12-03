/**
 * Default «Conservar» choice per field of the merge dialog (spec 111 smoke N10): the destination's value, unless it is empty and the source
 * has one, so a merge never drops real data by default. The admin can still change every choice.
 */
export function defaultMergeSelections({fields,source,destination}:{fields:readonly string[];source:Readonly<Record<string,unknown>>;destination:Readonly<Record<string,unknown>>}):Record<string,'source'|'destination'>{
 const empty=(value:unknown)=>value==null||String(value).trim()==='';
 return Object.fromEntries(fields.map(field=>[field,empty(destination[field])&&!empty(source[field])?'source':'destination']));
}

/** Merge fields added after clients were built (B-6): a stale client that does not send them keeps the target's value. */
export const MERGE_FIELDS_ADDED_LATER=['perfilMercadoLibre'] as const;
/** Merge selections with «keep target» for the fields an older client does not know yet. */
export function mergeSelectionsWithDefaults<T extends Partial<Record<string,'source'|'destination'>>>({selections}:{selections:T}):T {
 return {...Object.fromEntries(MERGE_FIELDS_ADDED_LATER.map(field=>[field,'destination'])),...selections} as T;
}


/** Summary of the fields that differ in the merge dialog, singular for exactly one (smoke 2: «1 campos»). */
export function mergeDifferenceText({count}:{count:number}):string {
 if(!count)return 'Los campos tienen los mismos valores en ambos negocios.';
 return count===1?'1 campo tiene un valor distinto; los demás se conservan sin cambios.':`${count} campos tienen valores distintos; los demás se conservan sin cambios.`;
}

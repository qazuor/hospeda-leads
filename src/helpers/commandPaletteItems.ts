import type {SearchBusiness} from '../endpoints/search.schema';

/** One business row of Ctrl+K (spec 111 §Ctrl+K): name and code, «ciudad · rubro» and the task summary. */
export type BusinessCommandItem={id:string;label:string;code:string;place:string;taskSummary:string;url:string;status:SearchBusiness['status'];doNotContact:boolean;archived:boolean};

/** Maps a search result to the row Ctrl+K shows. The id is prefixed so it never collides with a section url. */
export function businessCommandItem({business}:{business:SearchBusiness}):BusinessCommandItem {
 return {id:`business:${business.id}`,label:business.name,code:business.code,place:[business.city,business.rubro].filter(Boolean).join(' · '),
  taskSummary:business.taskSummary,url:business.url,status:business.status,doNotContact:business.doNotContact,archived:business.archived};
}

/** Group title of the businesses: a seller only finds her own. */
export const businessGroupLabel=({admin}:{admin:boolean}):string=>admin?'Negocios':'Tus negocios';

/** Order of the groups: businesses first, then sections and actions, then help. Empty groups are dropped. */
export function orderCommandGroups<T extends {actions:readonly unknown[]}>({businesses,sections,help}:{businesses:T|null;sections:T;help:T|null}):T[] {
 return [businesses,sections,help].filter((group):group is T=>!!group&&group.actions.length>0);
}

import type {Kysely,Transaction} from 'kysely';
import type {DB} from './schema';
import type {User} from './User';
import {CrmForbidden} from './crmPermissions';
import {canonicalVertical} from './verticalColors';
type Executor=Kysely<DB>|Transaction<DB>;

/**
 * Whether a message model or sales material may be offered to a seller. No seller verticals means no limit, and an item without verticals is
 * general: every seller gets it. Same singular/plural aliases as message models ({@link canonicalVertical}).
 */
export function sellerVerticalAllows({sellerVerticals,itemVerticals}:{sellerVerticals:readonly string[];itemVerticals:readonly (string|null|undefined)[]}):boolean{
 const items=itemVerticals.filter((v):v is string=>!!v?.trim()).map(v=>canonicalVertical(v.trim()));
 if(!sellerVerticals.length||!items.length)return true;
 const own=new Set(sellerVerticals.map(v=>canonicalVertical(v.trim())));
 return items.some(v=>own.has(v));
}
/** The verticals that limit `user`, read now so an admin change applies at once. Empty = no limit (admins always, and sellers without verticals). */
export async function loadSellerVerticals(e:Executor,user:Pick<User,'id'|'role'>):Promise<readonly string[]>{
 if(user.role==='admin')return [];
 return (await e.selectFrom('users').select('salesVerticals').where('id','=',user.id).executeTakeFirst())?.salesVerticals??[];
}
/** A material of a vertical the seller does not sell. */
export class MaterialVerticalForbidden extends CrmForbidden{}
/** Refuses (403) using a message model of a vertical the seller does not sell. */
export async function assertSellerTemplate(e:Executor,{template,user}:{template:{vertical:string|null};user:Pick<User,'id'|'role'>}):Promise<void>{
 if(!sellerVerticalAllows({sellerVerticals:await loadSellerVerticals(e,user),itemVerticals:[template.vertical]}))throw new CrmForbidden(`El modelo es de ${template.vertical!.trim()}, una vertical que no tenés asignada.`);
}
/** The names to store: trimmed, without duplicates, all in the catalog; an inactive one only if the user already had it. */
export async function validateSellerVerticals(e:Executor,{verticals,current}:{verticals:readonly string[];current:readonly string[]}):Promise<{verticals:string[];error:string|null}>{
 const names=[...new Set(verticals.map(v=>v.trim()).filter(Boolean))];
 if(!names.length)return {verticals:[],error:null};
 const found=await e.selectFrom('crmVerticals').select(['name','active']).where('name','in',names).execute();
 if(names.some(n=>!found.some(v=>v.name===n)))return {verticals:[],error:'Alguna vertical no existe en el catálogo. Actualizá la página.'};
 if(found.some(v=>!v.active&&!current.includes(v.name)))return {verticals:[],error:'Alguna vertical está desactivada. Elegí otra.'};
 return {verticals:names,error:null};
}

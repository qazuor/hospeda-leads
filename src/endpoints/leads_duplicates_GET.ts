import superjson from 'superjson';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {duplicateAccountPairs} from '../helpers/dataNormalization';
import {loadNotDuplicatePairs,notDuplicatePairKey} from '../helpers/businessNotDuplicates';
import type {DuplicateGroup} from './leads_duplicates_GET.schema';
import {errorResponse} from '../helpers/errorResponse';
export async function handle(request:Request){try{
 const {user}=await getServerUserSession(request);
 // Names, cities, phones and emails of every business: admin only, like «No son duplicados».
 if(user.role!=='admin')return new Response(superjson.stringify({error:'Solo un administrador puede revisar duplicados.'}),{status:403});
 const accounts=await db.selectFrom('crmAccounts').selectAll().where('mergedIntoId','is',null).where('deletedAt','is',null).orderBy('id').execute();
 const groups:DuplicateGroup[]=[];
 // Owner decision 2026-12-02: pairs an admin reviewed as «No son duplicados» (078) stop showing.
 const reviewed=await loadNotDuplicatePairs(db);
 for(const {a,b,match:m} of duplicateAccountPairs(accounts)){
  if(reviewed.has(notDuplicatePairKey(a.id,b.id)))continue;
  groups.push({reason:(m.kind==='duplicate_candidate'?'Posible duplicado: ':'Persona compartida / negocio relacionado: ')+m.reasons.join('; '),key:String(a.id)+'-'+b.id,leads:[a,b].map(x=>({id:String(x.id),accountId:String(x.id),nombre:x.nombre,ciudad:x.ciudad,telefono:x.telefono,email:x.email}))});
 }
 return new Response(superjson.stringify({groups}));
}catch(e){return errorResponse(e);}}

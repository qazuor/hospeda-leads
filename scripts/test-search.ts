import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';
import {normalizeSearchText} from '../src/helpers/searchText';
import {normalizeSearchSql,searchSql} from '../src/helpers/searchSql';
import {handle as leads} from '../src/endpoints/leads_GET';
import {get as search} from '../src/endpoints/search';
import type {SearchResponse} from '../src/endpoints/search.schema';
import type {OutputType as LeadsOutput} from '../src/endpoints/leads_GET.schema';
import {localDay} from '../src/helpers/workDates';

/**
 * Spec 111 T-212: accent-insensitive search (ñ ≠ n) without managements. The business list (`/_api/leads`, projection over crm_accounts)
 * and Ctrl+K (`/_api/search`: businesses only, with code, status and pending task summary) search businesses, people and
 * `crm_account_notes`; a seller only finds her own businesses. The trigram indexes match the exact normalizeSearchSql expression.
 */

// Letters only: the digits of a UUID would read as phone or code fragments.
const marker='busq'+randomUUID().replace(/[^a-f]/g,'').slice(0,10);
const palette=async(user:TestUser,q:string,status=200)=>expectStatus(await call<SearchResponse&ApiError>(search,{user,query:{q}}),status,'search '+q);
const paletteIds=async(user:TestUser,q:string)=>(await palette(user,q)).businesses.map(b=>b.id);
const list=async(user:TestUser,query:Record<string,string>)=>expectStatus(await call<LeadsOutput&ApiError>(leads,{user,query:{entity:'business',...query}}),200,'leads '+JSON.stringify(query));

try{
 // SQL and the client agree for composed/decomposed Latin text.
 const latin=Array.from({length:0x250-0x21},(_,i)=>String.fromCodePoint(i+0x21)).join('');
 for(const text of [latin,latin.normalize('NFD'),'ÁÉÍÓÚÜ Ñ caña cana',"O'Hara %_\\"]){
  const row=await db.selectNoFrom(normalizeSearchSql(sql<string>`${text}`).as('value')).executeTakeFirstOrThrow();
  assert.equal(row.value,normalizeSearchText(text));
 }
 const admin=await makeUser({role:'admin',tag:'search-admin'}),seller=await makeUser({role:'user',tag:'search-seller'}),other=await makeUser({role:'user',tag:'search-other'});
 const colon=await Promise.all(Array.from({length:12},(_,i)=>makeAccount({nombre:`${marker} Colón ${String(i).padStart(2,'0')}`,ciudad:i<11?'Concepción del Uruguay':'Paraná',assignedUserEmail:seller.email})));
 const enye=await makeAccount({nombre:`${marker} caña`,assignedUserEmail:seller.email}),plain=await makeAccount({nombre:`${marker} cana`,assignedUserEmail:seller.email});
 const phone=await makeAccount({nombre:`${marker} fono`,telefono:'+54 9 3447 15-123456',assignedUserEmail:seller.email,ciudad:'Rosario'});
 await db.updateTable('crmAccounts').set({perfilInstagram:`https://instagram.com/${marker}_ig`}).where('id','=',phone).execute();
 const person=await makeAccount({nombre:`${marker} persona`,assignedUserEmail:seller.email});
 await db.insertInto('crmContacts').values({accountId:person,name:`${marker} José Muñoz`,phone:'0299 15 444-7788'}).execute();
 const noted=await makeAccount({nombre:`${marker} anotado`,assignedUserEmail:seller.email});
 await db.insertInto('crmAccountNotes').values({accountId:noted,authorEmail:seller.email,body:`${marker} reunión pingüino`}).execute();
 await db.insertInto('crmAccountNotes').values({accountId:noted,authorEmail:seller.email,body:`${marker} únicamente borrada`,deletedAt:new Date()}).execute();
 const colleague=await makeAccount({nombre:`${marker} ajeno Colón`,assignedUserEmail:other.email});
 const archivedOwn=await makeAccount({nombre:`${marker} archivado propio`,assignedUserEmail:seller.email,archived:true});
 const archivedOther=await makeAccount({nombre:`${marker} archivado ajeno`,assignedUserEmail:other.email,archived:true});
 const trashed=await makeAccount({nombre:`${marker} papelera`,assignedUserEmail:seller.email});await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',trashed).execute();

 // Business list: free search accent-insensitive, paginated, ANDed with exact catalog filters; the seller scope is forced on the server.
 for(const q of [`${marker} colon`,`${marker} COLÓN`,`${marker} Colón`]){
  const first=await list(seller,{q,pageSize:'10',sortBy:'nombre',sortDir:'asc'}),second=await list(seller,{q,pageSize:'10',page:'2',sortBy:'nombre',sortDir:'asc'});
  assert.equal(first.total,13,q);assert.equal(first.rows.length,10);assert.equal(second.rows.length,3);
  // Owner decision 2026-12-19: a seller also lists a colleague's live business, read only.
  const seen=[...first.rows,...second.rows];
  assert.deepEqual(seen.map(r=>String(r.id)).sort(),[...colon,colleague].sort(),'Seller sees her businesses and a colleague\'s live one');
  assert.equal(seen.find(r=>String(r.id)===colleague)?.canModify,false,'A colleague\'s business is read only');
  assert.equal((await list(seller,{q,ciudad:'Concepción del Uruguay'})).total,11,'Exact city remains an AND filter');
  assert.equal((await list(seller,{q,ciudad:'Concepcion del Uruguay'})).total,0,'Catalog values remain exact');
 }
 assert.equal((await list(admin,{q:`${marker} colon`,pageSize:'100'})).total,13,'Admins search every business');
 for(const [q,expected] of [['cana',plain],['caña',enye],['caña',enye]] as const)assert.deepEqual((await list(seller,{q:`${marker} ${q}`})).rows.map(r=>String(r.id)),[expected],`ñ ≠ n in the list (${q})`);
 assert.deepEqual((await list(seller,{q:`${marker} jose muñoz`})).rows.map(r=>String(r.id)),[person],'People are searched');
 assert.deepEqual((await list(seller,{q:`${marker} reunion pinguino`})).rows.map(r=>String(r.id)),[noted],'Business notes are searched');
 assert.equal((await list(seller,{q:`${marker} unicamente borrada`})).total,0,'Deleted notes are not searched');
 assert.deepEqual((await list(seller,{q:'3447 15123456'})).rows.map(r=>String(r.id)),[phone],'Phones in any format');
 assert.deepEqual((await list(seller,{q:'2994447788'})).rows.map(r=>String(r.id)),[person],'Person phones');

 // Ctrl+K: businesses only, own for sellers, with code, status and task summary.
 const hit=(await palette(seller,`${marker} colon 00`)).businesses;
 assert.deepEqual(hit.map(b=>b.id),[colon[0]]);
 assert.deepEqual([hit[0]!.code,hit[0]!.status,hit[0]!.city,hit[0]!.taskSummary,hit[0]!.url],['H'+colon[0],'new','Concepción del Uruguay','Sin tareas','/accounts/'+colon[0]]);
 assert.equal((await palette(seller,`${marker} colon`)).businesses.length,8,'At most 8 businesses');
 assert((await paletteIds(seller,`${marker} ajeno colon`)).includes(colleague),'A seller finds a colleague\'s live business (read only)');
 assert((await paletteIds(admin,`${marker} ajeno colon`)).includes(colleague),'Admins find every business');
 for(const [q,expected] of [['cana',plain],['caña',enye]] as const)assert.deepEqual(await paletteIds(seller,`${marker} ${q}`),[expected],`Ctrl+K ñ ≠ n (${q})`);
 assert.deepEqual(await paletteIds(seller,'H'+phone),[phone],'Code H{id}');// A bare number also matches phones that contain those digits (sellers search every live business since 19/12/2026), so only require the business itself.
 assert((await paletteIds(seller,String(phone))).includes(phone),'Bare id');
 assert.deepEqual(await paletteIds(other,'H'+phone),[phone],'A code finds another seller\'s live business');
 assert.deepEqual(await paletteIds(seller,'3447 15-123456'),[phone],'Ctrl+K phone');
 assert.deepEqual(await paletteIds(seller,`@${marker}_ig`),[phone],'Ctrl+K Instagram');
 assert.deepEqual(await paletteIds(seller,`${marker} fono rosario`),[phone],'Name + city across fields');
 assert.deepEqual(await paletteIds(seller,`${marker} fono parana`),[],'Every word must match somewhere');
 assert.deepEqual(await paletteIds(seller,`${marker} jose`),[person],'Ctrl+K people');
 assert.deepEqual(await paletteIds(seller,`${marker} reunion pinguino`),[noted],'Ctrl+K notes from crm_account_notes');
 const archivedHit=(await palette(seller,`${marker} archivado`)).businesses;
 assert.deepEqual(archivedHit.map(b=>[b.id,b.archived]),[[archivedOwn,true]],'Own archived business, flagged; never a colleague\'s');
 assert((await paletteIds(admin,`${marker} archivado`)).includes(archivedOther));
 assert.deepEqual(await paletteIds(admin,`${marker} papelera`),[],'Trashed businesses never appear');
 const today=localDay();
 await db.insertInto('crmTasks').values([{accountId:phone,title:'Llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:today},{accountId:phone,title:'Visitar',typeId:'followup',assignedUserEmail:seller.email,dueDate:'2099-01-01'}]).execute();
 const withTasks=(await palette(seller,'H'+phone)).businesses[0]!;
 assert.deepEqual([withTasks.pendingTasks,withTasks.nextTaskDate,withTasks.taskSummary],[2,today,'2 tareas pendientes · próxima hoy']);
 assert(!('results' in await palette(seller,`${marker} colon`)),'No Gestiones/notes/files/messages sections');
 await palette(seller,'a',400);
 assert.equal((await search(new Request('http://localhost/_api/search?q=test'))).status,401);

 // Migrations 032, 034 and 070 index the exact normalizeSearchSql() expression; if the helper drifts, the planner can no longer use them.
 const indexed:Record<string,[string,string[]]>={crm_accounts_search_trgm:['crm_accounts',['nombre','email','telefono','ciudad','business_notes']],crm_contacts_search_trgm:['crm_contacts',['name','email','phone']],crm_activities_search_trgm:['crm_activities',['title','notes','result']],crm_accounts_origin_search_trgm:['crm_accounts',['origin']],crm_account_notes_search_trgm:['crm_account_notes',['body']]};
 for(const [index,[table,columns]] of Object.entries(indexed))for(const column of columns)await db.transaction().execute(async tx=>{
  await sql`SET LOCAL enable_seqscan = off`.execute(tx);
  const plan=(await sql<{'QUERY PLAN':string}>`EXPLAIN SELECT 1 FROM ${sql.table(table)} AS t WHERE ${searchSql(`t.${column}`,'Colón ñandú')}`.execute(tx)).rows.map(row=>row['QUERY PLAN']).join('\n');
  assert.match(plan,new RegExp(`Bitmap Index Scan on ${index}\\b`),`${table}.${column} search must use ${index}`);
 });
 console.log('Search: Latin normalization, business list and Ctrl+K over businesses, people and notes, ñ ≠ n, codes, phones, Instagram, seller scope, archived/trash visibility, task summary and trigram indexes passed');
}finally{await finish();}

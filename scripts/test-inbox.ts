import assert from 'node:assert/strict';
import {sql,type RawBuilder} from 'kysely';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';
import {get as businessesGET} from '../src/endpoints/inbox_businesses';
import {get as threadsGET} from '../src/endpoints/inbox_threads';
import {get as threadGET} from '../src/endpoints/inbox_thread';
import {get as searchGET} from '../src/endpoints/inbox_search';

/**
 * Spec 111 T-213: the Bandeja without managements. Businesses list with pending and unread counts (crm_communication_reads),
 * conversations grouped by business and channel, opening a business marks it read, detail and search without `leadId`,
 * visibility by business responsible (archived only for its own seller or an admin, deleted for nobody), keyset cursors.
 */

type BusinessRow={accountId:string;pendingCount:number;unreadCount:number;lastDirection:string;lastPreview:string};
type ThreadsRow={channel:string;pendingCount:number;messageCount:number;[key:string]:unknown};
type ThreadItem={id:string;kind:string;dismissed:boolean;replyAvailable:boolean;replyRestricted:boolean;voided:boolean};
type SearchRow={id:string;kind:string;accountId:string;[key:string]:unknown};
type Page<T>={rows:T[];nextCursor:string|null};
type Handler=(r:Request)=>Promise<Response>;

async function inbound({accountId,channel='email',status='registered',automatic=false,at,text}:{accountId:string;channel?:'email'|'whatsapp';status?:string;automatic?:boolean;at?:RawBuilder<unknown>;text:string}){
 const id=randomUUID();
 await sql`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,match_method,from_address,from_name,subject,text_body,headers,is_automatic,received_at,status,source)
  VALUES(${id}::uuid,${channel},${status==='voided'?null:'inbox-'+stamp+'-'+id},${accountId},'sender_email','guest@example.test','Guest','Consulta',${text},'{}'::jsonb,${automatic},${at??sql`now()`},${status},'email_worker')`.execute(db);
 return id;
}
async function outbound({accountId,owner,status='manual_sent',channel='email',at,body}:{accountId:string;owner:string;status?:string;channel?:'email'|'whatsapp';at?:RawBuilder<unknown>;body:string}){
 const id=randomUUID();
 await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,recipient_name,subject,body,owner_email,status,last_interaction_at,created_at)
  VALUES(${id}::uuid,${accountId},${accountId},${channel},'guest@example.test','Guest','',${body},${owner},${status},${at??sql`now()`},${at??sql`now()`})`.execute(db);
 return id;
}
const read=async<T>(handler:Handler,user:TestUser,query:Record<string,string>,status=200,label='inbox')=>expectStatus(await call<T&ApiError>(handler,{user,query}),status,label+' '+JSON.stringify(query));
const list=async(user:TestUser,query:Record<string,string>={})=>(await read<Page<BusinessRow>>(businessesGET,user,{filter:'all',limit:'100',...query})).rows;
const rowOf=(rows:BusinessRow[],id:string)=>rows.find(r=>r.accountId===id);
async function allPages<T>(handler:Handler,user:TestUser,query:Record<string,string>){
 const rows:T[]=[];let cursor:string|null=null,pages=0;
 do{const page:Page<T>=await read<Page<T>>(handler,user,cursor?{...query,cursor}:query);rows.push(...page.rows);cursor=page.nextCursor;pages++;assert(pages<60,'Cursor pagination does not terminate');}while(cursor);
 return {rows,pages};
}

try{
 const admin=await makeUser({role:'admin',tag:'inbox-admin'}),seller=await makeUser({role:'user',tag:'inbox-seller'}),other=await makeUser({role:'user',tag:'inbox-other'}),pager=await makeUser({role:'user',tag:'inbox-pager'});
 const anonymous={...seller,cookie:''};
 for(const [handler,query] of [[businessesGET,{}],[threadsGET,{accountId:'1'}],[threadGET,{accountId:'1',channel:'email'}],[searchGET,{q:'precio'}]] as const)assert.equal((await call(handler,{user:anonymous,query})).status,401);

 const main=await makeAccount({nombre:'Inbox fixture '+stamp,assignedUserEmail:seller.email}),foreign=await makeAccount({nombre:'Inbox foreign '+stamp,assignedUserEmail:other.email});
 const archivedOwn=await makeAccount({assignedUserEmail:seller.email,archived:true}),archivedForeign=await makeAccount({assignedUserEmail:other.email,archived:true});
 const trashed=await makeAccount({assignedUserEmail:seller.email});
 // The seller's business: pending, automatic, dismissed, unmatched, voided and every excluded outbound state.
 await inbound({accountId:main,status:'pending_review',text:'Précio y año',at:sql`now()-interval '3 hours'`});
 await inbound({accountId:main,status:'pending_review',automatic:true,text:'Respuesta automática',at:sql`now()-interval '2 hours'`});
 const dismissed=await inbound({accountId:main,status:'dismissed',text:'Fixture dismissed',at:sql`now()+interval '1 second'`});
 await inbound({accountId:main,status:'unmatched',text:'Fixture unmatched',at:sql`now()+interval '2 seconds'`});
 const voided=await inbound({accountId:main,status:'voided',text:'Fixture voided',at:sql`now()+interval '3 seconds'`});
 await inbound({accountId:main,channel:'whatsapp',status:'pending_review',text:'Hola por WhatsApp',at:sql`now()-interval '1 hour'`});
 await outbound({accountId:main,owner:seller.email,body:'Respuesta del vendedor',at:sql`now()-interval '30 minutes'`});
 for(const status of ['draft','cancelled','whatsapp_opened','manual_not_done'])await outbound({accountId:main,owner:seller.email,status,body:'excluded '+status,at:sql`now()+interval '1 day'`});
 await inbound({accountId:foreign,status:'pending_review',text:'foreign searchable fixture'});
 await inbound({accountId:archivedOwn,text:'archived own fixture'});await inbound({accountId:archivedForeign,text:'archived foreign fixture'});
 await inbound({accountId:trashed,text:'trashed business fixture'});await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',trashed).execute();

 // Businesses list: pending (non-automatic pending_review), unread since the last visit, last activity and channel filter.
 const sellerRows=await list(seller),mainRow=rowOf(sellerRows,main)!;
 assert.equal(mainRow.pendingCount,2,'Pending counts non-automatic pending_review in every channel');
 assert.equal(mainRow.unreadCount,2,'Unread counts every listed non-automatic inbound before the first visit');
 assert.equal(mainRow.lastDirection,'out');assert.equal(mainRow.lastPreview,'Respuesta del vendedor','Drafts, cancelled, unconfirmed, not sent, dismissed, unmatched and voided never become the last activity');
 assert.equal(rowOf(await list(seller,{channel:'whatsapp'}),main)!.pendingCount,1,'The channel filter applies to the counts');
 assert.equal(rowOf(await list(seller,{channel:'call'}),main),undefined,'A channel without activity hides the business');
 assert(!('leadId' in mainRow),'Spec 111: no management on the list');
 // Visibility: the seller sees her businesses (archived included), never another seller's or a deleted one; scope=all is admin only.
 assert(!rowOf(sellerRows,foreign)&&!rowOf(await list(seller,{scope:'all'}),foreign),'A seller never sees another seller business');
 assert(rowOf(sellerRows,archivedOwn)&&!rowOf(sellerRows,archivedForeign),'Archived: only her own');
 const adminAll=await list(admin,{scope:'all'});
 assert(rowOf(adminAll,foreign)&&rowOf(adminAll,archivedForeign),'Admin scope=all sees the team, archived included');
 assert(!rowOf(await list(admin,{scope:'mine'}),foreign),'Admin scope=mine sees only her businesses');
 assert(!rowOf(sellerRows,trashed)&&!rowOf(adminAll,trashed),'A deleted business is hidden from everyone');
 const pendingOnly=(await read<Page<BusinessRow>>(businessesGET,seller,{filter:'pending',limit:'100'})).rows;
 assert(rowOf(pendingOnly,main)&&!rowOf(pendingOnly,archivedOwn),'Pending filter keeps only businesses with pending messages');

 // Conversations of a business: one per channel, no management; opening the business marks it read for the viewer only.
 const threads=await read<{rows:ThreadsRow[];accountName:string}>(threadsGET,seller,{accountId:main});
 assert.deepEqual(threads.rows.map(t=>t.channel).sort(),['email','whatsapp'],'Grouped by business and channel');
 assert.equal(threads.accountName,'Inbox fixture '+stamp);
 const email=threads.rows.find(t=>t.channel==='email')!;
 assert.equal(email.messageCount,3,'Email: the pending and automatic inbound plus the sent reply (dismissed, unmatched, voided and excluded sends are out)');
 assert.equal(email.pendingCount,1);assert(!('leadId' in email)&&!('leadTitle' in email),'Spec 111: no management in conversations');
 assert.equal(rowOf(await list(seller),main)!.unreadCount,0,'Opening the business marks it read');
 assert.equal(rowOf(await list(admin,{scope:'all'}),main)!.unreadCount,2,'Read state is per viewer');
 const marker=(await sql<{at:Date}>`SELECT last_seen_at AS at FROM crm_communication_reads WHERE user_id=${seller.id} AND account_id=${main}`.execute(db)).rows[0];assert(marker,'The read marker is stored');
 await inbound({accountId:main,status:'pending_review',text:'Nueva consulta',at:sql`now()+interval '1 minute'`});
 await inbound({accountId:main,status:'pending_review',automatic:true,text:'Fuera de oficina',at:sql`now()+interval '1 minute'`});
 assert.equal(rowOf(await list(seller),main)!.unreadCount,1,'A later non-automatic inbound is unread again; automatic ones never count');
 await read(threadsGET,seller,{accountId:main});
 assert((await sql<{at:Date}>`SELECT last_seen_at AS at FROM crm_communication_reads WHERE user_id=${seller.id} AND account_id=${main}`.execute(db)).rows[0].at>=marker.at,'The marker never moves back');
 // Access to a business: archived of another seller and deleted are forbidden; a missing one is 404; another seller's business shows no rows.
 await read(threadsGET,seller,{accountId:archivedOwn});await read(threadsGET,seller,{accountId:archivedForeign},403);await read(threadsGET,seller,{accountId:trashed},403);
 await read(threadsGET,seller,{accountId:String(BigInt(main)+1000000n)},404);
 assert.deepEqual((await read<{rows:ThreadsRow[]}>(threadsGET,seller,{accountId:foreign})).rows,[],'Reading another seller business shows no conversation');

 // Detail of one conversation: responsible or admin; dismissed visible in the detail; voided only for an admin who asks.
 await read(threadGET,other,{accountId:main,channel:'email'},403,'another seller');
 await read(threadGET,seller,{accountId:main,channel:'email',leadId:'5'},200,'a legacy management id is ignored');
 const detail=(await read<Page<ThreadItem>>(threadGET,seller,{accountId:main,channel:'email',limit:'200'})).rows;
 assert(detail.some(i=>i.id===dismissed&&i.dismissed),'Dismissed is visible in the detail');assert(!detail.some(i=>i.id===voided),'Voided is hidden by default');
 assert(!(await read<Page<ThreadItem>>(threadGET,seller,{accountId:main,channel:'email',includeVoided:'1'})).rows.some(i=>i.id===voided),'A seller cannot ask for voided rows');
 assert((await read<Page<ThreadItem>>(threadGET,admin,{accountId:main,channel:'email',includeVoided:'1',limit:'200'})).rows.some(i=>i.id===voided&&i.voided),'An admin can');
 // A business-wide email restriction marks inbound rows as restricted.
 await sql`INSERT INTO crm_contact_restrictions(account_id,channel,reason,actor_email) VALUES(${main},'email','Pidió no recibir emails',${admin.email})`.execute(db);
 const restricted=(await read<Page<ThreadItem>>(threadGET,seller,{accountId:main,channel:'email',limit:'200'})).rows.filter(i=>i.kind==='in');
 assert(restricted.length>0&&restricted.every(i=>i.replyRestricted),'A business restriction applies to every inbound of the channel');
 // Keyset pagination with every row on the same microsecond.
 const tieAt=sql`'2026-10-20 12:00:00.123456+00'::timestamptz`,tied=await makeAccount({assignedUserEmail:seller.email});
 for(let n=0;n<5;n++)await inbound({accountId:tied,text:'tie '+n,at:tieAt});
 for(let n=0;n<2;n++)await outbound({accountId:tied,owner:seller.email,body:'tie out '+n,at:tieAt});
 const paged=await allPages<ThreadItem>(threadGET,seller,{accountId:tied,channel:'email',limit:'2'});
 assert.equal(paged.rows.length,7);assert.equal(new Set(paged.rows.map(r=>r.kind+r.id)).size,7,'No gaps or duplicates on a tied instant');assert.equal(paged.pages,4);
 const pageAt=sql`'2026-10-21 12:00:00.123456+00'::timestamptz`,pagerIds:string[]=[];
 for(let n=0;n<3;n++){const id=await makeAccount({assignedUserEmail:pager.email});pagerIds.push(id);await inbound({accountId:id,text:'pager',at:pageAt});}
 const pagedBusinesses=await allPages<BusinessRow>(businessesGET,pager,{filter:'all',limit:'1'});
 assert.deepEqual(pagedBusinesses.rows.map(r=>r.accountId),[...pagerIds].sort((a,b)=>Number(b)-Number(a)),'Businesses cursor keeps rows sharing an instant');
 // A cursor of one list is rejected by the other.
 const businessCursor=(await read<Page<BusinessRow>>(businessesGET,pager,{filter:'all',limit:'1'})).nextCursor!;
 await read(threadGET,seller,{accountId:tied,channel:'email',cursor:businessCursor},400,'business cursor on the detail');
 await read(businessesGET,seller,{cursor:'broken'},400,'malformed cursor');

 // Search: accent-insensitive, business visibility, no management fields.
 const hits=(await read<Page<SearchRow>>(searchGET,seller,{q:'precio',limit:'100'})).rows;
 assert(hits.some(h=>h.accountId===main),'Accent-insensitive search');assert(hits.every(h=>!('leadId' in h)&&!('leadTitle' in h)),'Spec 111: no management in search');
 assert(!(await read<Page<SearchRow>>(searchGET,seller,{q:'foreign searchable',limit:'100'})).rows.length,'A seller never finds another seller business');
 assert((await read<Page<SearchRow>>(searchGET,admin,{q:'foreign searchable',scope:'all',limit:'100'})).rows.some(h=>h.accountId===foreign),'Admin scope=all finds it');
 assert.equal((await read<{queryTooShort:boolean}>(searchGET,seller,{q:'ab'})).queryTooShort,true);
 assert(!(await read<Page<SearchRow>>(searchGET,admin,{q:'trashed business fixture',scope:'all',limit:'100'})).rows.length,'Deleted businesses are out of search');
 console.log('Inbox (spec 111): business list with pending and unread counts, channel conversations, read on open, detail permissions, voided and restrictions, cursors and search passed');
}finally{await finish();}

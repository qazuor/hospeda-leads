// Verticals a seller sells (migration 089): an admin sets them and they limit message models and sales material in the CRM, the script and on send.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import superjson from 'superjson';
import {sql} from 'kysely';
assert.equal(process.env.CRM_TEST_DATABASE,'1','Disposable database required');
const {db}=await import('../src/helpers/db');
const {setServerSession}=await import('../src/helpers/getSetServerSession');
const materials=await import('../src/endpoints/salesMaterials');
const {handle:getSettings}=await import('../src/endpoints/settings_GET');
const {handle:saveSettings}=await import('../src/endpoints/settings_save_POST');
const {mutateCommunication}=await import('../src/helpers/communicationService');
const {communicationMutation}=await import('../src/endpoints/communication.schema');
const {whatsappTemplates}=await import('../src/helpers/userscriptWhatsappTemplates');
const {instagramTemplates}=await import('../src/helpers/userscriptInstagramTemplates');
const stamp=randomUUID().slice(0,8),userIds:number[]=[],templateIds:string[]=[],materialIds:string[]=[];let accountId='';
const own='Zz Propia '+stamp,foreign='Zz Ajena '+stamp,inactive='Zz Vieja '+stamp;
async function identity(role:'admin'|'user'){
 const user=await db.insertInto('users').values({email:`seller-verticals-${role}-${stamp}@example.com`,displayName:'Verticales '+role,role}).returningAll().executeTakeFirstOrThrow();userIds.push(user.id);
 const id='seller-verticals-'+user.id;await db.insertInto('sessions').values({id,userId:user.id,expiresAt:new Date(Date.now()+3600000)}).execute();
 const r=new Response();await setServerSession(r,{id,createdAt:Date.now(),lastAccessed:Date.now()});return {user,cookie:r.headers.get('set-cookie')!.split(';')[0]!};
}
async function call(handler:(r:Request)=>Promise<Response>,path:string,cookie:string,body?:unknown,status=200){
 const r=await handler(new Request('http://localhost/_api/'+path,{headers:{cookie},...(body===undefined?{}:{method:'POST',body:superjson.stringify(body)})}));
 const data=superjson.parse<any>(await r.text());assert.equal(r.status,status,`${path}: ${data?.error}`);return data;
}
const mine=(rows:readonly {name:string}[])=>rows.map(t=>t.name).filter(n=>n.includes(stamp)).map(n=>n.split(' · ')[1]).sort();
try{
 const admin=await identity('admin'),seller=await identity('user');
 await sql`INSERT INTO crm_verticals(name,sort_order,active) VALUES(${own},90,true),(${foreign},91,true),(${inactive},92,false)`.execute(db);
 const update=(salesVerticals:string[]|undefined,status=200,cookie=admin.cookie)=>call(saveSettings,'settings_save',cookie,{action:'updateUser',userId:seller.user.id,email:seller.user.email,displayName:seller.user.displayName,...(salesVerticals?{salesVerticals}:{})},status);
 const stored=async()=>(await db.selectFrom('users').select('salesVerticals').where('id','=',seller.user.id).executeTakeFirstOrThrow()).salesVerticals;
 for(const [key,vertical] of [['general',null],['propia',own],['ajena',foreign]] as const){
  for(const channel of ['whatsapp','social'])templateIds.push(String((await db.insertInto('messageTemplates').values({channel,name:`Zz ${stamp} · ${key}`,body:'<p>Hola</p>',vertical}).returning('id').executeTakeFirstOrThrow()).id));
  const id=randomUUID();materialIds.push(id);
  await call(materials.post,'sales_materials',admin.cookie,{action:'create',id,title:`Zz ${stamp} · ${key}`,description:'',kind:'deliverable',source:'url',categoryIds:[],verticals:vertical?[vertical]:[],version:{url:'https://example.com/'+id}});
 }
 const [generalTemplate,,ownTemplate,,foreignTemplate]=templateIds as [string,string,string,string,string],[,ownMaterial,foreignMaterial]=materialIds as [string,string,string];
 // The general model carries both materials, so preparing it shows what is left out.
 await db.updateTable('messageTemplates').set({body:`<p>Hola</p><p>{{material:${ownMaterial}}}</p><p>{{material:${foreignMaterial}}}</p>`}).where('id','=',generalTemplate).execute();
 accountId=String((await db.insertInto('crmAccounts').values({nombre:'Zz Negocio '+stamp,assignedUserEmail:seller.user.email,whatsapp:'5493442'+String(Date.now()).slice(-6),perfilInstagram:'zz_'+stamp,status:'contacted'}).returning('id').executeTakeFirstOrThrow()).id);
 for(const tipo of [own,foreign])await db.insertInto('crmAccountClassifications').values({accountId,tipo}).execute();

 const settingsList=async(cookie:string)=>mine((await call(getSettings,'settings',cookie)).templates.filter((t:{channel:string})=>t.channel==='whatsapp'));
 const materialList=async(cookie:string)=>(await call(materials.get,'sales_materials?search='+stamp,cookie)).materials.map((m:{title:string})=>m.title.split(' · ')[1]).sort();
 const scriptLists=async()=>[mine((await whatsappTemplates(accountId,seller.user))!.templates),mine((await instagramTemplates(accountId,seller.user))!.templates)];
 const all=['ajena','general','propia'],limited=['general','propia'];

 // Without verticals: everything, as before.
 assert.deepEqual(await stored(),[]);
 assert.deepEqual(await settingsList(seller.cookie),all);assert.deepEqual(await materialList(seller.cookie),all);assert.deepEqual(await scriptLists(),[all,all]);

 // Only an admin sets them, with catalog names.
 await update([own],403,seller.cookie);
 assert.match((await update(['Inventada '+stamp],400)).error,/no existe en el catálogo/);assert.match((await update([inactive],400)).error,/desactivada/);
 await update([own,own]);assert.deepEqual(await stored(),[own]);
 await update(undefined);assert.deepEqual(await stored(),[own],'An update without the field keeps them');
 const users=(await call(getSettings,'settings',admin.cookie)).users;assert.deepEqual(users.find((u:{id:number})=>u.id===seller.user.id).salesVerticals,[own]);

 // Limited everywhere, although the business also has the other vertical; the admin still sees all.
 assert.deepEqual(await settingsList(seller.cookie),limited);assert.deepEqual(await materialList(seller.cookie),limited);assert.deepEqual(await scriptLists(),[limited,limited]);
 assert.deepEqual(await settingsList(admin.cookie),all);assert.deepEqual(await materialList(admin.cookie),all);
 const options=(await call(materials.get,'sales_materials',seller.cookie)).verticals;assert(options.includes(own)&&!options.includes(foreign),'The vertical filter only offers their own');

 // Sending is refused too, not only hidden.
 const prepare=(templateId:string)=>mutateCommunication(db,communicationMutation.parse({action:'prepare_general',id:randomUUID(),accountId,contactId:null,channel:'whatsapp',purpose:'resume',otherPurpose:null,templateId}),seller.user) as Promise<any>;
 await assert.rejects(prepare(foreignTemplate),/una vertical que no tenés asignada/);
 await prepare(ownTemplate);
 const draft=await prepare(generalTemplate);
 assert.deepEqual(draft.materials.map((m:{materialId:string})=>m.materialId),[ownMaterial]);assert.deepEqual(draft.materialWarnings.map((w:{problem:string})=>w.problem),['vertical']);
 const add=()=>mutateCommunication(db,communicationMutation.parse({action:'material_add',id:draft.id,revision:draft.revision,materialId:foreignMaterial,attach:false}),seller.user);
 await assert.rejects(add(),/una vertical que no tenés asignada/);
 await update([]);await add();
 assert.deepEqual(await settingsList(seller.cookie),all,'Clearing them removes the limit at once');
 console.log('Seller verticals: passed');
}finally{
 if(accountId){
  await sql`DELETE FROM crm_sales_material_shares WHERE account_id=${accountId}`.execute(db);
  await sql`DELETE FROM crm_messages WHERE account_id=${accountId}`.execute(db);
  await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',accountId).execute();
 }
 if(templateIds.length)await db.deleteFrom('messageTemplates').where('id','in',templateIds).execute();
 await sql`UPDATE crm_sales_materials SET deleted_at=now() WHERE id=ANY(${materialIds}::uuid[])`.execute(db);
 await sql`DELETE FROM crm_verticals WHERE name=ANY(${[own,foreign,inactive]}::text[])`.execute(db);
 if(userIds.length)await db.deleteFrom('sessions').where('userId','in',userIds).execute();
 await db.destroy();
}

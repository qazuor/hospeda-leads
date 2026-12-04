import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {SignJWT} from 'jose';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {mcpRoutes} from '../src/server/mcp/routes';
import {closeData} from '../src/server/mcp/data';
import {resetWriteRateLimit} from '../src/server/mcp/write';
import {linkAccounts} from '../src/helpers/accountSellerGroups';
import {db} from '../src/helpers/db';

/**
 * Spec 112 Block C: the four admin write tools end to end through the MCP SDK client, against a disposable, migrated and seeded database.
 * Tokens are signed like `oauth.ts` does (the OAuth flow itself is covered by test-mcp.ts) so the real `access()` re-validates the admin.
 */
assert.equal(process.env.CRM_TEST_DATABASE,'1');
const sql=postgres(process.env.DATABASE_URL!,{max:2,prepare:false});
const origin='http://127.0.0.1:3001',resource=origin+'/mcp';
const secret='test-mcp-write-'+randomBytes(24).toString('hex');
// The write tools never use the reader pool; config() only needs the variable to be present.
Object.assign(process.env,{CRM_MCP_ENABLED:'1',PUBLIC_APP_URL:origin,CRM_MCP_CLIENT_ID:'crm-mcp-write-test',CRM_MCP_CLIENT_SECRET:secret,CRM_MCP_TOKEN_SECRET:secret+'token',CRM_MCP_DATABASE_URL:process.env.DATABASE_URL});
delete process.env.CRM_MCP_WRITE_ENABLED;
const tag=`MCPW ${Date.now()}`;
const phone=()=>`343 4${String(100000+Math.floor(Math.random()*899999))}`;
const token=(userId:number,scope:string)=>new SignJWT({kind:'access',userId,scope}).setProtectedHeader({alg:'HS256'}).setIssuer(origin).setAudience(resource).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+3600).sign(new TextEncoder().encode(process.env.CRM_MCP_TOKEN_SECRET));
type Routes=ReturnType<typeof mcpRoutes>;
async function connect(accessToken:string,routes:Routes=mcpRoutes()){const client=new Client({name:'crm-write-test',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(resource),{fetch:async(input,init)=>routes.fetch(new Request(input,init)),requestInit:{headers:{authorization:'Bearer '+accessToken}}}));return client;}
type Match={id:string;code:string;matchedChannel:string;doNotContact:boolean};
type Out={isError:boolean;ok:boolean;code?:string;text:string;created?:boolean;changed?:boolean;confirmable?:boolean;mergedIntoId?:string;changedFields?:string[];responsibleName?:string;matches?:Match[];business?:{id:string;code:string;verified?:boolean;responsibleName?:string|null};businesses?:{id:string;code:string}[];contact?:{id:string;isPrimary:boolean};notApplied?:string[];warning?:string};
async function call(client:Client,name:string,args:Record<string,unknown>):Promise<Out>{
 const result=await client.callTool({name,arguments:args});const text=(result.content as Array<{text:string}>)[0]!.text;
 let parsed:Partial<Out>;try{parsed=JSON.parse(text) as Partial<Out>;}catch{parsed={ok:false,code:'SDK'};}
 return {...parsed,ok:!!parsed.ok,isError:!!result.isError,text};
}
const count=async(name:string)=>Number((await sql`SELECT count(*)::int AS n FROM crm_accounts WHERE nombre=${name}`)[0]!.n);
const userIds:number[]=[];
const originalInfo=console.info;console.info=()=>{};
try{
 const mk=async(label:string,role:'admin'|'user',opts:{authorized?:boolean;inactive?:boolean}={})=>{
  const email=`mcpw-${label}-${Date.now()}@staff-secret.example`;
  const [u]=await sql`INSERT INTO users(email,display_name,role,deactivated_at) VALUES(${email},${`MCPW ${label}`},${role},${opts.inactive?new Date():null}) RETURNING id`;userIds.push(u!.id);
  await sql`INSERT INTO user_passwords(user_id,password_hash) VALUES(${u!.id},'not-a-real-hash')`;
  if(opts.authorized)await sql`INSERT INTO authorized_emails(email,display_name,active) VALUES(${email},${`MCPW ${label}`},true)`;
  return {id:Number(u!.id),email,name:`MCPW ${label}`};
 };
 const admin=await mk('admin','admin',{authorized:true}),s1=await mk('seller1','user',{authorized:true}),s2=await mk('seller2','user',{authorized:true}),s3=await mk('seller3','user',{inactive:true});
 const account=async(name:string,values:{telefono?:string;ciudad?:string;assigned?:string|null;dnc?:boolean;deleted?:boolean}={})=>Number((await sql`INSERT INTO crm_accounts(nombre,telefono,ciudad,assigned_user_email,do_not_contact,deleted_at) VALUES(${name},${values.telefono??null},${values.ciudad??null},${values.assigned??null},${values.dnc??false},${values.deleted?new Date():null}) RETURNING id`)[0]!.id);
 const PO=phone(),PD=phone();
 const other=await account(`${tag} Otro`,{telefono:PO,ciudad:'Paraná',assigned:s1.email});
 const dnc=await account(`${tag} No contactar`,{telefono:PD,ciudad:'Federal',assigned:s1.email,dnc:true});
 const merged=await account(`${tag} Fusionado`,{ciudad:'Paraná'});await sql`UPDATE crm_accounts SET merged_into_id=${other} WHERE id=${merged}`;
 const trashed=await account(`${tag} Papelera`,{deleted:true});
 const rw=await token(admin.id,'crm.read crm.write'),ro=await token(admin.id,'crm.read');

 // 1. Flag off: no write tool listed and a call is refused without writing.
 const client=await connect(rw);
 assert.equal((await client.listTools()).tools.length,12,'flag off lists only the read tools');
 let r=await call(client,'crm_create_business',{name:`${tag} Apagado`,rubro:'Alojamiento'});
 assert.equal(r.code,'MCP_WRITE_DISABLED');assert.equal(await count(`${tag} Apagado`),0);
 // 2. Flag on: a crm.read token still cannot write; crm.read crm.write lists 16 tools.
 process.env.CRM_MCP_WRITE_ENABLED='1';
 const readOnly=await connect(ro);
 assert.equal((await readOnly.listTools()).tools.length,12);
 r=await call(readOnly,'crm_create_business',{name:`${tag} Apagado`,rubro:'Alojamiento'});assert.equal(r.code,'MCP_SCOPE_MISSING');assert.equal(await count(`${tag} Apagado`),0);await readOnly.close();
 const tools=(await client.listTools()).tools;assert.equal(tools.length,16);
 const writeTools=tools.filter(t=>['crm_create_business','crm_update_business','crm_reassign_business','crm_save_contact'].includes(t.name));
 assert.equal(writeTools.length,4);assert.ok(writeTools.every(t=>t.annotations?.readOnlyHint===false&&t.annotations?.openWorldHint===false));

 // 3. crm_create_business.
 resetWriteRateLimit();
 const P1=phone(),requestId=randomUUID();
 const createUno={name:`${tag} Uno`,rubro:'Alojamiento',city:'Colón',phone:P1,personName:'Ana Test',personRole:'Dueña',responsibleUserId:String(s1.id),requestId};
 r=await call(client,'crm_create_business',createUno);
 assert.ok(r.ok,r.text);assert.equal(r.created,true);const uno=r.business!.id;assert.equal(r.business!.code,`H${uno}`);assert.equal(r.business!.verified,true);assert.equal(r.business!.responsibleName,s1.name);assert.doesNotMatch(r.text,/@/);
 const [unoRow]=await sql`SELECT assigned_user_email,verified_at,verified_by_email FROM crm_accounts WHERE id=${uno}`;
 assert.equal(unoRow!.assigned_user_email,s1.email);assert.ok(unoRow!.verified_at);assert.equal(unoRow!.verified_by_email,admin.email);
 const [ana]=await sql`SELECT id,is_primary FROM crm_contacts WHERE account_id=${uno} AND name='Ana Test'`;assert.equal(ana!.is_primary,true);
 r=await call(client,'crm_create_business',createUno);assert.ok(r.ok);assert.equal(r.created,false,'same requestId returns the same business');assert.equal(r.business!.id,uno);assert.equal(await count(`${tag} Uno`),1);
 const dos={name:`${tag} Dos`,rubro:'Gastronomía',city:'Federal',phone:P1};
 r=await call(client,'crm_create_business',dos);
 assert.equal(r.code,'DUPLICATE_MATCH');assert.equal(r.confirmable,true);assert.ok(r.matches!.some(m=>m.id===uno&&m.code===`H${uno}`&&m.matchedChannel==='phone'));assert.equal(await count(dos.name),0);
 r=await call(client,'crm_create_business',{...dos,confirmDuplicate:true,confirmedMatchIds:['999999999']});assert.equal(r.code,'DUPLICATE_MATCH','a confirmation must name every current match');
 r=await call(client,'crm_create_business',{...dos,confirmDuplicate:true,confirmedMatchIds:[uno]});assert.ok(r.ok,r.text);assert.equal(r.created,true);const dosId=r.business!.id;
 r=await call(client,'crm_create_business',{...dos,confirmDuplicate:true,confirmedMatchIds:[uno]});
 assert.equal(r.code,'DUPLICATE_MATCH','a retried confirmed creation meets the business it created');assert.ok(r.matches!.some(m=>m.id===dosId));assert.equal(await count(dos.name),1);
 const tres={name:`${tag} Tres`,rubro:'Alojamiento',phone:PD};
 r=await call(client,'crm_create_business',tres);assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT');assert.ok(r.matches!.some(m=>m.id===String(dnc)&&m.doNotContact));
 r=await call(client,'crm_create_business',{...tres,confirmDuplicate:true,confirmedMatchIds:[String(dnc)]});assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT','No contactar is never confirmable');assert.equal(await count(tres.name),0);
 r=await call(client,'crm_create_business',{name:`${tag} Inactivo`,rubro:'Alojamiento',responsibleUserId:String(s3.id)});assert.equal(r.code,'VALIDATION');
 r=await call(client,'crm_create_business',{name:`${tag} Extra`,rubro:'Alojamiento',hack:true});assert.ok(r.isError);assert.equal(await count(`${tag} Extra`),0);

 // 4. crm_update_business.
 resetWriteRateLimit();
 const journalCount=async(id:string|number)=>Number((await sql`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${id}`)[0]!.n);
 r=await call(client,'crm_update_business',{businessId:uno,website:'https://uno.example',address:'Calle 1'});
 assert.ok(r.ok,r.text);assert.equal(r.changed,true);assert.ok(r.changedFields!.includes('sitioWeb')&&r.changedFields!.includes('direccion'));
 const before=await journalCount(uno);
 r=await call(client,'crm_update_business',{businessId:uno,website:'https://uno.example',address:'Calle 1'});assert.equal(r.changed,false);assert.equal(await journalCount(uno),before,'no journal row for an unchanged edit');
 r=await call(client,'crm_update_business',{businessId:uno,phone:PO});assert.equal(r.code,'DUPLICATE_MATCH');assert.ok(r.matches!.some(m=>m.id===String(other)));
 assert.equal((await sql`SELECT telefono FROM crm_accounts WHERE id=${uno}`)[0]!.telefono,P1);
 r=await call(client,'crm_update_business',{businessId:uno,phone:PO,confirmDuplicate:true,confirmedMatchIds:[String(other)]});assert.ok(r.ok,r.text);assert.deepEqual(r.changedFields,['telefono']);
 r=await call(client,'crm_update_business',{businessId:dosId,whatsapp:PD});assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT');
 r=await call(client,'crm_update_business',{businessId:dosId,whatsapp:PD,confirmDuplicate:true,confirmedMatchIds:[String(dnc)]});assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT','an admin cannot confirm a No contactar match from the MCP');
 assert.equal((await sql`SELECT whatsapp FROM crm_accounts WHERE id=${dosId}`)[0]!.whatsapp,null);
 r=await call(client,'crm_update_business',{businessId:String(merged),address:'X'});assert.equal(r.code,'MERGED');assert.equal(r.mergedIntoId,String(other));
 r=await call(client,'crm_update_business',{businessId:String(trashed),address:'X'});assert.equal(r.code,'NOT_FOUND');
 r=await call(client,'crm_update_business',{businessId:'999999999999',address:'X'});assert.equal(r.code,'NOT_FOUND');
 r=await call(client,'crm_update_business',{businessId:uno,classifications:[{tipo:'Vertical inexistente',subtipo:null}]});assert.equal(r.code,'VALIDATION');
 r=await call(client,'crm_update_business',{businessId:String(dnc),address:'Calle del negocio No contactar'});assert.ok(r.ok,'correcting data of a No contactar business is allowed');assert.equal(r.changed,true);
 r=await call(client,'crm_update_business',{businessId:uno,city:null});assert.ok(r.ok);assert.equal((await sql`SELECT ciudad FROM crm_accounts WHERE id=${uno}`)[0]!.ciudad,null,'null clears a field');

 // 5. crm_reassign_business: linked businesses move together, pending tasks follow the rule of spec 111.
 resetWriteRateLimit();
 const reassigned=await account(`${tag} Reasignar`,{assigned:s1.email}),linked=await account(`${tag} Vinculado`,{assigned:s1.email});
 await db.transaction().execute(trx=>linkAccounts({trx,accountIds:[String(reassigned),String(linked)],sellerEmail:s1.email,actor:{email:'setup@example.com',displayName:'Setup'}}));
 const task=async(assigned:string|null,kind:'manual'|'next_contact',origin:'self'|'automatic')=>Number((await sql`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,kind,origin) VALUES(${reassigned},'Tarea MCPW','followup',${assigned},'2030-01-10',${kind},${origin}) RETURNING id`)[0]!.id);
 const ownTask=await task(s1.email,'manual','self'),autoTask=await task(null,'next_contact','automatic'),thirdTask=await task(admin.email,'manual','self');
 r=await call(client,'crm_reassign_business',{businessId:String(reassigned),responsibleUserId:String(s2.id)});
 assert.ok(r.ok,r.text);assert.equal(r.changed,true);assert.equal(r.responsibleName,s2.name);assert.deepEqual(r.businesses!.map(b=>b.id).sort(),[String(reassigned),String(linked)].sort());assert.doesNotMatch(r.text,/@/);
 assert.deepEqual((await sql`SELECT assigned_user_email FROM crm_accounts WHERE id IN (${reassigned},${linked})`).map(x=>x.assigned_user_email),[s2.email,s2.email]);
 const owners=new Map((await sql`SELECT id,assigned_user_email FROM crm_tasks WHERE account_id=${reassigned}`).map(x=>[Number(x.id),x.assigned_user_email as string]));
 assert.equal(owners.get(ownTask),s2.email);assert.equal(owners.get(autoTask),s2.email);assert.equal(owners.get(thirdTask),admin.email,'a third person keeps her task');
 assert.equal(Number((await sql`SELECT count(*)::int AS n FROM crm_notices WHERE user_email=${s2.email} AND kind='business_assigned' AND account_id=${reassigned}`)[0]!.n),1);
 const reassignRows=await sql`SELECT metadata->>'via' AS via FROM crm_commercial_journal WHERE account_id=${reassigned} AND action='account_updated' AND metadata->'after'->>'assignedUserEmail'=${s2.email}`;
 assert.ok(reassignRows.length>=1&&reassignRows.every(x=>x.via==='mcp'),'the reassignment journal row is marked via mcp');
 r=await call(client,'crm_reassign_business',{businessId:String(reassigned),responsibleUserId:String(s2.id)});assert.ok(r.ok);assert.equal(r.changed,false);
 r=await call(client,'crm_reassign_business',{businessId:String(reassigned),responsibleUserId:String(s3.id)});assert.equal(r.code,'VALIDATION','an inactive user cannot be the responsible');
 r=await call(client,'crm_reassign_business',{businessId:String(merged),responsibleUserId:String(s2.id)});assert.equal(r.code,'MERGED');

 // 6. crm_save_contact.
 resetWriteRateLimit();
 const PB=phone();
 r=await call(client,'crm_save_contact',{businessId:uno,name:'Beto Test',phone:PB});assert.ok(r.ok,r.text);assert.equal(r.created,true);const beto=r.contact!.id;assert.equal(r.contact!.isPrimary,false);
 r=await call(client,'crm_save_contact',{businessId:uno,name:' beto  test ',phone:PB});assert.equal(r.created,false,'a retry returns the same person');assert.equal(r.contact!.id,beto);
 assert.equal(Number((await sql`SELECT count(*)::int AS n FROM crm_contacts WHERE account_id=${uno} AND name='Beto Test'`)[0]!.n),1);
 r=await call(client,'crm_save_contact',{businessId:uno,contactId:beto,role:'Encargado',isPrimary:true});assert.ok(r.ok,r.text);assert.equal(r.created,false);assert.equal(r.contact!.isPrimary,true);
 const people=new Map((await sql`SELECT id,is_primary,phone,position FROM crm_contacts WHERE account_id=${uno} AND deleted_at IS NULL`).map(x=>[String(x.id),x]));
 assert.equal(people.get(String(ana!.id))!.is_primary,false,'the previous primary person is unmarked');assert.equal(people.get(beto)!.phone,PB,'an omitted field stays');assert.equal(people.get(beto)!.position,'Encargado');
 r=await call(client,'crm_save_contact',{businessId:uno,name:'Beto Test',phone:PB,role:'Otro rol'});
 assert.equal(r.created,false);assert.equal(r.contact!.id,beto);assert.deepEqual(r.notApplied,['role'],'a retry with different values says what it did not apply');assert.match(r.warning!,new RegExp(`contactId ${beto}`));
 assert.equal((await sql`SELECT position FROM crm_contacts WHERE id=${beto}`)[0]!.position,'Encargado');
 r=await call(client,'crm_save_contact',{businessId:uno,name:'Caro Test',phone:PD});assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT');assert.ok(r.matches!.some(m=>m.id===String(dnc)));
 assert.equal(Number((await sql`SELECT count(*)::int AS n FROM crm_contacts WHERE name='Caro Test'`)[0]!.n),0);
 r=await call(client,'crm_save_contact',{businessId:uno,contactId:beto,phone:PD});assert.equal(r.code,'DUPLICATE_DO_NOT_CONTACT');assert.equal((await sql`SELECT phone FROM crm_contacts WHERE id=${beto}`)[0]!.phone,PB);
 r=await call(client,'crm_save_contact',{businessId:uno,contactId:'999999999',name:'X'});assert.equal(r.code,'NOT_FOUND');
 r=await call(client,'crm_save_contact',{businessId:String(merged),name:'X'});assert.equal(r.code,'MERGED');

 // 6b. No contactar variants (owner decision 1): email, Instagram URL vs @handle, name+city, phone forms (+54 9 / 0 / 15) both ways, persons of DNC businesses.
 resetWriteRateLimit();
 const six=()=>String(100000+Math.floor(Math.random()*899999));
 const forms=(n:string)=>({intl:`+54 9 343 4${n}`,trunk:`0343 4${n}`,local:`0343 15 4${n}`});
 const nA=six(),nB=six(),nC=six(),stamp=String(Date.now()).slice(-8);
 const dncEmail=`dnc-${stamp}@negocio.example`,dncPersonEmail=`dnc-persona-${stamp}@negocio.example`,handle=`mcpwdnc${stamp}`;
 const dncFull=Number((await sql`INSERT INTO crm_accounts(nombre,ciudad,telefono,email,perfil_instagram,do_not_contact) VALUES(${`${tag} DNC completo`},'Villaguay',${forms(nA).intl},${dncEmail},${`https://www.instagram.com/${handle}/`},true) RETURNING id`)[0]!.id);
 const dncLocal=Number((await sql`INSERT INTO crm_accounts(nombre,ciudad,telefono,do_not_contact) VALUES(${`${tag} DNC quince`},'Villaguay',${forms(nB).local},true) RETURNING id`)[0]!.id);
 const dncPerson=Number((await sql`INSERT INTO crm_accounts(nombre,ciudad,do_not_contact) VALUES(${`${tag} DNC persona`},'Villaguay',true) RETURNING id`)[0]!.id);
 await sql`INSERT INTO crm_contacts(account_id,name,phone,email) VALUES(${dncPerson},'Persona DNC',${forms(nC).local},${dncPersonEmail})`;
 const isDnc=(out:Out,id:number,label:string)=>{assert.equal(out.code,'DUPLICATE_DO_NOT_CONTACT',`${label}: ${out.text}`);assert.ok(out.matches!.some(m=>m.id===String(id)&&m.doNotContact),`${label} names the No contactar business`);};
 const variants:[string,Record<string,unknown>,number][]=[
  ['business email',{email:dncEmail.toUpperCase()},dncFull],
  ['Instagram @handle vs URL',{instagram:`@${handle}`},dncFull],
  ['+54 9 vs stored 15 form',{phone:forms(nB).intl},dncLocal],
  ['15 form vs stored +54 9',{phone:forms(nA).local},dncFull],
  ['trunk 0 vs stored +54 9',{whatsapp:forms(nA).trunk},dncFull],
  ['trunk 0 vs stored 15 form',{phone:forms(nB).trunk},dncLocal],
  ['person phone in 15 form',{phone:forms(nC).intl},dncPerson],
  ['person email',{email:dncPersonEmail},dncPerson],
 ];
 for(const [label,values,id] of variants){
  const name=`${tag} Variante ${label}`;
  isDnc(await call(client,'crm_create_business',{name,rubro:'Alojamiento',...values}),id,`create ${label}`);assert.equal(await count(name),0);
  isDnc(await call(client,'crm_update_business',{businessId:uno,...values}),id,`update ${label}`);
 }
 resetWriteRateLimit();
 const unoNow=(await sql`SELECT telefono,whatsapp,email,perfil_instagram FROM crm_accounts WHERE id=${uno}`)[0]!;assert.equal(unoNow.telefono,PO);assert.equal(unoNow.whatsapp,null);assert.equal(unoNow.email,null);assert.equal(unoNow.perfil_instagram,null);
 isDnc(await call(client,'crm_update_business',{businessId:dosId,name:`${tag} No contactar`}),dnc,'update name+city');
 const personVariants:[string,Record<string,unknown>,number][]=[['15 form vs stored +54 9',{phone:forms(nA).local},dncFull],['+54 9 vs stored 15 form',{phone:forms(nB).intl},dncLocal],['trunk 0 vs stored 15 form',{phone:forms(nB).trunk},dncLocal],['person of a DNC business',{phone:forms(nC).intl},dncPerson],['business email',{email:dncEmail},dncFull],['person email',{email:dncPersonEmail},dncPerson]];
 for(const [label,values,id] of personVariants)isDnc(await call(client,'crm_save_contact',{businessId:uno,name:`Persona ${label}`,...values}),id,`contact ${label}`);
 assert.equal(Number((await sql`SELECT count(*)::int AS n FROM crm_contacts WHERE account_id=${uno} AND name LIKE 'Persona %'`)[0]!.n),0);
 // More than 10 blockers: a No contactar email outside the domain's top 10 still refuses, first call and confirmation alike.
 resetWriteRateLimit();
 const PX=phone(),bulkEmail=`dnc-bulk-${stamp}@negocio.example`;
 for(let i=0;i<11;i++)await account(`${tag} Masivo ${i}`,{telefono:PX});
 const dncBulk=Number((await sql`INSERT INTO crm_accounts(nombre,email,do_not_contact) VALUES(${`${tag} DNC masivo`},${bulkEmail},true) RETURNING id`)[0]!.id);
 const bulk={name:`${tag} Nuevo masivo`,rubro:'Alojamiento',phone:PX,email:bulkEmail};
 isDnc(await call(client,'crm_create_business',bulk),dncBulk,'DNC email beyond the top 10');
 const bulkIds=(await sql`SELECT id FROM crm_accounts WHERE nombre LIKE ${tag+' Masivo %'} ORDER BY id`).map(x=>String(x.id)).slice(0,10);
 isDnc(await call(client,'crm_create_business',{...bulk,confirmDuplicate:true,confirmedMatchIds:bulkIds}),dncBulk,'confirming the visible matches');assert.equal(await count(bulk.name),0);
 // Two concurrent creations with the same requestId create one business (advisory lock on the key).
 resetWriteRateLimit();
 const race={name:`${tag} Carrera`,rubro:'Experiencias',requestId:randomUUID()};
 const [first,second]=await Promise.all([call(client,'crm_create_business',race),call(client,'crm_create_business',race)]);
 assert.ok(first.ok&&second.ok,`${first.text} ${second.text}`);assert.deepEqual([first.created,second.created].sort(),[false,true]);assert.equal(first.business!.id,second.business!.id);assert.equal(await count(race.name),1);
 // Rate limit end to end: the 31st call in the window is refused.
 resetWriteRateLimit();
 for(let i=0;i<30;i++)assert.equal((await call(client,'crm_reassign_business',{businessId:String(reassigned),responsibleUserId:String(s2.id)})).changed,false);
 r=await call(client,'crm_reassign_business',{businessId:String(reassigned),responsibleUserId:String(s2.id)});assert.equal(r.code,'RATE_LIMITED');
 resetWriteRateLimit();

 // 7. Journal: every row the admin wrote carries via:'mcp' and the admin's name.
 const rows=await sql`SELECT action,actor_name,metadata->>'via' AS via FROM crm_commercial_journal WHERE actor_email=${admin.email}`;
 assert.ok(rows.length>=8);assert.ok(rows.every(x=>x.via==='mcp'&&x.actor_name===admin.name),'every MCP journal row is marked via mcp');
 for(const action of ['account_created','contact_created','account_classifications_changed','account_updated','contact_updated','contact_primary_changed'])assert.ok(rows.some(x=>x.action===action),`journal has ${action}`);

 // 8. Admin checks: a seller token is refused, the in-transaction check refuses a non-admin, a revoked admin gets 401 between calls.
 await assert.rejects(()=>connect('invalid-token'),'an invalid token is rejected');
 await assert.rejects(async()=>{await connect(await token(s1.id,'crm.read crm.write'));},'a seller token is rejected by access()');
 const bypass=await connect('unused',mcpRoutes({checkAccess:async()=>({userId:s1.id,scopes:['crm.read','crm.write']})}));
 r=await call(bypass,'crm_create_business',{name:`${tag} Vendedora`,rubro:'Alojamiento'});assert.equal(r.code,'PERMISSION_DENIED');assert.equal(await count(`${tag} Vendedora`),0);await bypass.close();
 await sql`UPDATE authorized_emails SET active=false WHERE email=${admin.email}`;
 await assert.rejects(()=>client.callTool({name:'crm_update_business',arguments:{businessId:uno,address:'Revocado'}}),'a revoked admin gets 401');
 await sql`UPDATE authorized_emails SET active=true WHERE email=${admin.email}`;
 // Flag off again: the tools disappear and calls are refused.
 delete process.env.CRM_MCP_WRITE_ENABLED;
 r=await call(client,'crm_update_business',{businessId:uno,address:'Apagado'});assert.equal(r.code,'MCP_WRITE_DISABLED');
 await client.close();
 console.log('MCP write tools: gating, create/update/reassign/contact, duplicates, No contactar, merged, requestId idempotency, journal via mcp and admin checks passed');
}finally{
 console.info=originalInfo;delete process.env.CRM_MCP_WRITE_ENABLED;
 await closeData();
 const ids=(await sql`SELECT id FROM crm_accounts WHERE nombre LIKE ${tag+'%'}`).map(x=>String(x.id));
 if(ids.length){
  const refs=await sql`SELECT c.conrelid::regclass::text AS tbl,a.attname AS col FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey) WHERE c.contype='f' AND c.confrelid='public.crm_accounts'::regclass AND c.conrelid<>'public.crm_accounts'::regclass`;
  await sql`DELETE FROM crm_notices WHERE account_id=ANY(${ids}::bigint[])`;
  for(let pass=0;pass<4;pass++)for(const ref of refs){try{await sql.unsafe(`DELETE FROM ${ref.tbl} WHERE ${ref.col}=ANY($1::bigint[])`,[ids]);}catch{/* retried after its dependants are gone */}}
  await sql`DELETE FROM crm_account_seller_groups g WHERE NOT EXISTS(SELECT 1 FROM crm_account_seller_group_members m WHERE m.group_id=g.id)`;
  await sql`DELETE FROM crm_accounts WHERE id=ANY(${ids}::bigint[]) AND merged_into_id IS NOT NULL`;
  await sql`DELETE FROM crm_accounts WHERE id=ANY(${ids}::bigint[])`;
 }
 for(const id of userIds){await sql`DELETE FROM crm_notices WHERE user_email=(SELECT email FROM users WHERE id=${id})`;await sql`DELETE FROM authorized_emails WHERE email=(SELECT email FROM users WHERE id=${id})`;await sql`DELETE FROM user_passwords WHERE user_id=${id}`;await sql`DELETE FROM users WHERE id=${id}`;}
 await sql.end();await db.destroy();
}

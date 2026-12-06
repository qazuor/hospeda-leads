import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {ADMIN,login} from './support/spec111';

// Spec 114 §10: WhatsApp media in the business history (material card, image copy, transcribed audio) and «Cambiar material» end to end.
// Rows are inserted with SQL on the disposable database (the app cannot create them without the userscript token) and deleted afterwards; the
// signed R2 redirect of the image copy is answered by a route mock, so no R2 is needed.
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
const stamp=randomUUID().slice(0,8);
let sql:ReturnType<typeof postgres>;
const ids={account:'',materials:[] as string[],inbound:[] as string[],media:{doc:'',image:'',audio:''}};
const titles={first:`Folleto ${stamp}`,second:`Tarifario ${stamp}`};

async function material(title:string){
 const id=randomUUID();
 await sql`INSERT INTO crm_sales_materials(id,title,kind,source,created_by_email) VALUES(${id},${title},'deliverable','file',${ADMIN.email})`;
 await sql`INSERT INTO crm_sales_material_versions(id,material_id,version,object_key,file_name,mime_type,byte_size,actor_email) VALUES(${randomUUID()},${id},1,${'materials/'+id+'/v1'},${title+'.pdf'},'application/pdf',1000,${ADMIN.email})`;
 await sql`UPDATE crm_sales_materials SET current_version=1 WHERE id=${id}`;
 ids.materials.push(id);return id;
}
async function inbound({text,at}:{text:string;at:string}){
 const id=randomUUID();
 await sql`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,match_method,from_address,received_at,text_body,status,source) VALUES(${id},'whatsapp',${'media-e2e-'+id},${ids.account},'manual','+5493440000000',${at}::timestamptz,${text},'registered','userscript')`;
 ids.inbound.push(id);return id;
}
async function media({inboundId,kind,materialId=null,copy=false,seconds=null,transcribed=false}:{inboundId:string;kind:string;materialId?:string|null;copy?:boolean;seconds?:number|null;transcribed?:boolean}){
 const id=randomUUID();
 await sql`INSERT INTO crm_message_media(id,inbound_message_id,account_id,kind,duration_seconds,transcribed,material_id,material_version,match_source,matched_at,copy_object_key,copy_mime,copy_bytes)
  VALUES(${id},${inboundId},${ids.account},${kind},${seconds},${transcribed},${materialId},${materialId?1:null},${materialId?'file_name':null},${materialId?new Date():null},${copy?'message-media/e2e-'+id+'.jpg':null},${copy?'image/jpeg':null},${copy?PNG.length:null})`;
 return id;
}

test.beforeAll(async()=>{
 sql=postgres(process.env['DATABASE_URL']!,{max:1,...(process.env['CRM_TEST_DATABASE']==='1'&&process.env['CRM_TEST_DATABASE_SOCKET']?{path:process.env['CRM_TEST_DATABASE_SOCKET']}:{})});
 const [account]=await sql<{id:string}[]>`INSERT INTO crm_accounts(nombre,status,assigned_user_email) VALUES(${'Media e2e '+stamp},'contacted',${ADMIN.email}) RETURNING id`;
 ids.account=String(account.id);
 const first=await material(titles.first);await material(titles.second);
 ids.media.doc=await media({inboundId:await inbound({text:'[documento: folleto.pdf]',at:'2026-10-08T15:03:00Z'}),kind:'document',materialId:first});
 ids.media.image=await media({inboundId:await inbound({text:'[imagen]',at:'2026-10-08T15:02:00Z'}),kind:'image',copy:true});
 ids.media.audio=await media({inboundId:await inbound({text:'Hola, quería consultar por la reserva',at:'2026-10-08T15:01:00Z'}),kind:'audio',seconds:12,transcribed:true});
});
test.afterAll(async()=>{
 if(!sql)return;
 try{
  // The media rows go with their inbound messages (ON DELETE CASCADE).
  if(ids.inbound.length)await sql`DELETE FROM crm_inbound_messages WHERE id IN ${sql(ids.inbound)}`;
  if(ids.materials.length){await sql`DELETE FROM crm_message_media WHERE material_id IN ${sql(ids.materials)}`;await sql`UPDATE crm_sales_materials SET current_version=NULL WHERE id IN ${sql(ids.materials)}`;await sql`DELETE FROM crm_sales_material_versions WHERE material_id IN ${sql(ids.materials)}`;await sql`DELETE FROM crm_sales_materials WHERE id IN ${sql(ids.materials)}`;}
  // «Cambiar material» writes a history entry for the business.
  if(ids.account)await sql`DELETE FROM crm_commercial_journal WHERE account_id=${ids.account}`;
  if(ids.account)await sql`DELETE FROM crm_accounts WHERE id=${ids.account}`;
 }finally{await sql.end();}
});

async function openHistory(page:Page){
 await page.route('**/_api/message_media/view**',route=>route.fulfill({status:200,contentType:'image/png',body:PNG}));
 await login({page});
 await page.goto('/accounts/'+ids.account);
 const history=page.getByRole('region',{name:'Historia',exact:true});
 if(!await history.isVisible()&&await page.getByRole('tab',{name:'Historia'}).count())await page.getByRole('tab',{name:'Historia'}).click();
 return history;
}

test('the history shows the material card, the image copy in the dialog and the transcribed audio label',async({page})=>{
 const history=await openHistory(page);
 const cards=history.getByTestId('message-media-card');
 // Linked material: its title, where it came from and the actions of a writer.
 const docCard=cards.filter({hasText:titles.first});
 await expect(docCard).toHaveCount(1);
 await expect(docCard.getByText('Por el nombre del archivo')).toBeVisible();
 await expect(docCard.getByRole('link',{name:'Abrir material'})).toHaveAttribute('href',/\/_api\/sales_materials\/file\?versionId=/);
 await expect(docCard.getByRole('button',{name:'Cambiar material'})).toBeVisible();
 // Image copy: a thumbnail that opens the same image larger in the shared Dialog.
 const thumb=history.getByTestId('message-media-thumb');
 await expect(thumb).toBeVisible();
 await expect.poll(()=>thumb.locator('img').evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth)).toBeGreaterThan(0);
 await thumb.click();
 const dialog=page.getByRole('dialog',{name:'Imagen del mensaje'});
 await expect(dialog.getByTestId('message-media-large')).toBeVisible();
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 // Transcribed audio: only the label, never a card.
 await expect(history.getByTestId('audio-transcript-label')).toHaveText('🎤 Audio 0:12 · transcripto');
 await expect(history.getByText('Hola, quería consultar por la reserva')).toBeVisible();
});

test('«Cambiar material» shows loading, an error with retry, then updates the card',async({page})=>{
 const history=await openHistory(page);
 const card=history.getByTestId('message-media-card').filter({hasText:titles.first});
 const changes:unknown[]=[];let failed=false,release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/_api/message_media/material',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  changes.push(route.request().postData());
  if(!failed){failed=true;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'No se pudo guardar el material.'})});}
  await gate;return route.continue();
 });
 await card.getByRole('button',{name:'Cambiar material'}).click();
 const picker=page.getByRole('dialog',{name:'Cambiar el material del mensaje'});
 // The current material is already on the message; the other one can be chosen.
 await expect(picker.getByRole('button',{name:'Agregado'})).toBeVisible();
 const target=picker.getByRole('listitem').filter({hasText:titles.second});
 await target.getByRole('button',{name:'Agregar',exact:true}).click();
 // First attempt fails: the error shows inside the open picker (not behind its overlay) and the picker stays open for the retry.
 await expect(picker.getByRole('alert')).toContainText('Podés reintentar');
 await expect(card.getByRole('alert')).toHaveCount(0);
 await expect(picker).toBeVisible();
 // Retry: the request is held to observe the loading state (double submit blocked), then released.
 await target.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(picker.getByText('Agregando el material al mensaje…')).toBeVisible();
 await expect(target.getByRole('button',{name:'Agregar',exact:true})).toBeDisabled();
 release();
 await expect(page.getByText('Material del mensaje guardado.').first()).toBeVisible();
 await expect(picker).toHaveCount(0);
 expect(changes).toHaveLength(2);
 const updated=history.getByTestId('message-media-card').filter({hasText:titles.second});
 await expect(updated).toHaveCount(1);
 await expect(updated.getByText('Elegido a mano')).toBeVisible();
 await expect(history.getByTestId('message-media-card').filter({hasText:titles.first})).toHaveCount(0);
 const [row]=await sql<{materialId:string;matchSource:string}[]>`SELECT material_id::text AS "materialId",match_source AS "matchSource" FROM crm_message_media WHERE id=${ids.media.doc}`;
 expect(row).toEqual({materialId:ids.materials[1],matchSource:'manual'});
});

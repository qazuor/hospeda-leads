import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {basePreferences} from '../../src/helpers/businessListPreferences';
import {WORK_EMPTY,recordStub,shellStub} from './support/shell';
import {useAdvancedList} from './support/businessList';

// Spec 111: the row actions of the advanced list are the «Contactar» cell (one icon per channel the business has, plus «Nota»).
// Archive and trash left the list: they live in the record «…» menu, for admins only.
for(const role of ['user','admin'] as const)test(`business contact cell and record menu respect ${role} permissions`,async({page})=>{await useAdvancedList({page});
 await page.setViewportSize({width:1280,height:844});const notes:unknown[]=[];
 await page.addInitScript(preferences=>{localStorage.setItem('hospeda-live-mode','off');localStorage.setItem('hospeda-business-list-v1-user-3',JSON.stringify({preferences,context:{page:1,scrollY:0,scrollX:0}}));},{...basePreferences(),columns:['nombre','ciudad','actions'],pins:{actions:'right'}});
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url());let data:unknown=shellStub({pathname:url.pathname})??{};
  if(url.pathname.endsWith('/auth/session'))data={user:{id:3,email:'owner@example.com',displayName:'Owner',role}};
  else if(url.pathname.endsWith('/business_list_defaults'))data={defaults:null};
  else if(url.pathname.endsWith('/settings'))data={users:[],cities:[],types:[],templates:[],subtypes:[],authorizedEmails:[],opportunityStages:[]};
  else if(url.pathname.endsWith('/saved_views'))data={views:[]};
  else if(url.pathname.endsWith('/business/notes')){notes.push(superjson.parse(route.request().postData()!));data={id:'90'};}
  else if(url.pathname.endsWith('/commercial'))data=recordStub({accountId:url.searchParams.get('accountId')??'1',nombre:'Negocio 1',assignedUserEmail:'owner@example.com'});
  else if(url.pathname.endsWith('/work'))data=WORK_EMPTY;
  else if(url.pathname.endsWith('/leads'))data={rows:[1,2].map(id=>({id:String(-id),accountId:String(id),code:'H'+id,nombre:'Negocio '+id,ciudad:'Colón',telefono:'3447 400 10'+id,whatsapp:id===1?'5493447400101':null,doNotContact:id===2,canModify:id===1||role==='admin',opportunityCount:0,contactCount:0})),total:2,page:1,pageSize:50,filters:{ciudades:[],estados:[],tipos:[],asignados:[],suscripciones:[],origenes:[],quienesCargaron:[],mediosContacto:[],creadosPor:[]}};
  await route.fulfill({status:200,contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/accounts');const first=page.getByRole('group',{name:'Contactar a Negocio 1',exact:true}),blocked=page.getByRole('group',{name:'Contactar a Negocio 2',exact:true});
 await expect(first.getByRole('link')).toHaveCount(2);
 await expect(first.getByRole('link',{name:'WhatsApp',exact:true})).toHaveAttribute('href','/accounts/1?contact=whatsapp');await expect(first.getByRole('link',{name:'Llamar',exact:true})).toHaveAttribute('href','/accounts/1?contact=call');
 await expect(first.getByRole('link',{name:'Instagram',exact:true})).toHaveCount(0);await expect(first.getByRole('link',{name:'Email',exact:true})).toHaveCount(0);
 // «No contactar» disables every channel; only an admin can still leave a note.
 await expect(blocked.getByRole('link')).toHaveCount(0);await expect(blocked.getByRole('button',{name:'Llamar',exact:true})).toBeDisabled();
 if(role==='admin')await expect(blocked.getByRole('button',{name:'Nota',exact:true})).toBeEnabled();else await expect(blocked.getByRole('button',{name:'Nota',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:/Enviar a Papelera|Archivar|Más acciones/})).toHaveCount(0);
 // «Nota» writes a note without leaving the list; the submit stays disabled until there is text.
 await first.getByRole('button',{name:'Nota',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Agregar nota',exact:true});await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Guardar nota',exact:true})).toBeDisabled();await dialog.getByRole('textbox',{name:'Nota',exact:true}).fill('Atiende a la tarde');await dialog.getByRole('button',{name:'Guardar nota',exact:true}).click();
 await expect(dialog).toHaveCount(0);await expect(page.getByText('Nota guardada',{exact:true})).toBeVisible();
 expect(notes).toEqual([expect.objectContaining({action:'create',accountId:'1',body:'Atiende a la tarde',requestKey:expect.any(String)})]);
 await page.screenshot({path:`test-results/business-row-actions-${role}.png`,animations:'disabled'});
 // Archive and trash are admin actions of the record menu.
 await page.getByRole('link',{name:'Negocio 1',exact:true}).click();await expect(page.getByRole('heading',{level:1,name:/Negocio 1/})).toBeVisible();
 await page.getByRole('button',{name:'Más acciones',exact:true}).click();const menu=page.getByRole('menu');await expect(menu).toBeVisible();
 await expect(menu.getByRole('menuitem',{name:'Archivar',exact:true})).toHaveCount(role==='admin'?1:0);await expect(menu.getByRole('menuitem',{name:'Mandar a la papelera',exact:true})).toHaveCount(role==='admin'?1:0);
 await expect(menu.getByRole('menuitem',{name:'Avisar que no existe',exact:true})).toHaveCount(role==='admin'?0:1);
});

import {test,expect,type Locator,type Page} from '@playwright/test';
import {ADMIN,SELLER,login,post} from './support/spec111';

// Owner request 2026-12-03: a channel the business has no data for is «Agregar …» for its responsible, opens the business editor on that
// field, saves through the normal path, and the button becomes the channel.

const newBusiness=async({page,nombre,owner}:{page:Page;nombre:string;owner:string}):Promise<string>=>{
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,assignedUserEmail:owner,classifications:[{tipo:'Alojamiento',subtipo:null}]}});
 return typeof out==='string'?out:String(out.id);
};
/** The field is focused and fully inside the visible part of the editor drawer. */
const expectFocusedInDrawer=async({dialog,field}:{dialog:Locator;field:Locator})=>{
 await expect(field).toBeFocused();
 await expect.poll(async()=>{const [d,f]=await Promise.all([dialog.boundingBox(),field.boundingBox()]);return !!d&&!!f&&f.y>=d.y&&f.y+f.height<=d.y+d.height;}).toBe(true);
};

test('adds a missing WhatsApp from the record and the action becomes WhatsApp; the other «Agregar …» focus their field',async({page})=>{
 await login({page});
 const nombre='Sin WhatsApp '+Date.now();
 const id=await newBusiness({page,nombre,owner:ADMIN.email});
 await page.goto('/accounts/'+id);
 await expect(page.getByRole('heading',{name:nombre})).toBeVisible();
 await expect(page.getByRole('button',{name:'WhatsApp',exact:true})).toHaveCount(0);
 const dialog=page.getByRole('dialog',{name:'Datos del negocio'});
 // «Agregar teléfono fijo» and «Agregar Instagram» (the last field of the long drawer) open on their field.
 for(const [button,label] of [['Agregar teléfono fijo','Teléfono fijo'],['Agregar Instagram','Instagram']] as const){
  await page.getByRole('button',{name:button,exact:true}).click();
  await expectFocusedInDrawer({dialog,field:dialog.getByRole('textbox',{name:label,exact:true})});
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  await expect(dialog).toBeHidden();
 }
 await page.getByRole('button',{name:'Agregar WhatsApp',exact:true}).click();
 const whatsapp=dialog.getByRole('textbox',{name:'WhatsApp',exact:true});
 await expectFocusedInDrawer({dialog,field:whatsapp});
 await whatsapp.fill('3447 '+String(Date.now()).slice(-6));
 await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect(dialog).toBeHidden();
 await expect(page.getByRole('button',{name:'WhatsApp',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Agregar WhatsApp',exact:true})).toHaveCount(0);
 // Llamar uses any phone of the business, so it opens too; Email is still missing.
 await expect(page.getByRole('button',{name:'Llamar',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Agregar email',exact:true})).toBeVisible();
});

test('a seller adds Instagram to her business from the record; a No contactar business offers no «Agregar …»',async({page,browser})=>{
 await login({page});
 const stamp=Date.now(),nombre='Sin Instagram '+stamp,dncName='Silencio '+stamp;
 const id=await newBusiness({page,nombre,owner:SELLER.email});
 const dncId=await newBusiness({page,nombre:dncName,owner:SELLER.email});
 await post({page,path:'commercial',body:{action:'dnc_record',accountId:dncId,reason:'Pidió que no lo contactemos'}});
 const seller=await browser.newPage();
 try{
  await login({page:seller,user:SELLER});
  await seller.goto('/accounts/'+id);
  await expect(seller.getByRole('heading',{name:nombre})).toBeVisible();
  await seller.getByRole('button',{name:'Agregar Instagram',exact:true}).click();
  const dialog=seller.getByRole('dialog',{name:'Datos del negocio'});
  const instagram=dialog.getByRole('textbox',{name:'Instagram',exact:true});
  await expectFocusedInDrawer({dialog,field:instagram});
  await instagram.fill('@sininstagram'+stamp);
  await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(seller.getByRole('button',{name:'Instagram',exact:true})).toBeEnabled();
  await expect(seller.getByRole('button',{name:'Agregar Instagram',exact:true})).toHaveCount(0);
  await seller.goto('/accounts/'+dncId);
  await expect(seller.getByRole('heading',{name:dncName})).toBeVisible();
  await expect(seller.getByRole('button',{name:'Instagram',exact:true})).toBeDisabled();
  await expect(seller.getByRole('button',{name:/^Agregar (WhatsApp|teléfono fijo|Instagram|email)$/})).toHaveCount(0);
 }finally{await seller.close();}
});

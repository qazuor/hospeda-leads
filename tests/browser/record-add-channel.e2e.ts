import {test,expect} from '@playwright/test';
import {ADMIN,login,post} from './support/spec111';

// Owner request 2026-12-03: a channel the business has no data for is «Agregar …» for its responsible, opens the business editor on that
// field, saves through the normal path, and the button becomes the channel.
test('adds a missing WhatsApp from the record and the action becomes WhatsApp',async({page})=>{
 await login({page});
 const nombre='Sin WhatsApp '+Date.now();
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,assignedUserEmail:ADMIN.email,classifications:[{tipo:'Alojamiento',subtipo:null}]}});
 const id=typeof out==='string'?out:String(out.id);
 await page.goto('/accounts/'+id);
 await expect(page.getByRole('heading',{name:nombre})).toBeVisible();
 await expect(page.getByRole('button',{name:'WhatsApp',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Agregar WhatsApp',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Datos del negocio'});
 const whatsapp=dialog.getByRole('textbox',{name:'WhatsApp',exact:true});
 await expect(whatsapp).toBeFocused();
 await whatsapp.fill('3447 '+String(Date.now()).slice(-6));
 await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect(dialog).toBeHidden();
 await expect(page.getByRole('button',{name:'WhatsApp',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Agregar WhatsApp',exact:true})).toHaveCount(0);
 // Llamar uses any phone of the business, so it opens too; Email is still missing.
 await expect(page.getByRole('button',{name:'Llamar',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Agregar email',exact:true})).toBeVisible();
});

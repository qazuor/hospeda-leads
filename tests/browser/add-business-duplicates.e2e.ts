import {test,expect} from '@playwright/test';
import {SELLER,createBusiness,login,post} from './support/spec111';

// Spec 111 «Agregar negocio»: the search runs first and a business with the same phone owned by someone else blocks the seller, saying
// which business it is and what matched, in any city. «Es otro negocio, pedirle al admin» sends the form to an admin (owner decision 2026-12-02).
test('adding a business that already exists is blocked and the seller can ask the admin',async({page,browser})=>{
 await login({page});
 const stamp=Date.now(),nombre='Duplicado 111 '+stamp,telefono='3447'+String(stamp).slice(-6);
 const id=await createBusiness({page,nombre,telefono});
 const seller=await browser.newPage();
 try{
  await login({page:seller,user:SELLER});
  await seller.goto('/accounts/new');
  await expect(seller.getByText('Primero buscamos si ya está cargado')).toBeVisible();
  await seller.getByPlaceholder('Ej.: Hostería del Río, 3447 421180 o @hosteriadelrio').fill(telefono);
  await expect(seller.getByRole('alert').filter({hasText:'No podés crearlo'})).toContainText(`“${nombre}” (H${id}) tiene el mismo teléfono. Si es el mismo, pedí que te lo pasen.`);
  await expect(seller.getByRole('listitem').filter({hasText:nombre})).toContainText('Mismo teléfono');
  await expect(seller.getByRole('button',{name:/^Crear /})).toBeDisabled();
  // It is another business with the same line: the seller completes the form and an admin decides.
  await seller.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true}).click();
  await expect(seller.getByRole('heading',{name:'Pedirle al admin que lo cree',exact:true})).toBeVisible();
  await expect(seller.getByRole('textbox',{name:'WhatsApp o celular',exact:true})).toHaveValue(telefono);
  await seller.getByRole('textbox',{name:'Nombre *',exact:true}).fill('Otro negocio '+stamp);
  await seller.getByRole('combobox',{name:'Ciudad *',exact:true}).fill('Colón');await seller.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Gastronomía');
  await seller.getByRole('button',{name:'Pedirle al admin',exact:true}).click();
  // Owner decision N2: «¿Por qué es otro negocio?» is optional; «Enviar» sends the request without it.
  const why=seller.getByRole('dialog',{name:'Es otro negocio',exact:true});await why.getByRole('button',{name:'Enviar',exact:true}).click();await expect(why).toHaveCount(0);
  await expect(seller.getByText('Pedido enviado al admin. Te avisamos en Inicio cuando responda.',{exact:true})).toBeVisible();
  await expect(seller.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true})).toHaveCount(0);
 }finally{await seller.close();}
});

// Owner decision «opción 4»: a phone that is only on one of the seller's own active businesses asks «¿Es otro negocio tuyo?» and «Crear igual» creates it.
test('a seller can create another business with the phone of her own business after confirming',async({page})=>{
 await login({page,user:SELLER});
 const stamp=Date.now(),nombre='Propio 111 '+stamp,telefono='3448'+String(stamp).slice(-6);
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,classifications:[{tipo:'Alojamiento',subtipo:null}],telefono}});
 const id=typeof out==='string'?out:String(out.id);
 await page.goto('/accounts/new');
 await page.getByPlaceholder('Ej.: Hostería del Río, 3447 421180 o @hosteriadelrio').fill(telefono);
 await page.getByRole('combobox',{name:'Ciudad',exact:true}).fill('Colón');
 await expect(page.getByRole('alert').filter({hasText:'Este dato ya está en tu negocio'})).toContainText(`Este dato ya está en tu negocio H${id} · ${nombre}. ¿Es otro negocio tuyo?`);
 await expect(page.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Crear igual',exact:true}).click();
 await page.getByRole('textbox',{name:'Nombre *',exact:true}).fill('Segundo propio '+stamp);
 await page.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Gastronomía');
 await page.getByRole('button',{name:'Crear negocio',exact:true}).click();
 await expect(page).toHaveURL(/\/accounts\/\d+$/);await expect(page.getByRole('heading',{level:1,name:new RegExp('Segundo propio '+stamp)})).toBeVisible();
});

// Owner decision «opción 4»: editing her business with another business's phone warns with the list and «Guardar igual» saves it.
test('a seller sees which business has the same phone and can save anyway',async({page,browser})=>{
 await login({page});
 const stamp=Date.now(),nombre='Ajeno 111 '+stamp,telefono='3449'+String(stamp).slice(-6);
 const otherId=await createBusiness({page,nombre,telefono});
 const seller=await browser.newPage();
 try{
  await login({page:seller,user:SELLER});
  const out=await post<string|{id:string}>({page:seller,path:'commercial',body:{action:'account_save',nombre:'Mío 111 '+stamp,classifications:[{tipo:'Alojamiento',subtipo:null}]}});
  const mineId=typeof out==='string'?out:String(out.id);
  await seller.goto('/accounts/'+mineId);
  await seller.getByRole('region',{name:'Datos',exact:true}).getByRole('button',{name:'Editar',exact:true}).click();
  const dialog=seller.getByRole('dialog',{name:'Datos del negocio',exact:true});await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox',{name:'Teléfono fijo',exact:true}).fill(telefono);
  await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText(`“${nombre}” (H${otherId}) tiene el mismo teléfono. Si son negocios distintos, podés guardarlo igual: un admin lo va a revisar en Duplicados.`);
  const list=dialog.getByRole('note',{name:'Negocios con el mismo dato',exact:true});
  await expect(list).toContainText(`${nombre} H${otherId}`);await expect(list).toContainText('Mismo teléfono');await expect(list).not.toContainText('admin@example.com');
  await dialog.getByRole('button',{name:'Guardar igual',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(seller.getByRole('region',{name:'Datos',exact:true})).toContainText(telefono);
 }finally{await seller.close();}
});

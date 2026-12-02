import {test,expect} from '@playwright/test';
import {SELLER,createBusiness,login} from './support/spec111';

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
  await expect(seller.getByRole('textbox',{name:'Teléfono / WhatsApp',exact:true})).toHaveValue(telefono);
  await seller.getByRole('textbox',{name:'Nombre *',exact:true}).fill('Otro negocio '+stamp);
  await seller.getByRole('combobox',{name:'Ciudad *',exact:true}).fill('Colón');await seller.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Gastronomía');
  await seller.getByRole('button',{name:'Pedirle al admin',exact:true}).click();
  // Owner decision N2: «¿Por qué es otro negocio?» is optional; «Enviar» sends the request without it.
  const why=seller.getByRole('dialog',{name:'Es otro negocio',exact:true});await why.getByRole('button',{name:'Enviar',exact:true}).click();await expect(why).toHaveCount(0);
  await expect(seller.getByText('Pedido enviado al admin. Te avisamos en Inicio cuando responda.',{exact:true})).toBeVisible();
  await expect(seller.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true})).toHaveCount(0);
 }finally{await seller.close();}
});

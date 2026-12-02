import {test,expect} from '@playwright/test';
import {SELLER,createBusiness,login} from './support/spec111';

// Spec 111 «Agregar negocio»: the search runs first and a business with the same phone owned by someone else blocks the seller.
test('adding a business that already exists is blocked',async({page,browser})=>{
 await login({page});
 const stamp=Date.now(),nombre='Duplicado 111 '+stamp,telefono='3447'+String(stamp).slice(-6);
 await createBusiness({page,nombre,telefono});
 const seller=await browser.newPage();
 try{
  await login({page:seller,user:SELLER});
  await seller.goto('/accounts/new');
  await expect(seller.getByText('Primero buscamos si ya está cargado')).toBeVisible();
  await seller.getByPlaceholder('Ej.: Hostería del Río, 3447 421180 o @hosteriadelrio').fill(telefono);
  await expect(seller.getByRole('alert').filter({hasText:'No podés crearlo'})).toContainText('mismo teléfono');
  await expect(seller.getByRole('listitem').filter({hasText:nombre})).toBeVisible();
  await expect(seller.getByRole('button',{name:/^Crear /})).toBeDisabled();
 }finally{await seller.close();}
});

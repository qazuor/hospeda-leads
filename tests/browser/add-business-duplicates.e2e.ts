import {test,expect} from '@playwright/test';
import {createBusiness,login} from './support/spec111';

// Spec 111 «Agregar negocio»: the search runs first and an exact duplicate blocks the creation.
test('adding a business that already exists is blocked',async({page})=>{
 await login({page});
 const nombre='Duplicado 111 '+Date.now();
 await createBusiness({page,nombre,telefono:'3447421180'});
 await page.goto('/accounts/new');
 await expect(page.getByText('Primero buscamos si ya está cargado')).toBeVisible();
 await page.getByPlaceholder('Ej.: Hostería del Río, 3447 421180 o @hosteriadelrio').fill(nombre);
 await expect(page.getByText('Ya existe un negocio parecido.')).toBeVisible();
 await expect(page.getByText(nombre,{exact:true}).first()).toBeVisible();
});

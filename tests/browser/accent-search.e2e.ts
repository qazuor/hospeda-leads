import {test,expect} from '@playwright/test';
import {createBusiness,login,post} from './support/spec111';

// Spec 111 «Mis negocios» (basic mode, the default): the search ignores accents and case, keeps ñ ≠ n and shows the original name.
for(const width of [1280,390])test(`free business search matches accents and preserves the original label at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});
 await login({page});
 const marker=`Búsqueda E2E ${Date.now()}`,name=`${marker} Colón Ñandú`;
 const id=await createBusiness({page,nombre:name});
 try{
  await page.goto('/accounts');
  const search=page.getByRole('textbox',{name:width<768?'Buscar negocio':'Buscar por nombre, código, teléfono o calle',exact:true});
  for(const query of [`${marker} Colon`,`${marker} COLÓN ñandu`,`${marker} Colón`]){
   const response=page.waitForResponse(r=>r.url().includes('/_api/my_businesses?')&&new URL(r.url()).searchParams.get('q')===query);
   await search.fill(query);
   expect((await response).status()).toBe(200);
   await expect(page.locator(`[data-business-id="${id}"]`)).toBeVisible();
   await expect(page.locator(`[data-business-id="${id}"]`).getByText(name,{exact:true})).toBeVisible();
   await expect(search).toHaveValue(query);
  }
  // ñ and n are different letters.
  const nandu=page.waitForResponse(r=>r.url().includes('/_api/my_businesses?')&&new URL(r.url()).searchParams.get('q')===`${marker} Nandu`);
  await search.fill(`${marker} Nandu`);await nandu;
  await expect(page.locator(`[data-business-id="${id}"]`)).toHaveCount(0);
  await search.fill(`${marker} inexistente`);
  await expect(page.locator(`[data-business-id="${id}"]`)).toHaveCount(0);
 }finally{
  await post({page,path:'commercial',body:{action:'account_archive',accountId:id,archived:true,reason:'Fin de prueba de búsqueda'}});
 }
});

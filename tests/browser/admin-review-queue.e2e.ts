import {randomUUID} from 'node:crypto';
import {test,expect} from '@playwright/test';
import {createBusiness,login,post} from './support/spec111';

// Spec 111: a sale registered by the seller waits as «Vendido · por confirmar» until the admin confirms it in «Para revisar».
test('admin confirms a pending sale and the business becomes a client',async({page})=>{
 await login({page});
 const nombre='Venta 111 '+Date.now(),accountId=await createBusiness({page,nombre});
 await post({page,path:'business/communication',body:{accountId,requestKey:randomUUID(),how:'call',outcome:'sold',next:{kind:'none'}}});
 await page.goto('/admin');
 const queue=page.getByRole('region',{name:/Para revisar/});
 const item=queue.locator('li,article').filter({hasText:nombre}).first();
 await expect(item).toBeVisible();
 await item.getByRole('button',{name:'Confirmar venta',exact:true}).click();
 await expect(item).toBeHidden();
 await page.goto('/accounts/'+accountId);
 await expect(page.getByText('Cliente',{exact:true}).first()).toBeVisible();
});

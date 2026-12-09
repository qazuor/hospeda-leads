import {test,expect,type Page} from '@playwright/test';
import {login,SELLER} from './support/spec111';

// Spec 115 §7.3: Configuración → Avisos shows the three channels and saves a «Mail» switch. Real push is not testable headless.
const KIND='Te asignan un negocio nuevo';
const settle=async(page:Page)=>{await expect(page.getByText('Guardando…')).toHaveCount(0);};

test('Configuración saves a Mail switch and CRM off disables the other channels',async({page})=>{
 await login({page,user:SELLER});
 await page.goto('/settings');
 const table=page.getByRole('table');
 for(const header of ['Cuándo','En el CRM','Notificación','Mail'])await expect(table.getByRole('columnheader',{name:header,exact:true})).toBeVisible();
 await expect(table.getByRole('cell',{name:'Resumen de las 8',exact:true})).toBeVisible();
 // No VAPID keys in CI: the device block stays hidden.
 await expect(page.getByRole('group',{name:'Notificaciones en este dispositivo'})).toHaveCount(0);

 // The Mail switch survives a reload, then goes back to where it was.
 const mail=()=>page.getByRole('switch',{name:`Mail: ${KIND}`,exact:true});
 const before=await mail().isChecked();
 await mail().click({force:true});await settle(page);
 await page.reload();
 if(before)await expect(mail()).not.toBeChecked();else await expect(mail()).toBeChecked();
 await mail().click({force:true});await settle(page);
 if(before)await expect(mail()).toBeChecked();else await expect(mail()).not.toBeChecked();

 // «En el CRM» off disables Notificación and Mail for that kind; turning it back on enables them with their saved values.
 const crm=page.getByRole('switch',{name:`En el CRM: ${KIND}`,exact:true});
 await expect(crm).toBeChecked();
 await crm.click({force:true});await settle(page);
 await expect(page.getByRole('switch',{name:new RegExp(`^Notificación: ${KIND}\\. Apagado`)})).toBeDisabled();
 await expect(page.getByRole('switch',{name:new RegExp(`^Mail: ${KIND}\\. Apagado`)})).toBeDisabled();
 await crm.click({force:true});await settle(page);
 await expect(page.getByRole('switch',{name:`Notificación: ${KIND}`,exact:true})).toBeEnabled();
 if(before)await expect(mail()).toBeChecked();else await expect(mail()).not.toBeChecked();
});

import {test,expect} from '@playwright/test';
import {useAdvancedList} from './support/businessList';
// Spec 111: «Mis negocios» is the only business table (managements are gone); it still has to fill its container and keep compact controls
// after leaving and coming back.
test('tables fill their container and compact controls retain their own height across navigation',async({page})=>{
 test.setTimeout(120000);await useAdvancedList({page});await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));await page.setViewportSize({width:1800,height:1000});
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('admin@example.com');await page.getByLabel('Contraseña',{exact:true}).fill('test-password-123');await page.getByRole('button',{name:'Ingresar',exact:true}).click();await expect(page).toHaveURL(/\/$/);
 for(const path of ['/accounts','/','/accounts']){
  await page.goto(path);if(path==='/'){await expect(page.getByRole('heading',{level:1,name:/^Hola,/})).toBeVisible();continue;}
  await expect(page.locator('[aria-busy]').first()).toHaveAttribute('aria-busy','false');await expect(page.locator('tbody tr').first().getByRole('link').first()).toBeVisible();
  const geometry=await page.locator('table').evaluate(table=>{const row=Array.from(table.querySelectorAll('tbody tr')).find(r=>r.querySelector('[role=group][aria-label^="Contactar a"] a'))!;const checkbox=row.querySelector('input[type=checkbox]')!;const control=row.querySelector('[role=group][aria-label^="Contactar a"] a')!;return {width:table.getBoundingClientRect().width,container:table.parentElement!.clientWidth,checkbox:checkbox.getBoundingClientRect().height,button:control.getBoundingClientRect().height,row:row.getBoundingClientRect().height}});
  expect(geometry.width).toBeGreaterThanOrEqual(geometry.container-1);expect(geometry.checkbox).toBeLessThanOrEqual(22);expect(geometry.button).toBeLessThanOrEqual(38);expect(geometry.button).toBeLessThan(geometry.row);
 }
 await page.screenshot({path:'test-results/table-polish-light.png',fullPage:true});
 await page.getByRole('button',{name:'Pantalla completa',exact:true}).click();await expect.poll(()=>page.locator('table').evaluate(t=>t.getBoundingClientRect().width>=t.parentElement!.clientWidth-1)).toBe(true);
});

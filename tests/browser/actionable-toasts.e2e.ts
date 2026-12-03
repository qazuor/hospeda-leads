import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {createBusiness,login} from './support/spec111';
import {WORK_EMPTY,recordStub,shellStub} from './support/shell';

// Spec 104 §3.11 on the spec 111 screens: a toast with a destination opens it, a read error offers a toast retry, and leaving a dirty editor asks first.
test('a note toast opens the saved record and navigation protects a dirty editor',async({page})=>{
 await login({page});
 const nombre='Avisos claros '+Date.now(),accountId=await createBusiness({page,nombre});
 await page.goto('/accounts?q='+encodeURIComponent(nombre));const row=page.locator(`[data-business-id="${accountId}"]`);await expect(row).toBeVisible();
 await row.getByRole('button',{name:'Nota',exact:true}).click();const note=page.getByRole('dialog',{name:'Agregar nota',exact:true});await note.getByRole('textbox',{name:'Nota',exact:true}).fill('Prefiere que lo llamen a la mañana');await note.getByRole('button',{name:'Guardar nota',exact:true}).click();await expect(note).toHaveCount(0);
 const toast=page.locator('[data-sonner-toast]').filter({hasText:'Nota guardada'});await expect(toast).toBeVisible();await toast.getByRole('button',{name:'Abrir ficha',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/accounts/${accountId}$`));await expect(page.getByRole('heading',{level:1,name:new RegExp(nombre)})).toBeVisible();await expect(page.getByText('Prefiere que lo llamen a la mañana',{exact:true})).toBeVisible();
 // A dirty «Editar» dialog survives Escape on the prompt and only leaves after «Descartar cambios y salir».
 await page.getByRole('region',{name:'Datos',exact:true}).getByRole('button',{name:'Editar',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Datos del negocio',exact:true});await expect(dialog).toBeVisible();
 const field=dialog.getByRole('textbox',{name:'Nombre del negocio',exact:true});await field.fill(nombre+' editado');
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('crm:navigate',{detail:'/accounts'})));await expect(page.getByRole('heading',{name:'Tenés cambios sin guardar',exact:true})).toBeVisible();
 const prompt=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Tenés cambios sin guardar',exact:true})});await prompt.getByRole('button',{name:'Descartar cambios y salir',exact:true}).focus();await page.keyboard.press('Tab');await expect.poll(()=>prompt.evaluate(element=>element.contains(document.activeElement))).toBe(true);
 await page.keyboard.press('Escape');await expect(prompt).toHaveCount(0);await expect(field).toHaveValue(nombre+' editado');await expect(page).toHaveURL(new RegExp(`/accounts/${accountId}$`));
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('crm:navigate',{detail:'/accounts'})));await page.getByRole('button',{name:'Descartar cambios y salir',exact:true}).click();await expect(page).toHaveURL(/accounts$/);await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a read error offers a retry and keeps the business route',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));
 let fail=true,reads=0;
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  if(path.endsWith('/commercial')){reads++;await route.fulfill({status:fail?500:200,contentType:'application/json',body:superjson.stringify(fail?{error:'Lectura temporalmente no disponible'}:recordStub({accountId:'1',nombre:'Negocio recuperado',assignedUserEmail:'admin@example.com'}))});return;}
  const user={id:1,email:'admin@example.com',displayName:'Admin',role:'admin' as const};
  await route.fulfill({contentType:'application/json',body:superjson.stringify(path.endsWith('/auth/session')?{user}:path.endsWith('/work')?WORK_EMPTY:shellStub({pathname:path,user})??{})});
 });
 await page.goto('/accounts/1');await expect(page.getByRole('main').getByRole('alert')).toContainText('Lectura temporalmente no disponible');await expect(page.getByRole('button',{name:'Reintentar negocio',exact:true})).toBeVisible();
 const toast=page.locator('[data-sonner-toast]').filter({hasText:'Lectura temporalmente no disponible'});fail=false;const before=reads;await toast.getByRole('button',{name:'Reintentar',exact:true}).click();
 await expect(page.getByRole('heading',{level:1,name:/Negocio recuperado/})).toBeVisible();expect(reads).toBeGreaterThan(before);await expect(page).toHaveURL(/accounts\/1$/);
});

// A success toast without an action leaves on its own in about 4 s (Sonner pauses while the pointer is over it, so the pointer moves away).
test('a plain success toast leaves on its own',async({page})=>{
 await login({page});const nombre='Toast simple '+Date.now();
 await page.goto('/accounts/new');await page.getByRole('textbox',{name:'Nombre, teléfono o Instagram',exact:true}).fill(nombre);
 await page.getByRole('combobox',{name:'Ciudad',exact:true}).fill('Colón');await page.keyboard.press('Escape');
 const createNew=page.getByRole('button',{name:/^Crear /});await expect(createNew).toBeEnabled();await createNew.click();
 await page.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Experiencias');await page.getByRole('button',{name:'Crear negocio',exact:true}).click();
 const toast=page.locator('[data-sonner-toast]').filter({hasText:'Negocio creado'});await expect(toast).toBeVisible();const shown=Date.now();await page.mouse.move(4,4);
 await expect(toast.getByRole('button')).toHaveCount(0);await expect(toast).toHaveCount(0,{timeout:6000});expect(Date.now()-shown).toBeLessThan(6000);
});

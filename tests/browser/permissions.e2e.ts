import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {WORK_EMPTY,recordStub,shellStub} from './support/shell';

// Spec 111: a seller who opens a colleague's business reads it but gets no editing controls, and the admin screens stay closed.
test('seller can read a colleague business without editing or administrative controls',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));await page.setViewportSize({width:1280,height:900});
 const user={id:3,email:'viewer@example.com',displayName:'Viewer',role:'user'} as const;
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  const data=path.endsWith('/auth/session')?{user}:path.endsWith('/commercial')?recordStub({accountId:'101',nombre:'Negocio compartido',assignedUserEmail:'owner@example.com',canModify:false}):path.endsWith('/work')?WORK_EMPTY:shellStub({pathname:path,user})??{};
  await route.fulfill({status:200,contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/accounts/101');
 await expect(page.getByRole('heading',{level:1,name:/Negocio compartido/})).toBeVisible();
 await expect(page.getByRole('region',{name:'Datos',exact:true}).getByRole('button',{name:'Editar',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Marcar como verificado',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Más acciones',exact:true}).click();const menu=page.getByRole('menu');
 for(const name of ['Archivar','Mandar a la papelera','Avisar que no existe'])await expect(menu.getByRole('menuitem',{name,exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
 // Sellers get no «Administración» entry.
 const nav=page.getByRole('navigation',{name:'Navegación principal'});for(const name of ['Inicio','Mis negocios','Mis tareas','Bandeja','Material','Ayuda'])await expect(nav.getByRole('link',{name,exact:true})).toBeVisible();
 await expect(nav.getByRole('link',{name:/^Administración/})).toHaveCount(0);
 for(const path of ['/archived','/admin/settings','/history','/trash','/analytics','/admin']){
  await page.goto(path);
  await expect(page.getByRole('heading',{name:'Acceso denegado',exact:true})).toBeVisible();
 }
});

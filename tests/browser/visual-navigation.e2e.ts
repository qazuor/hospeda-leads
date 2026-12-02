import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import superjson from 'superjson';
import {shellStub} from './support/shell';

// Spec 111 §Navegación: desktop sidebar (Inicio · Mis negocios · Mis tareas · Bandeja, tools, Ayuda · Configuración, Administración for admins)
// and a mobile bottom bar (Inicio · Negocios · Tareas · Bandeja · Más) whose «Más» page lists the rest.
const mock=async({page,user}:{page:Page;user:{id:number;email:string;displayName:string;role:'admin'|'user'}})=>{
 await page.route('https://fonts.googleapis.com/**',route=>route.abort());
 await page.route('**/_api/**',route=>{const path=new URL(route.request().url()).pathname;return route.fulfill({status:200,contentType:'application/json',body:superjson.stringify(shellStub({pathname:path,user})??{user})});});
};
const ADMIN={id:3,email:'admin@example.com',displayName:'Admin Test',role:'admin'} as const;

for(const width of [320,390,1024,1280])test(`app shell navigation and guide remain usable at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));await mock({page,user:ADMIN});
 for(const dark of [false,true]){
  await page.goto('/guide');await page.evaluate(dark=>localStorage.setItem('hospeda-theme-mode',dark?'dark':'light'),dark);await page.reload();
  await expect(page.getByRole('heading',{name:'Usar Hospeda, paso a paso',exact:true})).toBeVisible();await expect(page).toHaveTitle('Ayuda · Hospeda CRM');await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if(width<768){
   const bottom=page.getByRole('navigation',{name:'Navegación inferior'});await expect(bottom).toBeVisible();
   for(const name of ['Inicio','Negocios','Tareas','Bandeja','Más'])await expect(bottom.getByRole('link',{name,exact:true})).toBeInViewport({ratio:1});
   // Every item, «Más» included, sits on one row.
   expect(new Set(await bottom.locator(':scope > a, :scope > button').evaluateAll(items=>items.map(item=>Math.round(item.getBoundingClientRect().top)))).size).toBe(1);
   await expect(bottom.getByRole('link',{name:'Más',exact:true})).toHaveAttribute('aria-current','page');
   await page.screenshot({path:`test-results/mobile-shell-${width}-${dark?'dark':'light'}.png`,animations:'disabled'});
   await bottom.getByRole('link',{name:'Más',exact:true}).click();await expect(page).toHaveURL(/\/more$/);const more=page.getByRole('navigation',{name:'Más secciones'});
   for(const name of ['Material','Ganancias','Mis estadísticas','Ayuda','Configuración','Administración'])await expect(more.getByRole('link',{name:new RegExp('^'+name)})).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }else{
   const nav=page.getByRole('navigation',{name:'Navegación principal'});
   for(const name of ['Inicio','Mis negocios','Mis tareas','Bandeja','Material','Ganancias','Mis estadísticas','Ayuda','Configuración','Administración'])await expect(nav.getByRole('link',{name,exact:true})).toBeVisible();
   await expect(nav.getByRole('link',{name:'Ayuda',exact:true})).toHaveAttribute('aria-current','page');await expect(nav.getByRole('link',{name:'Gestiones',exact:true})).toHaveCount(0);
   await page.screenshot({path:`test-results/visual-navigation-${width}-${dark?'dark':'light'}.png`,fullPage:true});
  }
 }
});

test('mobile Más keeps administrative destinations hidden for sellers',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));await mock({page,user:{id:4,email:'seller@example.com',displayName:'Vendedor',role:'user'}});
 await page.goto('/more');const more=page.getByRole('navigation',{name:'Más secciones'});
 for(const name of ['Material','Ganancias','Mis estadísticas','Ayuda','Configuración'])await expect(more.getByRole('link',{name:new RegExp('^'+name)})).toBeVisible();
 await expect(more.getByRole('link',{name:/^Administración/})).toHaveCount(0);await expect(page.getByRole('region',{name:'Tu cuenta'})).toContainText('Vendedor');
 await expect(page.getByRole('button',{name:'Cerrar sesión',exact:true})).toBeVisible();
});

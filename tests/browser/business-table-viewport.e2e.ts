import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {basePreferences} from '../../src/helpers/businessListPreferences';
import {WORK_EMPTY,shellStub} from './support/shell';
import {useAdvancedList} from './support/businessList';

// Smoke 2: the advanced table ends at the viewport bottom and scrolls inside, with a sticky header and its horizontal scrollbar always on screen.
for(const [width,height] of [[1440,900],[1440,1100]] as const)test(`the advanced table fills the viewport and scrolls inside at ${width}x${height}`,async({page})=>{
 await useAdvancedList({page});
 await page.setViewportSize({width,height});
 const rows=Array.from({length:40},(_,index)=>({id:String(-(index+1)),accountId:String(index+1),code:'H'+(index+1),nombre:'Negocio '+(index+1),ciudad:'Colón',businessStatus:index%2?'sold_pending':'new',assignedUserEmail:'owner@example.com',tipo:'Alojamientos',subtipo:null,accountTipos:['Alojamientos'],accountSubtipos:[],telefono:'+54 3447 400'+String(index).padStart(3,'0'),whatsapp:'5493447000000',perfilInstagram:'negocio'+index,email:'n'+index+'@example.com',canModify:true,fechaUltimoContacto:null,fechaProximaAccion:null}));
 await page.addInitScript(preferences=>{localStorage.setItem('hospeda-live-mode','off');localStorage.setItem('hospeda-business-list-v1-user-3',JSON.stringify({preferences,context:{page:1,scrollY:0,scrollX:0}}));},{...basePreferences(),presentation:'table'});
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url());let data:unknown=shellStub({pathname:url.pathname})??{};
  if(url.pathname.endsWith('/auth/session'))data={user:{id:3,email:'owner@example.com',displayName:'Owner',role:'user'}};
  else if(url.pathname.endsWith('/business_list_defaults'))data={defaults:null};
  else if(url.pathname.endsWith('/saved_views'))data={views:[]};
  else if(url.pathname.endsWith('/settings'))data={users:[{id:3,email:'owner@example.com',displayName:'Owner',role:'user'}],cities:[{id:'1',name:'Colón'}],types:['Alojamientos'],subtypes:[]};
  else if(url.pathname.endsWith('/leads'))data={rows,total:rows.length,page:1,pageSize:50,filters:{ciudades:[],estados:[],tipos:[],asignados:[],suscripciones:[],origenes:[],quienesCargaron:[],mediosContacto:[],creadosPor:[]}};
  else if(url.pathname.endsWith('/work'))data=WORK_EMPTY;
  await route.fulfill({status:200,contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/accounts');
 const table=page.locator('tbody tr[data-business-id="1"]').locator('xpath=ancestor::table/..');await expect(table).toBeVisible();
 // The measured height lands once the layout settles; then the table bottom sits at the viewport bottom minus the page padding.
 await expect.poll(async()=>table.evaluate(element=>(element as HTMLElement).style.getPropertyValue('--viewport-fill-height'))).not.toBe('');
 const fit=await table.evaluate(element=>({bottom:element.getBoundingClientRect().bottom,inner:element.scrollHeight>element.clientHeight,horizontal:element.scrollWidth>element.clientWidth,page:document.documentElement.scrollHeight,viewport:window.innerHeight}));
 expect(fit.inner).toBe(true);
 // Review of ac1001ca: at these desktop sizes the fill must fit, so the bottom edge is always asserted (no page scroll, bottom on screen).
 expect(fit.page).toBeLessThanOrEqual(fit.viewport+1);expect(fit.bottom).toBeLessThanOrEqual(fit.viewport);expect(fit.viewport-fit.bottom).toBeLessThan(64);
 // Scrolling the rows keeps the header row stuck to the top of the table.
 const header=table.locator('thead th').nth(1),before=(await header.boundingBox())!.y;
 await table.evaluate(element=>{element.scrollTop=400;});
 await expect.poll(async()=>table.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
 expect(Math.abs((await header.boundingBox())!.y-before)).toBeLessThan(1);
 // «Estado del negocio» wraps instead of truncating.
 const label=table.locator('thead th').nth(2).locator('[class*="headerLabel"]');
 await expect(label).toHaveText('Estado del negocio');
 expect(await label.evaluate(element=>element.scrollWidth<=element.clientWidth+1&&element.scrollHeight<=element.clientHeight+1)).toBe(true);
 if(fit.horizontal){
  // At the far right the last regular column ends where the sticky «Contactar» column starts: nothing hides under it.
  await table.evaluate(element=>{element.scrollLeft=element.scrollWidth;});
  const cells=table.locator('thead th'),count=await cells.count();
  const last=(await cells.nth(count-2).boundingBox())!,actions=(await cells.nth(count-1).boundingBox())!;
  expect(last.x+last.width).toBeLessThanOrEqual(actions.x+1);
 }
});

/** Same stubbed advanced table as above, at the given size. */
async function stubbedTable({page,width,height}:{page:import('@playwright/test').Page;width:number;height:number}){
 await useAdvancedList({page});
 await page.setViewportSize({width,height});
 const rows=Array.from({length:40},(_,index)=>({id:String(-(index+1)),accountId:String(index+1),code:'H'+(index+1),nombre:'Negocio '+(index+1),ciudad:'Colón',businessStatus:index%2?'sold_pending':'new',assignedUserEmail:'owner@example.com',tipo:'Alojamientos',subtipo:null,accountTipos:['Alojamientos'],accountSubtipos:[],telefono:'+54 3447 400'+String(index).padStart(3,'0'),whatsapp:'5493447000000',perfilInstagram:'negocio'+index,email:'n'+index+'@example.com',canModify:true,fechaUltimoContacto:null,fechaProximaAccion:null}));
 await page.addInitScript(preferences=>{localStorage.setItem('hospeda-live-mode','off');localStorage.setItem('hospeda-business-list-v1-user-3',JSON.stringify({preferences,context:{page:1,scrollY:0,scrollX:0}}));},{...basePreferences(),presentation:'table'});
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url());let data:unknown=shellStub({pathname:url.pathname})??{};
  if(url.pathname.endsWith('/auth/session'))data={user:{id:3,email:'owner@example.com',displayName:'Owner',role:'user'}};
  else if(url.pathname.endsWith('/business_list_defaults'))data={defaults:null};
  else if(url.pathname.endsWith('/saved_views'))data={views:[]};
  else if(url.pathname.endsWith('/settings'))data={users:[{id:3,email:'owner@example.com',displayName:'Owner',role:'user'}],cities:[{id:'1',name:'Colón'}],types:['Alojamientos'],subtypes:[]};
  else if(url.pathname.endsWith('/leads'))data={rows,total:rows.length,page:1,pageSize:50,filters:{ciudades:[],estados:[],tipos:[],asignados:[],suscripciones:[],origenes:[],quienesCargaron:[],mediosContacto:[],creadosPor:[]}};
  else if(url.pathname.endsWith('/work'))data=WORK_EMPTY;
  await route.fulfill({status:200,contentType:'application/json',body:superjson.stringify(data)});
 });
}

// Smoke 3 M3: the row scroll inside the advanced table survives opening a record and coming back, by browser Back and by the menu.
test('the advanced table keeps its scroll after visiting a record',async({page})=>{
 await stubbedTable({page,width:1440,height:900});
 // The record answers «not yours» so the stubbed shell renders its no-access screen (with the in-app «volver» link) instead of a record.
 await page.route('**/_api/commercial**',route=>route.fulfill({status:403,contentType:'application/json',body:superjson.stringify({error:'Este negocio lo tiene otro vendedor.',code:'BUSINESS_OTHER_SELLER',requestKind:'reassignment',accountId:'20'})}));
 await page.goto('/accounts');
 const table=()=>page.locator('tbody tr[data-business-id="1"]').locator('xpath=ancestor::table/..');
 await expect(table()).toBeVisible();
 await expect.poll(async()=>table().evaluate(element=>(element as HTMLElement).style.getPropertyValue('--viewport-fill-height'))).not.toBe('');
 await table().evaluate(element=>{element.scrollTop=400;});
 await expect.poll(async()=>table().evaluate(element=>element.scrollTop)).toBeGreaterThan(390);
 await page.locator('tbody tr[data-business-id="20"] a[data-business-open]').first().click();
 await expect(page).toHaveURL(/\/accounts\/20$/);
 await page.goBack();
 await expect(page).toHaveURL(/\/accounts$/);
 await expect.poll(async()=>table().evaluate(element=>element.scrollTop),{timeout:5000}).toBeGreaterThan(350);
 await page.locator('tbody tr[data-business-id="20"] a[data-business-open]').first().click();
 await expect(page).toHaveURL(/\/accounts\/20$/);
await page.locator('main a[href^="/accounts"]:not([href*="/accounts/"])').first().click();
 await expect(page).toHaveURL(/\/accounts$/);
 await expect.poll(async()=>table().evaluate(element=>element.scrollTop),{timeout:5000}).toBeGreaterThan(350);
});

// Smoke 3 m10: at 1024x700 the saved views fold behind a toggle, filters stay, so the table starts above the fold.
test('the advanced table starts above the fold at 1024x700',async({page})=>{
 await stubbedTable({page,width:1024,height:700});
 await page.goto('/accounts');
 const table=page.locator('tbody tr[data-business-id="1"]').locator('xpath=ancestor::table/..');
 await expect(table).toBeVisible();
 const toggle=page.getByRole('button',{name:/^Vistas/,exact:false});
 await expect(toggle).toHaveAttribute('aria-expanded','false');
 expect((await table.boundingBox())!.y).toBeLessThan(700-200);
 // Filters and their applied badges stay visible; the table still ends on screen (its horizontal scrollbar included).
 await expect(page.getByLabel('Filtros aplicados',{exact:true})).toBeVisible();
 await expect.poll(async()=>table.evaluate(element=>(element as HTMLElement).style.getPropertyValue('--viewport-fill-height'))).not.toBe('');
 {const box=(await table.boundingBox())!;expect(box.y+box.height).toBeLessThanOrEqual(700);}
 await toggle.click();
 await expect(page.getByRole('button',{name:'Ocultar vistas'})).toHaveAttribute('aria-expanded','true');
});


// Review of bc0f83ee: with the views folded at 1024, selecting a row still shows the bulk actions.
test('the bulk bar shows at 1024 while the views are folded',async({page})=>{
 await stubbedTable({page,width:1024,height:700});
 await page.goto('/accounts');
 await expect(page.getByRole('button',{name:/^Vistas/,exact:false})).toHaveAttribute('aria-expanded','false');
 await page.getByRole('checkbox',{name:'Seleccionar Negocio 1',exact:true}).first().check({force:true});
 await expect(page.getByRole('region',{name:'Modificar negocios seleccionados'})).toBeVisible();
});

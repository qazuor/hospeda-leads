import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {WORK_EMPTY,recordStub,shellStub} from './support/shell';

// Spec 111 §Ficha: «Historia» is one timeline (newest first) with Todo / Mensajes / Contactos / Notas and «Ver más» by cursor.
for(const width of [1280,390])test(`business history pages and filters the timeline at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.route('https://fonts.googleapis.com/**',route=>route.abort());await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));
 const user={id:1,email:'admin@example.com',displayName:'Admin',role:'admin'} as const,at=new Date('2026-10-08T15:00:00Z');
 const first=[{id:'c1',at,kind:'communication',how:'whatsapp',outcome:'interested',note:'Pidió una propuesta',actorName:'Admin',byAdmin:false},{id:'n1',at,kind:'note',noteId:'1',body:'Atiende a la tarde',authorName:'Admin',byAdmin:false,canDelete:true}];
 const timeline:{filter:string|null;cursor:string|null}[]=[];
 await page.route('**/_api/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname;let data:unknown;
  if(path.endsWith('/business/timeline')){const filter=url.searchParams.get('filter'),cursor=url.searchParams.get('cursor');timeline.push({filter,cursor});
   data=filter==='notes'?{items:[first[1]],nextCursor:null}:cursor?{items:[{id:'n2',at:new Date('2026-09-01T12:00:00Z'),kind:'note',noteId:'2',body:'Nota más vieja',authorName:'Admin',byAdmin:false,canDelete:true}],nextCursor:null}:{items:first,nextCursor:'page-2'};}
  else data=path.endsWith('/auth/session')?{user}:path.endsWith('/commercial')?recordStub({accountId:'1',nombre:'Negocio de prueba',assignedUserEmail:user.email}):path.endsWith('/work')?WORK_EMPTY:shellStub({pathname:path,user})??{};
  await route.fulfill({contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/accounts/1');const history=page.getByRole('region',{name:'Historia',exact:true});
 if(!await history.isVisible()&&await page.getByRole('tab',{name:'Historia'}).count())await page.getByRole('tab',{name:'Historia'}).click();
 await expect(history.getByText('Pidió una propuesta')).toBeVisible();await expect(history.getByText('Atiende a la tarde',{exact:true})).toBeVisible();
 await expect(history.getByText('Nota más vieja',{exact:true})).toHaveCount(0);
 await history.getByRole('button',{name:'Ver más',exact:true}).click();await expect(history.getByText('Nota más vieja',{exact:true})).toBeVisible();
 expect(timeline.some(call=>call.cursor==='page-2')).toBe(true);await expect(history.getByRole('button',{name:'Ver más',exact:true})).toHaveCount(0);
 const filters=history.getByRole('group',{name:'Filtrar la historia',exact:true});await expect(filters.getByRole('button',{name:'Todo',exact:true})).toHaveAttribute('aria-pressed','true');
 await filters.getByRole('button',{name:'Notas',exact:true}).click();await expect(filters.getByRole('button',{name:'Notas',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>timeline.at(-1)?.filter).toBe('notes');await expect(history.getByText('Pidió una propuesta')).toHaveCount(0);await expect(history.getByText('Atiende a la tarde',{exact:true})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:`test-results/commercial-history-${width}.png`,fullPage:true,animations:'disabled'});
});

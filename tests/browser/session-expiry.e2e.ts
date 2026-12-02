import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {createBusiness,login} from './support/spec111';

// Spec 111: the draft lives in «Nueva tarea» of «Mis tareas» (the Hoy editor is gone); the re-login dialog keeps it.
test('an expired session re-logs in from a dialog and keeps the unsaved draft',async({page})=>{
 test.setTimeout(120000);
 await login({page});
 const name='Sesión E2E '+Date.now();const title='Llamar después del vencimiento '+Date.now();
 const accountId=await createBusiness({page,nombre:name});
 await page.goto('/tasks');await page.getByRole('button',{name:'Nueva tarea',exact:true}).first().click();const editor=page.getByRole('dialog',{name:'Nueva tarea'});
 await editor.getByRole('textbox',{name:'¿Qué hay que hacer?',exact:true}).fill(title);
 await editor.getByRole('textbox',{name:'Buscar negocio',exact:true}).fill(name);await editor.getByRole('option',{name:new RegExp(name)}).click();await expect(editor.getByText('H'+accountId,{exact:true})).toBeVisible();
 // The session ends while the seller is typing: the save answers 401 (once; later saves reach the server).
 let saves=0;await page.route(url=>url.pathname==='/_api/work',async route=>{if(route.request().method()!=='POST')return route.fallback();saves++;if(saves===1)return route.fulfill({status:401,contentType:'application/json',body:superjson.stringify({error:'Tu sesión venció. Volvé a ingresar.'})});return route.fallback();});
 await editor.getByRole('button',{name:'Crear tarea',exact:true}).click();
 const relogin=page.getByRole('dialog').filter({hasText:'Tu sesión venció. Ingresá de nuevo para seguir; lo que escribiste se conserva.'});
 await expect(relogin).toHaveCount(1);await expect(page).toHaveURL(/\/tasks$/);expect(saves).toBe(1);
 await expect(relogin.getByLabel('Email',{exact:true})).toHaveValue('admin@example.com');
 await page.keyboard.press('Escape');await expect(relogin).toHaveCount(1);
 await relogin.getByLabel('Contraseña',{exact:true}).fill('test-password-123');await relogin.getByRole('button',{name:'Ingresar',exact:true}).click();
 await expect(relogin).toHaveCount(0);await expect(page).toHaveURL(/\/tasks$/);
 // Same page, same editor, nothing lost; the seller saves again on purpose (no automatic repeat).
 expect(saves).toBe(1);await expect(editor).toHaveCount(1);
 await expect(editor.getByRole('textbox',{name:'¿Qué hay que hacer?',exact:true})).toHaveValue(title);await expect(editor.getByText('H'+accountId,{exact:true})).toBeVisible();
 await editor.getByRole('button',{name:/^(Crear tarea|Reintentar)$/}).click();await expect(editor).toHaveCount(0);expect(saves).toBe(2);await expect(page.getByRole('main').getByText(title,{exact:true})).toBeVisible();
});

test('re-login with another account discards the draft with a full reload',async({page})=>{
 test.setTimeout(120000);
 await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('admin@example.com');await page.getByLabel('Contraseña',{exact:true}).fill('test-password-123');await page.getByRole('button',{name:'Ingresar',exact:true}).click();await expect(page).toHaveURL(/\/$/);
 await page.goto('/tasks');await page.getByRole('button',{name:'Nueva tarea',exact:true}).first().click();const editor=page.getByRole('dialog',{name:'Nueva tarea'});
 const draft='Borrador de la cuenta anterior '+Date.now();await editor.getByRole('textbox',{name:'¿Qué hay que hacer?',exact:true}).fill(draft);
 await page.evaluate(()=>{(window as unknown as {previousPage:boolean}).previousPage=true;});
 // Same signal apiClient emits on any 401.
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('crm:session-expired')));
 const relogin=page.getByRole('dialog').filter({hasText:'Si ingresás con otra cuenta, lo que escribiste se descarta.'});await expect(relogin).toHaveCount(1);
 // The server answers for a different account (mocked): this browser now belongs to someone else.
 await page.route(url=>url.pathname==='/_api/auth/login_with_password',route=>route.fulfill({status:200,contentType:'application/json',body:superjson.stringify({user:{id:987654,email:'otra@example.com',displayName:'Otra',fullName:null,avatarUrl:null,role:'user'}})}));
 await relogin.getByLabel('Email',{exact:true}).fill('otra@example.com');await relogin.getByLabel('Contraseña',{exact:true}).fill('otra-password');
 const prompts:string[]=[];page.on('dialog',dialog=>{prompts.push(dialog.type());void dialog.accept();});
 const reloaded=page.waitForEvent('load');await relogin.getByRole('button',{name:'Ingresar',exact:true}).click();await reloaded;
 // Full reload (the dirty editor's beforeunload prompt must not block it): no JS state and no draft from the previous account.
 expect(prompts).toEqual([]);expect(await page.evaluate(()=>(window as unknown as {previousPage?:boolean}).previousPage??false)).toBe(false);
 await expect(page.getByText(draft)).toHaveCount(0);await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a first visit without a session goes to the login page, with Spanish copy',async({page})=>{
 await page.goto('/tasks');await expect(page).toHaveURL(/\/login\?next=%2Ftasks$/);await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByLabel('Email',{exact:true})).toHaveAttribute('placeholder','tu@email.com');
 await page.getByLabel('Email',{exact:true}).fill('admin@example.com');await page.getByRole('button',{name:'Ingresar',exact:true}).click();await expect(page.getByText('Ingresá tu contraseña.',{exact:true})).toBeVisible();
});

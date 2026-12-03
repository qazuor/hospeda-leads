import {test,expect} from '@playwright/test';
import {ADMIN,createBusiness,login,post} from './support/spec111';

// Spec 111 seller path: Inicio → Mis negocios → Ficha → «Registrar comunicación» → the status follows what happened.
test('seller registers a communication from the business record and the status follows',async({page})=>{
 await login({page});
 const nombre='Recorrido 111 '+Date.now();
 await createBusiness({page,nombre});
 await page.goto('/');
 await expect(page.getByRole('heading',{level:1,name:/^Hola,/})).toBeVisible();
 await page.getByRole('link',{name:'Mis negocios',exact:true}).first().click();
 await page.getByRole('textbox',{name:'Buscar por nombre, código, teléfono o calle'}).fill(nombre);
 await page.getByText(nombre,{exact:true}).first().click();
 await expect(page.getByRole('heading',{name:nombre})).toBeVisible();
 await page.getByRole('button',{name:'Registrar comunicación',exact:true}).first().click();
 const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'WhatsApp',exact:true}).click();
 await dialog.getByRole('button',{name:'Le interesa',exact:true}).click();
 await dialog.getByRole('button',{name:/^Mañana/}).click();
 await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(dialog).toBeHidden();
 await expect(page.getByText('Interesado',{exact:true}).first()).toBeVisible();
});

// Owner decision N16: «¿Cómo fue?» offers Instagram; on a business with Instagram and no phone it starts selected, and Historia says so.
test('an Instagram-only business starts with Instagram and the history names it',async({page})=>{
 await login({page});
 const nombre='Solo Instagram '+Date.now();
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,assignedUserEmail:ADMIN.email,classifications:[{tipo:'Alojamiento',subtipo:null}],perfilInstagram:'@soloig'+Date.now()}});
 const id=typeof out==='string'?out:String(out.id);
 await page.goto('/accounts/'+id);
 await expect(page.getByRole('heading',{name:nombre})).toBeVisible();
 await page.getByRole('button',{name:'Registrar comunicación',exact:true}).first().click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByRole('button',{name:'Instagram',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(dialog.getByRole('button',{name:'Otro',exact:true})).toHaveAttribute('aria-pressed','false');
 await dialog.getByRole('button',{name:'Hablamos',exact:true}).click();
 await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(dialog).toBeHidden();
 await expect(page.getByText('Hablaron por Instagram',{exact:true}).first()).toBeVisible();
});

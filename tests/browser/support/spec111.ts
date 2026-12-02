import {expect,type Page} from '@playwright/test';
import superjson from 'superjson';

/** Synthetic admin of `db:seed:test`. */
export const ADMIN={email:'admin@example.com',password:'test-password-123'} as const;
/** Synthetic seller of `db:seed:test`. */
export const SELLER={email:'seller@example.com',password:'test-password-123'} as const;

/** Logs in through the form (admin by default) and waits to leave the login page. */
export async function login({page,user=ADMIN}:{page:Page;user?:{email:string;password:string}}):Promise<void> {
 await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));
 await page.goto('/login');
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByLabel('Contraseña',{exact:true}).fill(user.password);
 await page.getByRole('button',{name:'Ingresar',exact:true}).click();
 await expect(page).not.toHaveURL(/\/login/);
}

/** POSTs a SuperJSON body from the logged-in page and returns the parsed response; fails the test on a non-2xx status. */
export async function post<T=unknown>({page,path,body}:{page:Page;path:string;body:unknown}):Promise<T> {
 const result=await page.evaluate(async({path,raw})=>{const r=await fetch('/_api/'+path,{method:'POST',body:raw,headers:{'Content-Type':'application/json'}});return {status:r.status,text:await r.text()};},{path,raw:superjson.stringify(body)});
 expect(result.status,result.text).toBeLessThan(300);
 return superjson.parse<T>(result.text);
}

/** Creates a business assigned to the admin with a rubro (required since spec 111) and returns its id. */
export async function createBusiness({page,nombre,telefono,ciudad,tipo='Alojamiento'}:{page:Page;nombre:string;telefono?:string;ciudad?:string;tipo?:string}):Promise<string> {
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,assignedUserEmail:ADMIN.email,classifications:[{tipo,subtipo:null}],...(telefono?{telefono}:{}),...(ciudad?{ciudad}:{})}});
 return typeof out==='string'?out:String(out.id);
}

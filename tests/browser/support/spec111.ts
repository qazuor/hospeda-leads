import {expect,type Page} from '@playwright/test';
import superjson from 'superjson';

/** Synthetic admin of `db:seed:test`. */
export const ADMIN={email:'admin@example.com',password:'test-password-123'} as const;

/** Logs in through the form and waits for «Inicio». */
export async function login({page}:{page:Page}):Promise<void> {
 await page.addInitScript(()=>localStorage.setItem('hospeda-live-mode','off'));
 await page.goto('/login');
 await page.getByLabel('Email',{exact:true}).fill(ADMIN.email);
 await page.getByLabel('Contraseña',{exact:true}).fill(ADMIN.password);
 await page.getByRole('button',{name:'Ingresar',exact:true}).click();
 await expect(page).not.toHaveURL(/\/login/);
}

/** POSTs a SuperJSON body from the logged-in page and returns the parsed response; fails the test on a non-2xx status. */
export async function post<T=unknown>({page,path,body}:{page:Page;path:string;body:unknown}):Promise<T> {
 const result=await page.evaluate(async({path,raw})=>{const r=await fetch('/_api/'+path,{method:'POST',body:raw,headers:{'Content-Type':'application/json'}});return {status:r.status,text:await r.text()};},{path,raw:superjson.stringify(body)});
 expect(result.status,result.text).toBeLessThan(300);
 return superjson.parse<T>(result.text);
}

/** Creates a business assigned to the admin and returns its id. */
export async function createBusiness({page,nombre,telefono}:{page:Page;nombre:string;telefono?:string}):Promise<string> {
 const out=await post<string|{id:string}>({page,path:'commercial',body:{action:'account_save',nombre,assignedUserEmail:ADMIN.email,...(telefono?{telefono}:{})}});
 return typeof out==='string'?out:String(out.id);
}

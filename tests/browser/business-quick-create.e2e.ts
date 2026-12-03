import {test,expect,type Page} from '@playwright/test';
import superjson from 'superjson';
import {SELLER,createBusiness,login,post} from './support/spec111';

/** GET from the logged-in page (the session cookie is Secure, so Playwright's API client would drop it over http). */
async function get<T>({page,path}:{page:Page;path:string}):Promise<T>{const r=await page.evaluate(async path=>{const response=await fetch('/_api/'+path);return {status:response.status,text:await response.text()};},path);expect(r.status,r.text).toBe(200);return superjson.parse<T>(r.text);}
const DNC_MESSAGE='Ese negocio pidió no ser contactado. Consultá con un administrador.';

// Spec 111 «Agregar negocio» (/accounts/new): search first, with the city (owner decision N1); a near-identical name of someone else in
// the same city blocks the seller in step 1 with a request and «Es otro negocio» (with its optional reason, owner decision N2), a No
// contactar business with the same phone blocks without one, and a new business is created with its person as Principal.
test('a seller is blocked by similar and No contactar businesses and creates a new one with its primary person',async({page,browser})=>{
 await login({page});
 const stamp=Date.now(),taken='Cabañas Alta Rápida '+stamp,dncPhone='3448'+String(stamp).slice(-6),fresh='Posada Nueva '+stamp,freshPhone='3445'+String(stamp).slice(-6);
 const takenId=await createBusiness({page,nombre:taken,ciudad:'Colón'});
 const dncId=await createBusiness({page,nombre:'Hostería Silenciosa '+stamp,ciudad:'Colón',telefono:dncPhone});
 await post({page,path:'commercial',body:{action:'dnc_record',accountId:dncId,reason:'Pidió que no lo contactemos'}});
 const seller=await browser.newPage();
 try{
  await login({page:seller,user:SELLER});await seller.goto('/accounts/new');
  const search=seller.getByRole('textbox',{name:'Nombre, teléfono o Instagram',exact:true}),city=seller.getByRole('combobox',{name:'Ciudad',exact:true}),createNew=seller.getByRole('button',{name:/^Crear /});
  // Same name as a business of another seller: listed with «Pedir que me lo pasen». A «casi igual» name blocks only in the same city, and
  // step 1 asks for the city (owner decision N1), so the block shows before the form; without the city «Crear» waits for it.
  await search.fill(taken);
  const candidate=seller.getByRole('listitem').filter({hasText:taken});await expect(candidate).toContainText('a cargo de otro vendedor');await expect(candidate).toContainText('100% parecido');await expect(candidate.getByRole('button',{name:'Pedir que me lo pasen',exact:true})).toBeVisible();
  await expect(createNew).toBeDisabled();await expect(seller.getByRole('alert').filter({hasText:'No podés crearlo'})).toHaveCount(0);
  await city.fill('Colón');await seller.keyboard.press('Escape');
  await expect(seller.getByRole('alert').filter({hasText:'No podés crearlo'})).toContainText(`“${taken}” (H${takenId}, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.`);
  await expect(seller.getByText('Al pedirlo, un admin decide. Te avisamos en Inicio cuando responda.',{exact:true})).toBeVisible();await expect(createNew).toBeDisabled();
  // «Es otro negocio, pedirle al admin»: the form opens with the city of step 1, then «¿Por qué es otro negocio?» (optional) and «Enviar».
  await seller.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true}).click();
  await expect(seller.getByRole('heading',{name:'Pedirle al admin que lo cree',exact:true})).toBeVisible();await expect(seller.getByRole('combobox',{name:'Ciudad *',exact:true})).toHaveValue('Colón');
  await seller.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Alojamiento');await seller.getByRole('button',{name:'Pedirle al admin',exact:true}).click();
  const why=seller.getByRole('dialog',{name:'Es otro negocio',exact:true});await expect(why).toBeVisible();
  await why.getByRole('textbox',{name:'¿Por qué es otro negocio? (opcional)',exact:true}).fill('Mismo nombre pero otra dirección');await why.getByRole('button',{name:'Enviar',exact:true}).click();
  await expect(why).toHaveCount(0);await expect(seller.getByText('Pedido enviado al admin. Te avisamos en Inicio cuando responda.',{exact:true})).toBeVisible();
  const queue=await get<{items:{kind:string;newBusiness?:{nombre:string;reason?:string}|null}[]}>({page,path:'admin/review'});
  expect(queue.items.find(item=>item.kind==='request'&&item.newBusiness?.nombre===taken)?.newBusiness?.reason).toBe('Mismo nombre pero otra dirección');
  // Same phone as a No contactar business: blocked with the existing message and nothing to request.
  await search.fill(dncPhone);
  await expect(seller.getByRole('alert').filter({hasText:DNC_MESSAGE})).toBeVisible();await expect(seller.getByText('Al pedirlo, un admin decide.',{exact:false})).toHaveCount(0);await expect(seller.getByRole('button',{name:'Es otro negocio, pedirle al admin',exact:true})).toHaveCount(0);await expect(createNew).toBeDisabled();
  await seller.screenshot({path:'test-results/business-quick-create-dnc.png',fullPage:true});
  // Nothing similar: step 2 keeps the name and the city of step 1 and creates the business with its person as Principal.
  await search.fill(fresh);await expect(seller.getByRole('alert')).toHaveCount(0);await expect(createNew).toBeEnabled();await createNew.click();
  await expect(seller.getByRole('heading',{name:'Nuevo negocio',exact:true})).toBeVisible();await expect(seller.getByRole('textbox',{name:'Nombre *',exact:true})).toHaveValue(fresh);
  await expect(seller.getByRole('combobox',{name:'Ciudad *',exact:true})).toHaveValue('Colón');await seller.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Gastronomía');
  await seller.getByRole('textbox',{name:'WhatsApp o celular',exact:true}).fill(freshPhone);
  await seller.getByRole('textbox',{name:'Nombre de la persona (opcional)',exact:true}).fill('Carlos');await seller.getByRole('combobox',{name:'Cargo (opcional)',exact:true}).selectOption('Propietario/a');
  await seller.getByRole('button',{name:'Crear negocio',exact:true}).click();
  await expect(seller).toHaveURL(/\/accounts\/\d+$/);await expect(seller.getByRole('heading',{level:1,name:new RegExp(fresh)})).toBeVisible();
  const id=new URL(seller.url()).pathname.split('/').pop()!;
  const detail=await get<{account:{status:string;verified:boolean;assignedUserEmail:string|null;ciudad:string|null;whatsapp:string|null;telefono:string|null;classifications:{tipo:string}[]};contacts:{name:string;position:string|null;isPrimary:boolean}[]}>({page:seller,path:'commercial?accountId='+id});
  expect(detail.account).toMatchObject({status:'new',verified:true,assignedUserEmail:SELLER.email,ciudad:'Colón',whatsapp:freshPhone,telefono:null});expect(detail.account.classifications.map(c=>c.tipo)).toEqual(['Gastronomía']);
  expect(detail.contacts).toEqual([expect.objectContaining({name:'Carlos',position:'Propietario/a',isPrimary:true})]);
 }finally{await seller.close();}
});

test('an admin sees the duplicate warning and can still create the business',async({page})=>{
 await login({page});
 const nombre='Duplicado admin '+Date.now();
 await post({page,path:'commercial',body:{action:'account_save',nombre,ciudad:'Colón',assignedUserEmail:SELLER.email,classifications:[{tipo:'Alojamiento',subtipo:null}]}});
 await page.goto('/accounts/new');await page.getByRole('textbox',{name:'Nombre, teléfono o Instagram',exact:true}).fill(nombre);
 await page.getByRole('combobox',{name:'Ciudad',exact:true}).fill('Colón');await page.keyboard.press('Escape');
 await expect(page.getByRole('listitem').filter({hasText:nombre})).toContainText('a cargo de Vendedora Test');
 await expect(page.getByRole('alert').filter({hasText:'Aviso para el admin'})).toBeVisible();
 await page.getByRole('button',{name:/^Crear /}).click();
 await expect(page.getByRole('combobox',{name:'Ciudad *',exact:true})).toHaveValue('Colón');await page.getByRole('combobox',{name:'Rubro *',exact:true}).selectOption('Alojamiento');
 await page.getByRole('button',{name:'Crear negocio',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Como admin podés crearlo igual.'})).toBeVisible();
 await page.getByRole('button',{name:'Crear igual',exact:true}).click();
 await expect(page).toHaveURL(/\/accounts\/\d+$/);await expect(page.getByRole('heading',{level:1,name:new RegExp(nombre)})).toBeVisible();
});

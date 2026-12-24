import {test,expect} from '@playwright/test';
import superjson from 'superjson';
import {WORK_EMPTY,recordStub,shellStub} from './support/shell';
import {simulateUserscript} from './helpers/userscript';

for(const width of [1280,390])test(`Referente WhatsApp models can be saved and historical scope stays explicit at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});
 await page.addInitScript(()=>{try{localStorage.setItem('hospeda-live-mode','off')}catch{/* the sandboxed email preview iframe has no storage */}});
 await page.route('https://fonts.googleapis.com/**',route=>route.abort());
 const writes:any[]=[];
 const historical={id:'31',name:'Modelo histórico',channel:'whatsapp',body:'<p>Hola {{name}}</p>',subject:null,vertical:'Alojamiento',commercialProfile:'Referente'};
 const settings={users:[],cities:[],types:['Alojamientos','Gastronomía'],templates:[historical],subtypes:[],authorizedEmails:[],opportunityStages:[]};
 await page.route('**/_api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  let data:unknown=shellStub({pathname:path})??{};
  if(path.endsWith('/auth/session'))data={user:{id:1,email:'admin@example.com',displayName:'Admin',role:'admin'}};
  else if(path.endsWith('/settings'))data=settings;
  else if(path.endsWith('/leads'))data={rows:[],total:0,page:1,pageSize:100};
  else if(path.endsWith('/settings_save')){writes.push(superjson.parse(route.request().postData()!));data={ok:true};}
  await route.fulfill({contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/admin/settings?section=templates');
 await page.getByRole('combobox',{name:'Perfil comercial',exact:true}).selectOption('Referente');
 await page.getByLabel('Nombre del modelo',{exact:true}).fill('Invitación por WhatsApp');
 await page.getByRole('textbox',{name:'Contenido del modelo',exact:true}).fill('Hola {{name}}, te presentamos Hospeda.');
 await expect(page.getByRole('button',{name:'Crear modelo',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Crear modelo',exact:true}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({action:'saveTemplate',channel:'whatsapp',commercialProfile:'Referente',vertical:null});
 await expect(page.getByLabel('Nombre del modelo',{exact:true})).toHaveValue('');
 if(width<768)await page.getByRole('button',{name:/^Elegir modelo/}).click();
 await page.getByRole('button',{name:/^WhatsApp \d+$/}).click();
 await page.getByRole('button',{name:/Modelo histórico/}).click();
 if(width<768)await page.getByRole('button',{name:/^Elegir modelo/}).click();
 await expect(page.getByRole('combobox',{name:'Vertical',exact:true})).toHaveValue('Alojamiento');
 await expect(page.getByText(/Este modelo usa una vertical histórica/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Guardar cambios',exact:true})).toBeEnabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:`test-results/message-model-${width}.png`,fullPage:true});
});

// Spec 111: businesses have no commercial profile any more (it belonged to managements), so the record's WhatsApp offers the models of the
// business vertical plus the general ones; a model of another vertical is left out.
test('the record WhatsApp offers the models of the business vertical and the general ones',async({page})=>{
 await page.setViewportSize({width:1280,height:900});
 await page.addInitScript(()=>{try{localStorage.setItem('hospeda-live-mode','off')}catch{/* the sandboxed email preview iframe has no storage */}});
 await page.route('https://fonts.googleapis.com/**',route=>route.abort());
 const user={id:3,email:'owner@example.com',displayName:'Owner',role:'user'} as const;await simulateUserscript(page,{user:user.email});
 const detail=recordStub({accountId:'101',nombre:'Negocio de prueba',assignedUserEmail:user.email}) as {account:Record<string,unknown>};
 Object.assign(detail.account,{telefono:'5493442000003',whatsapp:'5493442000003',ciudad:'Colón',tipo:'Gastronomía',classifications:[{tipo:'Gastronomía',subtipo:null}]});
 const models=[
  {id:'1',name:'Institucional por WhatsApp',channel:'whatsapp',vertical:'Gastronomía',commercialProfile:null,subject:null,body:'<p>Hola {{name}}</p>'},
  {id:'2',name:'Modelo general',channel:'whatsapp',vertical:null,commercialProfile:null,subject:null,body:'<p>Hola</p>'},
  {id:'3',name:'Modelo de otra vertical',channel:'whatsapp',vertical:'Alojamiento',commercialProfile:null,subject:null,body:'<p>Hola</p>'},
  // The search only shows for long lists.
  ...Array.from({length:6},(_,i)=>({id:String(10+i),name:`Extra ${i+1}`,channel:'whatsapp',vertical:null,commercialProfile:null,subject:null,body:'<p>Hola, te escribo de Hospeda</p>'}))
 ];
 const writes:any[]=[];
 await page.route('**/_api/**',async route=>{
  const path=new URL(route.request().url()).pathname;let data:unknown=shellStub({pathname:path,user})??{};
  if(path.endsWith('/auth/session'))data={user};
  else if(path.endsWith('/settings'))data={users:[],cities:[],types:['Gastronomía'],subtypes:[],templates:models,authorizedEmails:[],opportunityStages:[]};
  else if(path.endsWith('/commercial'))data=detail;
  else if(path.endsWith('/work'))data=WORK_EMPTY;
  else if(path.endsWith('/communication')){
   if(route.request().method()==='POST'){
    const input=superjson.parse<any>(route.request().postData()!);writes.push(input);
    data={id:input.id,accountId:'101',leadId:null,contactId:null,channel:'whatsapp',recipient:'5493442000003',recipientName:'',subject:'',body:'Hola Negocio de prueba',status:'draft',revision:1,ownerEmail:user.email,createdAt:new Date(),updatedAt:new Date(),textBody:null,htmlBody:null,templateSnapshot:null};
   }else data={restrictions:[],messages:[],recentMessages:[],resources:[],responses:[],openManagements:[],recentContactHours:24};
  }
  await route.fulfill({contentType:'application/json',body:superjson.stringify(data)});
 });
 await page.goto('/accounts/101');
 await page.getByRole('button',{name:'WhatsApp',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByRole('button',{name:/Institucional por WhatsApp/})).toBeEnabled();
 await expect(dialog.getByRole('button',{name:/Modelo general/})).toBeVisible();
 // The suggested template and the free message are both in view on opening, without scrolling.
 await expect(dialog.getByRole('button',{name:/Sugerido para este negocio.*Institucional por WhatsApp/})).toBeInViewport({ratio:1});
 await expect(dialog.getByRole('button',{name:'Escribir desde cero'})).toBeInViewport({ratio:1});
 await page.screenshot({path:'test-results/contact-dialog-1280.png',animations:'disabled'});
 await page.setViewportSize({width:390,height:844});
 await expect(dialog.getByRole('button',{name:/Sugerido para este negocio.*Institucional por WhatsApp/})).toBeInViewport({ratio:1});
 await expect(dialog.getByRole('button',{name:'Escribir desde cero'})).toBeInViewport({ratio:1});
 await page.screenshot({path:'test-results/contact-dialog-390.png',animations:'disabled'});
 await page.setViewportSize({width:1280,height:900});
 await expect(dialog.getByRole('button',{name:/Modelo de otra vertical/})).toHaveCount(0);
 await dialog.getByLabel('Buscar mensaje modelo').fill('gastronomia');await expect(dialog.getByRole('button',{name:/Institucional por WhatsApp/})).toBeVisible();await expect(dialog.getByRole('button',{name:/Modelo general/})).toHaveCount(0);await dialog.getByLabel('Buscar mensaje modelo').fill('');
 await dialog.getByRole('button',{name:/Institucional por WhatsApp/}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({action:'prepare_general',templateId:'1',channel:'whatsapp'});
 await expect(dialog.getByRole('textbox',{name:'Mensaje final',exact:true})).toBeVisible();
});

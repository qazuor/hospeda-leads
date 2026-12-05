// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {adminEntry,adminNavigation,breadcrumbTrail,documentTitle,footerNavigation,isMorePath,isNavigationActive,mainNavigation,mobileNavigation,moreNavigation,parseTaskView,sectionTitle,taskViews,toolNavigation,workNavigation} from './appNavigation';

const pairs=(items:readonly {label:string;url:string}[])=>items.map(({label,url})=>[label,url]);

describe('app navigation (spec 111 §Navegación)',()=>{
 it('orders the desktop sidebar like the mockup: work, tools, then Administración, Ayuda and Configuración',()=>{
  // Arrange / Act / Assert
  expect(pairs(workNavigation)).toEqual([['Inicio','/'],['Mis negocios','/accounts'],['Mis tareas','/tasks'],['Bandeja','/inbox']]);
  expect(pairs(toolNavigation)).toEqual([['Material','/sales-material'],['Ganancias','/earnings/simulator'],['Mis estadísticas','/my-stats']]);
  expect(pairs(footerNavigation)).toEqual([['Ayuda','/guide'],['Configuración','/settings']]);
  expect([adminEntry.label,adminEntry.url,adminEntry.badge]).toEqual(['Administración','/admin','review']);
  expect(mainNavigation.map(item=>item.label)).not.toContain('Gestiones');
 });
 it('badges Mis tareas and Bandeja on both bars',()=>{
  expect(workNavigation.filter(item=>'badge' in item).map(item=>[item.url,'badge' in item?item.badge:null])).toEqual([['/tasks','tasks'],['/inbox','inbox']]);
  expect(mobileNavigation.filter(item=>'badge' in item).map(item=>item.url)).toEqual(['/tasks','/inbox']);
 });
 it('uses Inicio, Negocios, Tareas and Bandeja on the phone bar and puts the rest in «Más»',()=>{
  expect(pairs(mobileNavigation)).toEqual([['Inicio','/'],['Negocios','/accounts'],['Tareas','/tasks'],['Bandeja','/inbox']]);
  expect(moreNavigation({isAdmin:false}).map(item=>item.label)).toEqual(['Material','Ganancias','Mis estadísticas','Ayuda','Configuración']);
  expect(moreNavigation({isAdmin:true}).map(item=>item.label)).toEqual(['Material','Ganancias','Mis estadísticas','Ayuda','Configuración','Administración']);
  expect(isMorePath({pathname:'/more'})).toBe(true);expect(isMorePath({pathname:'/earnings/guide'})).toBe(true);expect(isMorePath({pathname:'/admin/settings'})).toBe(true);
  expect(isMorePath({pathname:'/accounts'})).toBe(false);expect(isMorePath({pathname:'/'})).toBe(false);
 });
 it('lists the admin tools with Ajustes del CRM at /admin/settings',()=>{
  expect(adminNavigation[0]).toBe(adminEntry);
  expect(pairs(adminNavigation.slice(1))).toEqual([['Ajustes del CRM','/admin/settings'],['Negocios archivados','/archived'],['Importar negocios','/accounts?adminTool=import'],['Duplicados','/accounts?adminTool=duplicates'],['Estadísticas del equipo','/analytics'],['Historial del equipo','/history'],['Plantillas de mensajes','/templates'],['Papelera','/trash'],['Mensajes sin asociar','/inbound'],['Clientes de Hospeda','/admin/hospeda']]);
  expect(adminNavigation.filter(item=>'badge' in item).map(item=>[item.url,'badge' in item?item.badge:null])).toEqual([['/admin','review'],['/admin/hospeda','hospeda']]);
 });
 it('marks the active destination without matching / everywhere',()=>{
  expect(isNavigationActive({url:'/',pathname:'/',search:''})).toBe(true);
  expect(isNavigationActive({url:'/',pathname:'/accounts',search:''})).toBe(false);
  expect(isNavigationActive({url:'/accounts',pathname:'/accounts/12',search:''})).toBe(true);
  expect(isNavigationActive({url:'/accounts',pathname:'/accounts',search:'?adminTool=import'})).toBe(false);
  expect(isNavigationActive({url:'/accounts?adminTool=import',pathname:'/accounts',search:'?adminTool=import'})).toBe(true);
  expect(isNavigationActive({url:'/earnings/simulator',pathname:'/earnings/guide',search:''})).toBe(true);
  expect(isNavigationActive({url:'/admin',pathname:'/admin/settings',search:''})).toBe(false);
 });
 it('keeps the Mis tareas views with a safe fallback',()=>{
  expect(pairs(taskViews)).toEqual([['Lista','/tasks'],['Calendario','/tasks?view=calendar']]);
  expect(parseTaskView({value:'calendar'})).toBe('calendar');expect(parseTaskView({value:null})).toBe('list');expect(parseTaskView({value:'retomar'})).toBe('list');
 });
 it('creates section, business, admin and user-script breadcrumb trails',()=>{
  expect(breadcrumbTrail({pathname:'/',search:'',isAdmin:false})).toEqual([{label:'Inicio'}]);
  expect(breadcrumbTrail({pathname:'/accounts',search:'',isAdmin:false})).toEqual([{label:'Mis negocios'}]);
  expect(breadcrumbTrail({pathname:'/accounts/42',search:'',isAdmin:false,pageLabel:'Casa del Río'})).toEqual([{label:'Mis negocios',url:'/accounts'},{label:'Casa del Río'}]);
  expect(breadcrumbTrail({pathname:'/accounts/42',search:'',isAdmin:false})).toEqual([{label:'Mis negocios',url:'/accounts'},{label:'Ficha'}]);
  expect(breadcrumbTrail({pathname:'/accounts/new',search:'',isAdmin:false})).toEqual([{label:'Mis negocios',url:'/accounts'},{label:'Agregar negocio'}]);
  expect(breadcrumbTrail({pathname:'/accounts/42',search:'',isAdmin:true,pageLabel:'Casa del Río'})).toEqual([{label:'Negocios',url:'/accounts'},{label:'Casa del Río'}]);
  expect(breadcrumbTrail({pathname:'/accounts',search:'?adminTool=import',isAdmin:true})).toEqual([{label:'Administración',url:'/admin'},{label:'Importar negocios'}]);
  expect(breadcrumbTrail({pathname:'/admin',search:'',isAdmin:true})).toEqual([{label:'Administración'}]);
  expect(breadcrumbTrail({pathname:'/userscript',search:'',isAdmin:false})).toEqual([{label:'Configuración',url:'/settings'},{label:'Script de WhatsApp'}]);
  expect(breadcrumbTrail({pathname:'/library',search:'',isAdmin:true})).toEqual([{label:'Hospeda CRM'}]);
 });
 it('names sections for the mobile header and the document title',()=>{
  expect(sectionTitle({pathname:'/'})).toBe('Inicio');expect(sectionTitle({pathname:'/tasks'})).toBe('Mis tareas');expect(sectionTitle({pathname:'/accounts/12'})).toBe('Mis negocios');
  expect(sectionTitle({pathname:'/earnings/guide'})).toBe('Ganancias');expect(sectionTitle({pathname:'/more'})).toBe('Más');expect(sectionTitle({pathname:'/admin'})).toBe('Administración');expect(sectionTitle({pathname:'/trash'})).toBeNull();
  expect(documentTitle({section:'Inicio'})).toBe('Inicio · Hospeda CRM');expect(documentTitle({section:null})).toBe('Hospeda CRM');
 });
});

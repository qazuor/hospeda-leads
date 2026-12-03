import {describe,expect,it} from 'vitest';
import {businessCommandItem,businessGroupLabel,orderCommandGroups} from './commandPaletteItems';
import type {SearchBusiness} from '../endpoints/search.schema';

const business:SearchBusiness={id:'42',code:'H42',name:'Hotel Sol',city:'Colón',rubro:'Hotel',status:'interested',archived:false,doNotContact:false,pendingTasks:2,nextTaskDate:'2026-12-03',taskSummary:'2 tareas pendientes',url:'/accounts/42'};

describe('Ctrl+K items',()=>{
 it('maps a business to name, code, place and task summary',()=>{
  expect(businessCommandItem({business})).toMatchObject({id:'business:42',label:'Hotel Sol',code:'H42',place:'Colón · Hotel',taskSummary:'2 tareas pendientes',url:'/accounts/42',status:'interested'});
  expect(businessCommandItem({business:{...business,city:null,rubro:null}}).place).toBe('');
 });
 it('names the group by role',()=>{
  expect(businessGroupLabel({admin:false})).toBe('Tus negocios');
  expect(businessGroupLabel({admin:true})).toBe('Negocios');
 });
 it('puts businesses first, then sections, then help, dropping empty groups',()=>{
  const groups=orderCommandGroups({businesses:{label:'b',actions:[1]},sections:{label:'s',actions:[1]},help:{label:'h',actions:[1]}});
  expect(groups.map(g=>g.label)).toEqual(['b','s','h']);
  expect(orderCommandGroups({businesses:{label:'b',actions:[]},sections:{label:'s',actions:[1]},help:null}).map(g=>g.label)).toEqual(['s']);
 });
});

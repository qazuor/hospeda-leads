import {describe,expect,it} from 'vitest';
import {attributionText,clientStateText,confirmBody,decisionBlocker,defaultSellerEmail,initialDecisionForm,movesLink,planText,type LinkDecisionForm} from './hospedaLinkView';

const form=(values:Partial<LinkDecisionForm>={}):LinkDecisionForm=>({business:{kind:'existing',accountId:'7'},attribution:'seller',sellerEmail:'ana@example.com',commissionBase:'list',fichaCompleta:false,note:'',previousAccountStatus:'',confirmDuplicate:false,...values});
const suggested={version:3,status:'suggested' as const,account:null};
const confirmed={version:4,status:'confirmed' as const,account:{id:'7',code:'H7',name:'Posada',status:'trial' as const}};

describe('clientStateText',()=>{
 it('says payment first, then the trial',()=>{
  expect(clientStateText({firstPaymentAt:new Date('2027-02-01T12:00:00Z'),trial:{status:'active',endsAt:null}})).toBe('Pagó el 1/2/2027');
  expect(clientStateText({firstPaymentAt:null,trial:{status:'active',endsAt:new Date('2027-01-31T15:00:00Z')}})).toBe('En prueba hasta el 31/1/2027');
  expect(clientStateText({firstPaymentAt:null,trial:{status:'expired',endsAt:null}})).toBe('Prueba vencida sin pago');
  expect(clientStateText({firstPaymentAt:null,trial:{status:'converted',endsAt:null}})).toBe('Terminó la prueba: falta el primer pago');
  expect(clientStateText({firstPaymentAt:null,trial:{status:null,endsAt:null}})).toBe('Sin prueba ni pagos');
 });
});

describe('planText and attributionText',()=>{
 it('names plan and cycle',()=>{
  expect(planText({plan:{name:'Básico',cycle:'annual'}})).toBe('Básico · anual');
  expect(planText({plan:{name:'Básico',cycle:'every_4_months'}})).toBe('Básico · every_4_months');
  expect(planText({plan:{name:null,cycle:'monthly'}})).toBeNull();
 });
 it('summarises the attribution',()=>{
  expect(attributionText({attribution:'seller',sellerName:'Ana',commissionBase:'list',fichaCompleta:true})).toBe('Venta de Ana · base precio de lista · ficha completa');
  expect(attributionText({attribution:'none',sellerName:null,commissionBase:'charged',fichaCompleta:false})).toBe('No es venta de un vendedor · base lo cobrado');
 });
});

describe('decision form',()=>{
 it('a suggestion starts with no business and no seller; a confirmed link starts from its decision',()=>{
  const fresh=initialDecisionForm({link:{status:'suggested',account:null,attribution:null,sellerEmail:null,commissionBase:'list',fichaCompleta:false,note:null}});
  expect(fresh).toEqual(form({business:null,sellerEmail:''}));
  expect(initialDecisionForm({link:{status:'confirmed',account:confirmed.account,attribution:'none',sellerEmail:null,commissionBase:'charged',fichaCompleta:true,note:'x'}}))
   .toEqual(form({attribution:'none',sellerEmail:'',commissionBase:'charged',fichaCompleta:true,note:'x'}));
  expect(initialDecisionForm({link:{status:'confirmed',account:confirmed.account,attribution:'seller',sellerEmail:'ana@example.com',commissionBase:'list',fichaCompleta:false,note:null}})).toEqual(form());
 });
 it('preselects the responsible as seller only when she is an active seller',()=>{
  const sellers=[{email:'ana@example.com'}];
  expect(defaultSellerEmail({responsibleEmail:'Ana@example.com',sellers})).toBe('ana@example.com');
  expect(defaultSellerEmail({responsibleEmail:'gone@example.com',sellers})).toBe('');
  expect(defaultSellerEmail({responsibleEmail:null,sellers})).toBe('');
 });
 it('detects a move only on a confirmed link going elsewhere',()=>{
  expect(movesLink({link:confirmed,business:{kind:'existing',accountId:'7'}})).toBe(false);
  expect(movesLink({link:confirmed,business:{kind:'existing',accountId:'8'}})).toBe(true);
  expect(movesLink({link:confirmed,business:{kind:'create'}})).toBe(true);
  expect(movesLink({link:suggested,business:{kind:'existing',accountId:'8'}})).toBe(false);
 });
 it('blocks without business or seller',()=>{
  expect(decisionBlocker({form:form({business:null})})).toMatch(/Elegí el negocio/);
  expect(decisionBlocker({form:form({sellerEmail:''})})).toBe('Elegí el vendedor de la venta.');
  expect(decisionBlocker({form:form({attribution:'none',sellerEmail:''})})).toBeNull();
 });
 it('builds the confirm body',()=>{
  expect(confirmBody({link:suggested,form:form({note:'  ok  ',previousAccountStatus:'interested'})})).toEqual({action:'confirm',expectedVersion:3,business:{kind:'existing',accountId:'7'},attribution:'seller',sellerEmail:'ana@example.com',commissionBase:'list',fichaCompleta:false,note:'ok'});
  expect(confirmBody({link:confirmed,form:form({business:{kind:'existing',accountId:'8'},attribution:'none',previousAccountStatus:'not_interested'})})).toEqual({action:'confirm',expectedVersion:4,business:{kind:'existing',accountId:'8'},attribution:'none',commissionBase:'list',fichaCompleta:false,previousAccountStatus:'not_interested'});
  expect(confirmBody({link:suggested,form:form({business:{kind:'create'},confirmDuplicate:true})})).toMatchObject({business:{kind:'create',confirmDuplicate:true}});
 });
});

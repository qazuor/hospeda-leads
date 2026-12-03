import {describe,expect,it} from 'vitest';
import {duplicateBlock,duplicateFieldKey,EDIT_DNC_DUPLICATE_MESSAGE,EDIT_TOO_MANY_MESSAGE,similarBusinessesResult,editDuplicateBlock,ownDuplicateMessage,ownDuplicateOnly,type DuplicateCandidate} from './businessDuplicateMatch';

const candidate=(over:Partial<DuplicateCandidate>):DuplicateCandidate=>({id:'12',code:'H12',name:'Hotel Sol',city:'Colón',relation:'other',score:1,reason:'phone',nameMatch:false,doNotContact:false,via:'business',...over} as DuplicateCandidate);

describe('editDuplicateBlock (owner decision «opción 4»)',()=>{
 it('ignores the edited business itself and name-only matches',()=>{
  expect(editDuplicateBlock({candidates:[candidate({id:'5'}),candidate({id:'13',reason:'name'})],accountId:'5',admin:false})).toEqual({blocked:false,confirmable:false,blockReason:null,candidates:[]});
 });
 it.each(['other','mine','unassigned','archived'] as const)('warns a seller about a %s business and lets her save anyway, without naming other people',relation=>{
  const result=editDuplicateBlock({candidates:[candidate({relation,ownerName:'Lucía'})],accountId:'5',admin:false});
  expect(result).toMatchObject({blocked:true,confirmable:true});
  expect(result.blockReason).toBe('“Hotel Sol” (H12, Colón) tiene el mismo teléfono. Si son negocios distintos, podés guardarlo igual: un admin lo va a revisar en Duplicados.');
  expect(result.blockReason).not.toContain('Lucía');
 });
 it('refuses a seller when a match is No contactar, and lists it first',()=>{
  const result=editDuplicateBlock({candidates:[candidate({}),candidate({id:'30',code:'H30',name:'Kiosco',reason:'email',doNotContact:true})],accountId:'5',admin:false});
  expect(result).toMatchObject({blocked:true,confirmable:false,blockReason:EDIT_DNC_DUPLICATE_MESSAGE});
  expect(result.candidates.map(c=>c.id)).toEqual(['30','12']);
  expect(EDIT_DNC_DUPLICATE_MESSAGE).toMatch(/pidió no ser contactado/);
 });
 it('lets an admin confirm a No contactar match',()=>{
  const result=editDuplicateBlock({candidates:[candidate({doNotContact:true,reason:'whatsapp'})],accountId:'5',admin:true});
  expect(result).toMatchObject({blocked:true,confirmable:true});
  expect(result.blockReason).toBe('“Hotel Sol” (H12, Colón) pidió no ser contactado y tiene el mismo WhatsApp. Guardalo igual solo si son negocios distintos.');
 });
 it('never lets anyone confirm a No contactar match with dncConfirmable:false (spec 112, MCP)',()=>{
  // Arrange
  const dnc=candidate({doNotContact:true,reason:'whatsapp'}),other=candidate({id:'20',code:'H20',name:'Posada',reason:'email'});
  // Act
  const admin=editDuplicateBlock({candidates:[other,dnc],accountId:'5',admin:true,dncConfirmable:false});
  const seller=editDuplicateBlock({candidates:[dnc],accountId:'5',admin:false,dncConfirmable:true});
  // Assert
  expect(admin).toMatchObject({blocked:true,confirmable:false});
  expect(admin.blockReason).toBe('“Hotel Sol” (H12, Colón) pidió no ser contactado y tiene el mismo WhatsApp. Ese dato no se puede guardar desde acá.');
  expect(admin.candidates.map(c=>c.id)).toEqual(['12','20']);
  expect(seller).toMatchObject({blocked:true,confirmable:false,blockReason:EDIT_DNC_DUPLICATE_MESSAGE});
 });
 it('dncConfirmable:false leaves matches that are not No contactar confirmable',()=>{
  expect(editDuplicateBlock({candidates:[candidate({})],accountId:'5',admin:true,dncConfirmable:false})).toMatchObject({blocked:true,confirmable:true});
 });
 it('tells an admin she can save anyway, strongest reason first',()=>{
  const result=editDuplicateBlock({candidates:[candidate({id:'20',code:'H20',name:'Posada',reason:'email'}),candidate({})],accountId:'5',admin:true});
  expect(result.blockReason).toBe('“Hotel Sol” (H12, Colón) tiene el mismo teléfono. Revisá el dato o guardalo igual si son negocios distintos: queda para revisar en Duplicados.');
  expect(result.confirmable).toBe(true);
  expect(result.candidates.map(c=>c.id)).toEqual(['12','20']);
 });
 it('decides over every match, not the 10 it lists (review of 334c7880)',()=>{
  const own=Array.from({length:60},(_,i)=>candidate({id:String(100+i),code:`H${100+i}`,relation:'mine'}));
  const dnc=candidate({id:'999',code:'H999',name:'Kiosco',reason:'email',doNotContact:true});
  const result=editDuplicateBlock({candidates:[...own,dnc],accountId:'5',admin:false});
  expect(result).toMatchObject({confirmable:false,blockReason:EDIT_DNC_DUPLICATE_MESSAGE});
  expect(result.candidates).toHaveLength(10);expect(result.candidates[0]!.id).toBe('999');
  // Another seller's match is listed before the own ones.
  expect(editDuplicateBlock({candidates:[...own,candidate({id:'998',code:'H998'})],accountId:'5',admin:false}).candidates[0]!.id).toBe('998');
 });
 it('promises «Duplicados» only for business-field matches that were not reviewed (review of 334c7880)',()=>{
  const person=editDuplicateBlock({candidates:[candidate({via:'person'})],accountId:'5',admin:false});
  expect(person.blockReason).toBe('“Hotel Sol” (H12, Colón) tiene una persona con el mismo teléfono. Si son negocios distintos, podés guardarlo igual.');
  const mixed=editDuplicateBlock({candidates:[candidate({}),candidate({id:'13',code:'H13',via:'person',reason:'email'})],accountId:'5',admin:true});
  expect(mixed.blockReason).toBe('“Hotel Sol” (H12, Colón) tiene el mismo teléfono. Revisá el dato o guardalo igual si son negocios distintos.');
  const reviewed=editDuplicateBlock({candidates:[candidate({})],accountId:'5',admin:false,reviewedIds:new Set(['12'])});
  expect(reviewed.blockReason).not.toMatch(/Duplicados/);
 });
});

describe('own-business creation (owner decision «opción 4»)',()=>{
 const mine=candidate({relation:'mine',reason:'whatsapp'});
 it('is confirmable only when every blocker is a contact match with her own active, contactable business',()=>{
  expect(ownDuplicateOnly({blockers:[mine,candidate({id:'13',code:'H13',relation:'mine',reason:'email'})]})).toBe(true);
  expect(ownDuplicateOnly({blockers:[]})).toBe(false);
  for(const other of [candidate({relation:'other'}),candidate({relation:'unassigned'}),candidate({relation:'archived'}),candidate({relation:'mine',doNotContact:true}),candidate({relation:'mine',reason:'name',nameMatch:true})])
   expect(ownDuplicateOnly({blockers:[mine,other]})).toBe(false);
 });
 it('gives a seller the confirmation message and keeps admins and other blockers unchanged',()=>{
  expect(duplicateBlock({candidates:[mine],city:'Colón'})).toMatchObject({blocked:true,confirmable:true,requestable:false,blockReason:'Este dato ya está en tu negocio H12 · Hotel Sol. ¿Es otro negocio tuyo?'});
  expect(duplicateBlock({candidates:[mine],city:'Colón',admin:true})).toMatchObject({blocked:true,confirmable:false,blockReason:'No podés crearlo: “Hotel Sol” (H12, Colón) tiene el mismo WhatsApp. Ya es tuyo: abrilo.'});
  expect(duplicateBlock({candidates:[mine,candidate({id:'14',code:'H14'})],city:'Colón'})).toMatchObject({confirmable:false});
  // A name match alone keeps today's block.
  expect(duplicateBlock({candidates:[candidate({relation:'mine',reason:'name',nameMatch:true})],city:'Colón'})).toMatchObject({blocked:true,confirmable:false});
 });
 it('names every own business',()=>{
  expect(ownDuplicateMessage({blockers:[mine,candidate({id:'13',code:'H13',name:'Posada'}),candidate({id:'14',code:'H14',name:'Kiosco'})]})).toBe('Estos datos ya están en tus negocios H12 · Hotel Sol, H13 · Posada y H14 · Kiosco. ¿Es otro negocio tuyo?');
 });
});

describe('duplicateFieldKey (review of bc0f83ee)',()=>{
 it('treats reformatting as no change',()=>{
  expect(duplicateFieldKey({key:'email',value:' Hotel@Sol.com '})).toBe(duplicateFieldKey({key:'email',value:'hotel@sol.com'}));
  expect(duplicateFieldKey({key:'telefono',value:'+54 3447 42-1180'})).toBe(duplicateFieldKey({key:'telefono',value:'543447421180'}));
  expect(duplicateFieldKey({key:'perfilInstagram',value:'https://www.instagram.com/HotelSol/'})).toBe(duplicateFieldKey({key:'perfilInstagram',value:'@hotelsol'}));
  expect(duplicateFieldKey({key:'whatsapp',value:'  '})).toBeNull();
 });
});

describe('conflict cap fails closed (review of 497e30c9)',()=>{
 it('never lets a seller confirm an edit when the conflict check was cut; an admin still may',()=>{
  const result=editDuplicateBlock({candidates:[candidate({})],accountId:'5',admin:false,failClosed:true});
  expect(result).toMatchObject({blocked:true,confirmable:false,blockReason:EDIT_TOO_MANY_MESSAGE});
  expect(editDuplicateBlock({candidates:[candidate({})],accountId:'5',admin:true,failClosed:true}).confirmable).toBe(true);
 });
 it('never offers «Crear igual» when the conflict check was cut, even if the listed blockers are all hers',()=>{
  const mine=candidate({relation:'mine',reason:'whatsapp'});
  expect(duplicateBlock({candidates:[mine],city:'Colón',failClosed:true})).toMatchObject({blocked:true,confirmable:false});
  expect(similarBusinessesResult({candidates:[mine],city:'Colón',failClosed:true}).block.confirmable).toBe(false);
  expect(similarBusinessesResult({candidates:[mine],city:'Colón'}).block.confirmable).toBe(true);
 });
});

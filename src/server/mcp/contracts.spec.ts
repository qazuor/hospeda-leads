import {describe,expect,it} from 'vitest';
import {businessState,businessStatusContract,page,registeredCommunicationContract,saleContract,statusLabel} from './contracts';

describe('MCP contracts',()=>{
 it('serializes identifiers and advances a stable cursor without repeating the last item',()=>{
  const result=page([{id:1},{id:2},{id:3}],2,row=>String(row.id));expect(result).toEqual({items:[{id:1},{id:2}],nextCursor:'2',truncated:true});
 });
 it('exposes the DNC flag without inventing an unavailable reason',()=>expect(businessState({do_not_contact:true})).toEqual({doNotContact:true}));
 it('maps the spec 111 business status and the «Verificado» mark without returning the verifier email',()=>{
  expect(businessStatusContract({status:'sold_pending',verified_at:'2026-12-01T10:00:00Z',verified_by_email:'staff@example.com'})).toEqual({status:'sold_pending',statusLabel:'Vendido · por confirmar',verified:true,verifiedAt:'2026-12-01T10:00:00Z'});
  expect(businessStatusContract({status:'reviewed',verified_at:null})).toEqual({status:null,statusLabel:null,verified:false,verifiedAt:null});
  expect(statusLabel('client')).toBe('Cliente');
 });
 it('labels registered communications from the catalog and leaves unknown values unlabeled',()=>{
  expect(registeredCommunicationContract({how:'call',outcome:'no_answer'})).toEqual({how:'call',howLabel:'Llamada',outcome:'no_answer',outcomeLabel:'No atendió'});
  expect(registeredCommunicationContract({how:null,outcome:'unknown'})).toMatchObject({howLabel:null,outcomeLabel:null});
 });
 it('maps a sale with names only',()=>{
  const sale=saleContract({id:3,status:'pending',sold_at:'x',previous_status:'interested',seller_name:'Ana',seller_email:'ana@example.com'});
  expect(sale).toEqual({id:'3',status:'pending',soldAt:'x',previousStatus:'interested',previousStatusLabel:'Interesado',sellerName:'Ana',decidedAt:null,decidedByName:null});
  expect(JSON.stringify(sale)).not.toContain('@');
 });
});

describe('journal redaction',()=>{
 it('drops email-valued keys of the commercial journal metadata and redacts emails in other values',async()=>{
  const {redactJournalMetadata}=await import('./privacy');
  const out=redactJournalMetadata({before:{verified_at:null,verified_by_email:null},after:{verified_at:'t',verified_by_email:'staff@example.com'},origin:'manual',cause:'escribió a x@client.example',actor_role:'admin'});
  expect(JSON.stringify(out)).not.toContain('@');
  expect(out).toMatchObject({after:{verified_at:'t'},origin:'manual',actor_role:'admin'});
  expect(out.after).not.toHaveProperty('verified_by_email');
 });
});

// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {signHospedaBody,verifyHospedaSignature} from './hospedaSignature';

const secret='hospeda-test-secret',body=Buffer.from('{"id":"x","type":"user.created"}'),now=1_765_000_000_000,timestamp=String(now/1000);
const verify=(signature:string|null,overrides:Partial<Parameters<typeof verifyHospedaSignature>[0]>={})=>verifyHospedaSignature({rawBody:body,timestamp,signature,secret,nowMs:now,...overrides});

describe('verifyHospedaSignature',()=>{
 it('accepts a valid v1 signature of `${timestamp}.${rawBody}`',()=>{
  expect(verify(signHospedaBody({rawBody:body,timestamp,secret}))).toBe(true);
 });
 it('rejects a signature of another secret, another body or another timestamp',()=>{
  expect(verify(signHospedaBody({rawBody:body,timestamp,secret:'other'}))).toBe(false);
  expect(verify(signHospedaBody({rawBody:'{}',timestamp,secret}))).toBe(false);
  expect(verify(signHospedaBody({rawBody:body,timestamp:String(now/1000+1),secret}))).toBe(false);
 });
 it('rejects timestamps more than 5 minutes away and accepts the edge',()=>{
  const sign=(ts:string)=>signHospedaBody({rawBody:body,timestamp:ts,secret});
  const old=String(now/1000-301),future=String(now/1000+301),edge=String(now/1000-300);
  expect(verify(sign(old),{timestamp:old})).toBe(false);
  expect(verify(sign(future),{timestamp:future})).toBe(false);
  expect(verify(sign(edge),{timestamp:edge})).toBe(true);
 });
 it('accepts any of two signatures during a rotation, comma or space separated',()=>{
  const fresh=signHospedaBody({rawBody:body,timestamp,secret}),stale=signHospedaBody({rawBody:body,timestamp,secret:'previous'});
  expect(verify(`${fresh},${stale}`)).toBe(true);
  expect(verify(`${stale},${fresh}`)).toBe(true);
  expect(verify(`${stale}, ${fresh}`)).toBe(true);
  expect(verify(`${stale} ${fresh}`)).toBe(true);
  expect(verify(`${stale},${stale}`)).toBe(false);
 });
 it('rejects missing or malformed headers and a missing secret',()=>{
  const valid=signHospedaBody({rawBody:body,timestamp,secret});
  for(const header of [null,'',valid.slice(3),'v1=','v1=zz'+valid.slice(5),'v2='+valid.slice(3),'sha256='+valid.slice(3),valid+'00'])expect(verify(header)).toBe(false);
  expect(verify(valid,{timestamp:null})).toBe(false);
  expect(verify(valid,{timestamp:'abc'})).toBe(false);
  expect(verify(valid,{secret:undefined})).toBe(false);
  expect(verify(valid,{secret:''})).toBe(false);
 });
 it('ignores entries of unknown schemes next to a valid v1',()=>{
  expect(verify(`v2=abc,${signHospedaBody({rawBody:body,timestamp,secret})}`)).toBe(true);
 });
});

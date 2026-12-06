import {HOSPEDA_USER_AGENT,hospedaRequestHeaders} from './hospedaConfig';

describe('hospedaRequestHeaders',()=>{
 it('sends the integration key, JSON and a fixed User-Agent instead of Node default',()=>{
  expect(hospedaRequestHeaders({integrationKey:'k-1'})).toEqual({'x-hospeda-integration-key':'k-1',Accept:'application/json','User-Agent':HOSPEDA_USER_AGENT});
  expect(HOSPEDA_USER_AGENT).toMatch(/^HospedaCRM\/\d/);
 });
});

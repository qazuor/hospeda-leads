// @vitest-environment node
import {beforeAll,describe,expect,it} from 'vitest';
import {hospedaIntegrationEnabled,hospedaPullConfig,hospedaWebhookSecret} from './hospedaConfig';

// The processor and the pull import the DB client, which connects lazily: a dummy URL is enough for their pure helpers.
let retryDelayMinutes:typeof import('./hospedaProcessor').retryDelayMinutes;
let pullStartSeq:typeof import('./hospedaPull').pullStartSeq;
beforeAll(async()=>{
 process.env.DATABASE_URL??='postgres://u:p@127.0.0.1:1/x';
 ({retryDelayMinutes}=await import('./hospedaProcessor'));
 ({pullStartSeq}=await import('./hospedaPull'));
});

describe('Hospeda processor helpers',()=>{
 it('backs off 1, 2, 4 … minutes, capped at one hour',()=>{
  expect([1,2,3,4,5,6,7,8,9].map(attempts=>retryDelayMinutes({attempts}))).toEqual([1,2,4,8,16,32,60,60,60]);
 });
 it('re-reads the last 500 seqs on every pull, never below zero',()=>{
  expect(pullStartSeq({lastSeq:0})).toBe(0);
  expect(pullStartSeq({lastSeq:300})).toBe(0);
  expect(pullStartSeq({lastSeq:18452})).toBe(17952);
 });
});

describe('Hospeda configuration',()=>{
 const on={HOSPEDA_INTEGRATION_ENABLED:'1',HOSPEDA_WEBHOOK_SECRET:' s3cret ',HOSPEDA_API_URL:'https://api.example.com/',HOSPEDA_INTEGRATION_KEY:'key'};
 it('is off unless HOSPEDA_INTEGRATION_ENABLED=1',()=>{
  expect(hospedaIntegrationEnabled({})).toBe(false);
  expect(hospedaIntegrationEnabled({HOSPEDA_INTEGRATION_ENABLED:'true'})).toBe(false);
  expect(hospedaWebhookSecret({...on,HOSPEDA_INTEGRATION_ENABLED:'0'})).toBeNull();
  expect(hospedaPullConfig({...on,HOSPEDA_INTEGRATION_ENABLED:undefined})).toBeNull();
 });
 it('needs the secret for push and both URL and key for pull',()=>{
  expect(hospedaWebhookSecret(on)).toBe('s3cret');
  expect(hospedaWebhookSecret({...on,HOSPEDA_WEBHOOK_SECRET:'  '})).toBeNull();
  expect(hospedaPullConfig(on)).toEqual({apiUrl:'https://api.example.com',integrationKey:'key'});
  expect(hospedaPullConfig({...on,HOSPEDA_INTEGRATION_KEY:''})).toBeNull();
  expect(hospedaPullConfig({...on,HOSPEDA_API_URL:'ftp://x'})).toBeNull();
  expect(hospedaPullConfig({...on,HOSPEDA_API_URL:'not a url'})).toBeNull();
 });
});

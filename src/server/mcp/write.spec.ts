// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('../../helpers/db',()=>({db:{}}));
import {z} from 'zod';
import {CrmForbidden} from '../../helpers/crmPermissions';
import {WorkflowError} from '../../helpers/workflowHttp';
import {BusinessFieldsConflict} from '../../helpers/updateBusinessFields';
import {classifyWriteError,McpWriteError,resetWriteRateLimit,takeWriteSlot,WRITE_RATE_LIMIT,writeWrap,type WriteOutcome} from './write';

const pii='Hotel Ñandú 0343 4220000 staff@example.com';
const parse=(result:{content:unknown})=>JSON.parse((result.content as Array<{text:string}>)[0]!.text) as Record<string,unknown>;
/** A database whose transaction runs `outcome` instead of the adapter (the actor query needs a real database). */
const fakeDb=(outcome:()=>Promise<WriteOutcome>)=>({transaction:()=>({execute:outcome})}) as never;
const noop=async():Promise<WriteOutcome>=>({body:{}});
beforeEach(()=>resetWriteRateLimit());
afterEach(()=>vi.restoreAllMocks());

describe('classifyWriteError',()=>{
 it('keeps a classified write error with its extra data',()=>{
  expect(classifyWriteError(new McpWriteError('MERGED','fusionado',{mergedIntoId:'9'}))).toEqual({code:'MERGED',message:'fusionado',extra:{mergedIntoId:'9'}});
 });
 it('lists Zod field paths without values',()=>{
  const error=z.object({phone:z.string().max(3),email:z.string().email()}).safeParse({phone:'0343 4220000',email:'not-an-email'}).error!;
  const result=classifyWriteError(error);
  expect(result.code).toBe('VALIDATION');expect(result.extra.fields).toEqual(['phone','email']);expect(JSON.stringify(result)).not.toMatch(/0343|not-an-email/);
 });
 it.each([
  [new CrmForbidden('Solo un administrador.'),'PERMISSION_DENIED'],
  [new BusinessFieldsConflict('cambió'),'CONFLICT'],
  [new WorkflowError('parecido',409,'DUPLICATE_BLOCKED',{candidates:[]}),'DUPLICATE_DO_NOT_CONTACT'],
  [new WorkflowError('no contactar',409,'DO_NOT_CONTACT'),'DUPLICATE_DO_NOT_CONTACT'],
  [new WorkflowError('ya se usó',409,'REQUEST_KEY_REUSED'),'VALIDATION'],
  [new WorkflowError('El negocio ya no existe.',404),'NOT_FOUND'],
  [new WorkflowError('Email inválido.',400),'VALIDATION'],
  [new WorkflowError('otro conflicto',409),'CONFLICT'],
 ] as const)('maps %s to %s',(error,code)=>{expect(classifyWriteError(error).code).toBe(code);});
 it('turns a plain Error into INTERNAL without its message',()=>{
  const result=classifyWriteError(new Error(pii));
  expect(result.code).toBe('INTERNAL');expect(JSON.stringify(result)).not.toContain('Ñandú');
 });
 it('keeps a domain message on one line, at most 300 characters',()=>{
  const result=classifyWriteError(new WorkflowError(`línea 1\nlínea 2 ${'x'.repeat(400)}`,400));
  expect(result.message).not.toContain('\n');expect(result.message.length).toBeLessThanOrEqual(300);
 });
});

describe('takeWriteSlot',()=>{
 it('allows 30 calls per admin in 10 minutes and frees the window afterwards',()=>{
  const now=1_000_000;
  for(let i=0;i<WRITE_RATE_LIMIT.max;i++)expect(takeWriteSlot({userId:1,now})).toBe(true);
  expect(takeWriteSlot({userId:1,now})).toBe(false);
  expect(takeWriteSlot({userId:2,now})).toBe(true);
  expect(takeWriteSlot({userId:1,now:now+WRITE_RATE_LIMIT.windowMs})).toBe(true);
 });
});

describe('writeWrap',()=>{
 it('returns ok:true with the body and logs only tool, code, duration and business id',async()=>{
  const info=vi.spyOn(console,'info').mockImplementation(()=>{});
  const result=await writeWrap({tool:'crm_update_business',userId:7,run:noop,database:fakeDb(async()=>({accountId:'12',body:{changed:true,business:{id:'12',name:pii}}}))});
  expect(result.isError).toBeUndefined();expect(parse(result)).toMatchObject({ok:true,changed:true});
  const line=JSON.parse(String(info.mock.calls[0]![0]));
  expect(Object.keys(line).sort()).toEqual(['accountId','code','durationMs','event','level','tool']);expect(line).toMatchObject({event:'mcp_write',tool:'crm_update_business',code:'OK',accountId:'12'});
 });
 it('maps a domain failure to its code and never logs the message',async()=>{
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const result=await writeWrap({tool:'crm_save_contact',userId:7,run:noop,database:fakeDb(async()=>{throw new McpWriteError('DUPLICATE_DO_NOT_CONTACT',pii,{matches:[]});})});
  expect(result.isError).toBe(true);expect(parse(result)).toMatchObject({ok:false,code:'DUPLICATE_DO_NOT_CONTACT',matches:[]});
  expect(warn.mock.calls.map(c=>String(c[0])).join()).not.toMatch(/Ñandú|0343|@/);
 });
 it('logs mcp_write_error with INTERNAL only for an unclassified error',async()=>{
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  const result=await writeWrap({tool:'crm_create_business',userId:7,run:noop,database:fakeDb(async()=>{throw new Error(pii);})});
  expect(parse(result)).toMatchObject({ok:false,code:'INTERNAL'});expect(JSON.stringify(result)).not.toContain('Ñandú');
  const line=JSON.parse(String(error.mock.calls[0]![0]));expect(line).toMatchObject({event:'mcp_write_error',code:'INTERNAL'});expect(JSON.stringify(line)).not.toMatch(/Ñandú|0343|@/);
 });
 it('refuses with RATE_LIMITED without opening a transaction',async()=>{
  vi.spyOn(console,'info').mockImplementation(()=>{});vi.spyOn(console,'warn').mockImplementation(()=>{});
  const run=vi.fn(async()=>({body:{}}));
  for(let i=0;i<WRITE_RATE_LIMIT.max;i++)await writeWrap({tool:'crm_update_business',userId:9,run:noop,database:fakeDb(run)});
  const refused=await writeWrap({tool:'crm_update_business',userId:9,run:noop,database:fakeDb(run)});
  expect(parse(refused)).toMatchObject({ok:false,code:'RATE_LIMITED'});expect(run).toHaveBeenCalledTimes(WRITE_RATE_LIMIT.max);
 });
});

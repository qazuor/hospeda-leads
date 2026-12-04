// @vitest-environment node
import {afterEach,describe,expect,it,vi} from 'vitest';
vi.mock('../../helpers/db',()=>({db:{}}));
vi.mock('../../helpers/getServerUserSession',()=>({getServerUserSession:vi.fn()}));
import type {JSONRPCMessage} from '@modelcontextprotocol/sdk/types.js';
import {config} from './config';
import {mcpRoutes} from './routes';
import {gateWriteCalls,writeDenial,writeDeniedResult,writeToolNames} from './writeGate';

const secret='unit-test-client-secret-that-is-long-enough';
const original={...process.env};
afterEach(()=>{vi.restoreAllMocks();process.env={...original};});
function setup(write?:'1'){process.env.CRM_MCP_ENABLED='1';process.env.PUBLIC_APP_URL='https://crm.example';process.env.CRM_MCP_DATABASE_URL='postgres://reader:password@db.example/crm';process.env.CRM_MCP_CLIENT_ID='client';process.env.CRM_MCP_CLIENT_SECRET=secret;process.env.CRM_MCP_TOKEN_SECRET=secret;if(write)process.env.CRM_MCP_WRITE_ENABLED=write;else delete process.env.CRM_MCP_WRITE_ENABLED;return config()!;}
const parse=(result:{content:unknown})=>JSON.parse((result.content as Array<{text:string}>)[0]!.text) as {ok:boolean;code:string;message:string};

describe('writeDenial',()=>{
 it.each([[false,['crm.read'],'MCP_WRITE_DISABLED'],[false,['crm.read','crm.write'],'MCP_WRITE_DISABLED'],[true,['crm.read'],'MCP_SCOPE_MISSING'],[true,['crm.read','crm.write'],null]] as const)('writeEnabled=%s scopes=%j → %s',(writeEnabled,scopes,expected)=>{
  expect(writeDenial({writeEnabled,scopes})).toBe(expected);
 });
});

describe('writeDeniedResult',()=>{
 it('reports a disabled flag without an auth challenge',()=>{
  const result=writeDeniedResult({code:'MCP_WRITE_DISABLED',origin:'https://crm.example'});
  expect(result.isError).toBe(true);expect(result._meta).toBeUndefined();expect(parse(result)).toMatchObject({ok:false,code:'MCP_WRITE_DISABLED'});
 });
 it('asks to re-link with crm.read crm.write when the scope is missing',()=>{
  const result=writeDeniedResult({code:'MCP_SCOPE_MISSING',origin:'https://crm.example'});
  expect(parse(result)).toMatchObject({ok:false,code:'MCP_SCOPE_MISSING'});expect(parse(result).message).toMatch(/volvé a vincular/i);
  const challenge=(result._meta?.['mcp/www_authenticate'] as string[])[0]!;
  expect(challenge).toContain('resource_metadata="https://crm.example/.well-known/oauth-protected-resource/mcp"');expect(challenge).toContain('error="insufficient_scope"');expect(challenge).toContain('scope="crm.read crm.write"');expect(challenge).toMatch(/^[\x20-\x7E]+$/);expect(challenge).toContain('error_description="Re-link ChatGPT and accept write access"');
 });
});

describe('gateWriteCalls',()=>{
 const fakeTransport=()=>{const delivered:JSONRPCMessage[]=[],sent:JSONRPCMessage[]=[];const transport={onmessage:(m:JSONRPCMessage)=>{delivered.push(m);},send:async(m:JSONRPCMessage)=>{sent.push(m);}};return {transport,delivered,sent};};
 it.each(writeToolNames)('answers a call to %s without reaching the server',name=>{
  vi.spyOn(console,'warn').mockImplementation(()=>{});
  const {transport,delivered,sent}=fakeTransport();gateWriteCalls({transport:transport as never,denial:'MCP_SCOPE_MISSING',origin:'https://crm.example'});
  transport.onmessage({jsonrpc:'2.0',id:9,method:'tools/call',params:{name,arguments:{}}});
  expect(delivered).toEqual([]);expect(sent).toEqual([{jsonrpc:'2.0',id:9,result:writeDeniedResult({code:'MCP_SCOPE_MISSING',origin:'https://crm.example'})}]);
 });
 it('passes reads, lists and notifications through',()=>{
  const {transport,delivered,sent}=fakeTransport();gateWriteCalls({transport:transport as never,denial:'MCP_WRITE_DISABLED',origin:'https://crm.example'});
  const messages:JSONRPCMessage[]=[{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'crm_overview',arguments:{}}},{jsonrpc:'2.0',id:2,method:'tools/list'},{jsonrpc:'2.0',method:'notifications/initialized'}];
  for(const m of messages)transport.onmessage(m);
  expect(delivered).toEqual(messages);expect(sent).toEqual([]);
 });
});

describe('MCP route write gating',()=>{
 const post=(cfgScopes:string[],body:unknown)=>mcpRoutes({checkAccess:async()=>({userId:7,scopes:cfgScopes})}).fetch(new Request('https://crm.example/mcp',{method:'POST',headers:{host:'crm.example',accept:'application/json, text/event-stream','content-type':'application/json','mcp-protocol-version':'2025-06-18'},body:JSON.stringify(body)}));
 const batch=[{jsonrpc:'2.0',id:1,method:'tools/list'},{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'crm_create_business',arguments:{name:'X'}}}];
 type Reply={id:number;result:{tools?:Array<{name:string}>;isError?:boolean;content?:unknown;_meta?:Record<string,unknown>}};
 it('answers MCP_WRITE_DISABLED in a batch while the flag is off and lists only read tools',async()=>{
  setup();vi.spyOn(console,'warn').mockImplementation(()=>{});
  const replies=await (await post(['crm.read','crm.write'],batch)).json() as Reply[];
  const list=replies.find(r=>r.id===1)!,call=replies.find(r=>r.id===2)!;
  expect(list.result.tools!.map(t=>t.name)).toHaveLength(12);expect(list.result.tools!.some(t=>writeToolNames.includes(t.name as never))).toBe(false);
  expect(call.result.isError).toBe(true);expect(parse(call.result as {content:unknown}).code).toBe('MCP_WRITE_DISABLED');expect(call.result._meta).toBeUndefined();
 });
 it('answers MCP_SCOPE_MISSING with a re-link challenge for a crm.read token while the flag is on',async()=>{
  setup('1');vi.spyOn(console,'warn').mockImplementation(()=>{});
  const reply=await (await post(['crm.read'],batch[1])).json() as Reply;
  expect(reply.result.isError).toBe(true);expect(parse(reply.result as {content:unknown}).code).toBe('MCP_SCOPE_MISSING');expect(reply.result._meta?.['mcp/www_authenticate']).toBeDefined();
 });
 it('registers the four write tools and lets a crm.write token reach them when the flag is on',async()=>{
  setup('1');
  const replies=await (await post(['crm.read','crm.write'],batch)).json() as Reply[];
  const list=replies.find(r=>r.id===1)!,call=replies.find(r=>r.id===2)!;
  const names=list.result.tools!.map(t=>t.name);
  expect(names).toHaveLength(16);expect(names).toEqual(expect.arrayContaining([...writeToolNames]));
  // The SDK validated the input of the registered tool (rubro is required): the gate did not intercept and the tool exists.
  expect(call.result.isError).toBe(true);const text=JSON.stringify(call.result.content);expect(text).toContain('Input validation error');expect(text).not.toContain('not found');
 });
});

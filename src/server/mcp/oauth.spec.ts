// @vitest-environment node
import {afterEach,describe,expect,it,vi} from 'vitest';
import {SignJWT} from 'jose';
const chain={innerJoin:()=>chain,select:()=>chain,where:()=>chain,executeTakeFirst:async()=>({id:7})};
vi.mock('../../helpers/db',()=>({db:{selectFrom:()=>chain}}));
vi.mock('../../helpers/getServerUserSession',()=>({getServerUserSession:vi.fn(async()=>({user:{id:7,role:'admin'}}))}));
import {config} from './config';
import {access,accessScope,authMetadata,authorize,authorizeParams,resourceMetadata} from './oauth';

const secret='unit-test-client-secret-that-is-long-enough';
const original={...process.env};
afterEach(()=>{process.env={...original};});
function setup(write?:'1'|'0'){process.env.CRM_MCP_ENABLED='1';process.env.PUBLIC_APP_URL='https://crm.example';process.env.CRM_MCP_DATABASE_URL='postgres://reader:password@db.example/crm';process.env.CRM_MCP_CLIENT_ID='client';process.env.CRM_MCP_CLIENT_SECRET=secret;process.env.CRM_MCP_TOKEN_SECRET=secret;process.env.CRM_MCP_REDIRECT_URIS='https://chatgpt.com/connector_platform_oauth_redirect';if(write)process.env.CRM_MCP_WRITE_ENABLED=write;else delete process.env.CRM_MCP_WRITE_ENABLED;return config()!;}
const authorizeUrl=(scope?:string)=>{const u=new URL('https://crm.example/mcp/oauth/authorize');const p={client_id:'client',redirect_uri:'https://chatgpt.com/connector_platform_oauth_redirect',response_type:'code',resource:'https://crm.example/mcp',code_challenge_method:'S256',code_challenge:'a'.repeat(43),state:'s',...(scope===undefined?{}:{scope})};for(const [k,v] of Object.entries(p))u.searchParams.set(k,v);return u;};
const signAccess=(payload:Record<string,unknown>)=>new SignJWT(payload).setProtectedHeader({alg:'HS256'}).setIssuer('https://crm.example').setAudience('https://crm.example/mcp').setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+600).sign(new TextEncoder().encode(secret));

describe('MCP OAuth with CRM_MCP_WRITE_ENABLED unset (compatibility)',()=>{
 it('keeps the authorization server metadata exactly as before',()=>{
  expect(authMetadata(setup())).toEqual({issuer:'https://crm.example',authorization_endpoint:'https://crm.example/mcp/oauth/authorize',token_endpoint:'https://crm.example/mcp/oauth/token',revocation_endpoint:'https://crm.example/mcp/oauth/revoke',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],token_endpoint_auth_methods_supported:['client_secret_basic','client_secret_post'],code_challenge_methods_supported:['S256'],scopes_supported:['crm.read','offline_access'],authorization_response_iss_parameter_supported:true});
 });
 it('keeps the protected resource metadata exactly as before',()=>{
  expect(resourceMetadata(setup())).toEqual({resource:'https://crm.example/mcp',authorization_servers:['https://crm.example'],scopes_supported:['crm.read'],bearer_methods_supported:['header']});
 });
 it.each([[undefined,'crm.read'],['crm.read','crm.read'],['crm.read offline_access','crm.read offline_access']])('accepts the read scopes %s',(requested,stored)=>{
  expect(authorizeParams(setup(),authorizeUrl(requested)).scope).toBe(stored);
 });
 it.each(['crm.read crm.write','crm.read crm.write offline_access','offline_access','crm.read other'])('rejects %s',requested=>{
  expect(()=>authorizeParams(setup(),authorizeUrl(requested))).toThrow('Invalid scope/state');
 });
 it('treats CRM_MCP_WRITE_ENABLED=0 as unset',()=>{
  const cfg=setup('0');expect(cfg.writeEnabled).toBe(false);expect(()=>authorizeParams(cfg,authorizeUrl('crm.read crm.write'))).toThrow('Invalid scope/state');expect(authMetadata(cfg).scopes_supported).toEqual(['crm.read','offline_access']);
 });
 it('shows the read-only consent copy',async()=>{
  const text=await (await authorize(setup(),new Request(authorizeUrl('crm.read offline_access')))).text();
  expect(text).toContain('<title>Acceso de lectura al CRM</title>');expect(text).toContain('No podrá editar, fusionar, borrar ni enviar mensajes.');expect(text).toContain('Autorizar lectura</button>');expect(text).not.toContain('crear y editar');
 });
});

describe('MCP OAuth with CRM_MCP_WRITE_ENABLED=1',()=>{
 it('advertises crm.write',()=>{
  const cfg=setup('1');expect(authMetadata(cfg).scopes_supported).toEqual(['crm.read','crm.write','offline_access']);expect(resourceMetadata(cfg).scopes_supported).toEqual(['crm.read','crm.write']);
 });
 it.each([[undefined,'crm.read'],['crm.read offline_access','crm.read offline_access'],['crm.read crm.write offline_access','crm.read crm.write offline_access']])('accepts %s',(requested,stored)=>{
  expect(authorizeParams(setup('1'),authorizeUrl(requested)).scope).toBe(stored);
 });
 it.each(['crm.write','crm.write offline_access','crm.read crm.admin'])('still requires crm.read and known scopes: %s',requested=>{
  expect(()=>authorizeParams(setup('1'),authorizeUrl(requested))).toThrow('Invalid scope/state');
 });
 it('shows the write consent copy only when crm.write is requested',async()=>{
  const cfg=setup('1');
  const write=await (await authorize(cfg,new Request(authorizeUrl('crm.read crm.write offline_access')))).text();
  expect(write).toContain('ChatGPT podrá crear y editar negocios y personas y cambiar responsables, con tu aprobación en cada caso. No podrá borrar, archivar, fusionar, cambiar «No contactar», confirmar ventas ni enviar mensajes.');expect(write).toContain('Autorizar lectura y escritura</button>');
  const read=await (await authorize(cfg,new Request(authorizeUrl('crm.read offline_access')))).text();
  expect(read).toContain('No podrá editar, fusionar, borrar ni enviar mensajes.');expect(read).not.toContain('crear y editar');
 });
});

describe('MCP access token scopes',()=>{
 it.each([['crm.read offline_access','crm.read'],['crm.read','crm.read'],['crm.read crm.write offline_access','crm.read crm.write'],['crm.write crm.read','crm.read crm.write']])('signs %s as %s',(consented,signed)=>{
  expect(accessScope(consented)).toBe(signed);
 });
 it('accepts a legacy access token whose scope is the constant crm.read',async()=>{
  expect(await access(setup(),await signAccess({kind:'access',userId:7,scope:'crm.read'}))).toEqual({userId:7,scopes:['crm.read']});
 });
 it('accepts a write access token and returns its scopes',async()=>{
  expect(await access(setup('1'),await signAccess({kind:'access',userId:7,scope:'crm.read crm.write'}))).toEqual({userId:7,scopes:['crm.read','crm.write']});
 });
 it.each([[{kind:'access',userId:7,scope:'crm.write'}],[{kind:'access',userId:7}],[{kind:'access',userId:7,scope:['crm.read']}],[{kind:'refresh',userId:7,scope:'crm.read'}],[{kind:'access',userId:'7',scope:'crm.read'}]])('rejects %j',async payload=>{
  await expect(access(setup('1'),await signAccess(payload))).rejects.toMatchObject({code:'MCP_AUTH_INVALID'});
 });
});

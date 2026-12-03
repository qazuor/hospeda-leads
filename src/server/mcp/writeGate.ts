import {isJSONRPCRequest,type CallToolResult,type JSONRPCMessage} from '@modelcontextprotocol/sdk/types.js';
import type {Transport} from '@modelcontextprotocol/sdk/shared/transport.js';
import {scope,writeScope} from './config';
import {logLine} from '../observability';
/**
 * Names of the admin write tools (spec 112, D3). Routes register exactly these only when writing is allowed;
 * otherwise `gateWriteCalls` answers any `tools/call` to them with a clear error instead of "tool not found".
 */
export const writeToolNames=['crm_create_business','crm_update_business','crm_reassign_business','crm_save_contact'] as const;
export type WriteToolName=typeof writeToolNames[number];
export type WriteDenial='MCP_WRITE_DISABLED'|'MCP_SCOPE_MISSING';
export const isWriteTool=(name:unknown):name is WriteToolName=>writeToolNames.includes(name as WriteToolName);
/** Why a request may not write: flag off wins over a missing scope. `null` means write tools may be registered. */
export function writeDenial({writeEnabled,scopes}:{readonly writeEnabled:boolean;readonly scopes:readonly string[]}):WriteDenial|null{return !writeEnabled?'MCP_WRITE_DISABLED':scopes.includes(writeScope)?null:'MCP_SCOPE_MISSING';}
const messages:Record<WriteDenial,string>={MCP_WRITE_DISABLED:'La escritura desde el asistente está deshabilitada en el CRM. No se guardó nada; hacé el cambio desde el CRM o pedile al administrador que la habilite.',MCP_SCOPE_MISSING:'Esta conexión no tiene permiso de escritura. No se guardó nada; volvé a vincular ChatGPT con el CRM y aceptá el acceso de escritura.'};
/** Tool result for a denied write call (Spanish text for the model). A missing scope carries `_meta["mcp/www_authenticate"]` so ChatGPT can offer to re-link with `crm.read crm.write`; the challenge stays ASCII (RFC 6750 §3). */
export function writeDeniedResult({code,origin}:{readonly code:WriteDenial;readonly origin:string}):CallToolResult{
 const result:CallToolResult={isError:true,content:[{type:'text',text:JSON.stringify({ok:false,code,message:messages[code]})}]};
 if(code==='MCP_WRITE_DISABLED')return result;
 return {...result,_meta:{'mcp/www_authenticate':[`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", error="insufficient_scope", scope="${scope} ${writeScope}", error_description="Re-link ChatGPT and accept write access"`]}};
}
/**
 * Intercepts every JSON-RPC request (single or batch) between the transport and the server: a `tools/call` to a write
 * tool is answered with `writeDeniedResult` and never reaches the server. Call after `server.connect(transport)`.
 */
export function gateWriteCalls({transport,denial,origin}:{readonly transport:Pick<Transport,'onmessage'|'send'>;readonly denial:WriteDenial;readonly origin:string}){
 const deliver=transport.onmessage;
 transport.onmessage=<T extends JSONRPCMessage>(message:T,extra?:Parameters<NonNullable<Transport['onmessage']>>[1])=>{
  if(isJSONRPCRequest(message)&&message.method==='tools/call'&&isWriteTool(message.params?.name)){
   logLine('warn',{event:'mcp_write_denied',code:denial,tool:message.params.name});
   void transport.send({jsonrpc:'2.0',id:message.id,result:writeDeniedResult({code:denial,origin})}).catch(()=>logLine('error',{event:'mcp_write_denied_send_failed',code:denial}));
   return;
  }
  deliver?.(message,extra);
 };
}

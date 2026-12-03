import {render,screen} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MantineProvider} from '@mantine/core';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {McpDiagnostics} from './McpDiagnostics';
vi.mock('../endpoints/mcp_diagnostics.schema',()=>({getMcpDiagnostics:vi.fn()}));
import {getMcpDiagnostics,type McpDiagnostics as Diagnostics} from '../endpoints/mcp_diagnostics.schema';
const base:Diagnostics={enabled:true,configOk:true,grantsComplete:false,missingTables:['crm_verticals'],excessiveGrants:['users.email'],readerConnection:'grants_incomplete',lastTokenIssuedAt:null,url:'https://crm.example/mcp',clientId:'hospeda-chatgpt',redirectUri:'https://chatgpt.com/connector_platform_oauth_redirect',scopes:['crm.read','offline_access'],writeEnabled:false};
beforeEach(()=>{Object.defineProperty(window,'matchMedia',{writable:true,value:vi.fn().mockReturnValue({matches:false,media:'',onchange:null,addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:vi.fn()})});vi.mocked(getMcpDiagnostics).mockResolvedValue(base)});
const view=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient()}><McpDiagnostics/></QueryClientProvider></MantineProvider>);
describe('McpDiagnostics',()=>{
 it('shows missing and excessive grants without secrets',async()=>{view();expect(await screen.findByText(/Faltan: crm_verticals/)).toBeTruthy();expect(screen.getByText(/excessive_grant: users\.email/)).toBeTruthy();expect(screen.getByText('https://crm.example/mcp')).toBeTruthy();expect(screen.queryByText('test-secret-value')).toBeNull()});
 it('shows writing disabled without the re-link hint',async()=>{view();expect(await screen.findByText('Deshabilitada')).toBeTruthy();expect(screen.queryByText(/volvé a vincularlo/)).toBeNull()});
 it('shows writing enabled and how to re-link ChatGPT',async()=>{vi.mocked(getMcpDiagnostics).mockResolvedValue({...base,writeEnabled:true,scopes:['crm.read','crm.write','offline_access']});view();expect(await screen.findByText('Habilitada')).toBeTruthy();expect(screen.getByText(/volvé a vincularlo/)).toBeTruthy();expect(screen.getAllByText('crm.read crm.write offline_access')).toHaveLength(2)});
});

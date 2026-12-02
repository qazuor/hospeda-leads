import {describe,expect,it} from 'vitest';
import {inboxBusinessesInput,inboxThreadInput} from './inbox.schema';
import {decodeInboxCursor,encodeInboxCursor} from './inboxPure';

describe('inbox schemas and cursor',()=>{
 it('applies list defaults and rejects excessive limits',()=>{expect(inboxBusinessesInput.parse({}).limit).toBe(40);expect(()=>inboxBusinessesInput.parse({limit:'101'})).toThrow();});
 it('accepts only includeVoided=1 on the thread input',()=>{expect(inboxThreadInput.parse({accountId:'4',channel:'email',includeVoided:'1'}).includeVoided).toBe('1');expect(inboxThreadInput.safeParse({accountId:'4',channel:'email',includeVoided:'true'}).success).toBe(false);});
 it('ignores a legacy management id on the thread input (spec 111)',()=>{expect(inboxThreadInput.parse({accountId:'4',leadId:'7',channel:'email'})).not.toHaveProperty('leadId');});
 it('validates the thread input',()=>{expect(inboxThreadInput.safeParse({accountId:'4',channel:'email'}).success).toBe(true);});
 it('rejects malformed cursors and mismatched cursor id kinds',()=>{expect(()=>decodeInboxCursor('invalid')).toThrow('Cursor inválido.');expect(()=>encodeInboxCursor({at:new Date().toISOString(),id:'not-a-uuid',kind:'in'})).toThrow();});
 it('round trips microsecond cursors',()=>{const value={at:'2026-10-25T12:00:00.123456Z',id:'42',kind:'business' as const};expect(decodeInboxCursor(encodeInboxCursor(value))).toEqual(value);});
 it('round trips an opaque cursor and rejects malformed cursors',()=>{const value={at:'2026-10-25T12:00:00.000Z',id:'00000000-0000-4000-8000-000000000007',kind:'in' as const};expect(decodeInboxCursor(encodeInboxCursor(value))).toEqual(value);expect(()=>decodeInboxCursor('broken')).toThrow('Cursor inválido.');});
});

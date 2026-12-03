// @vitest-environment node
import {describe,expect,it} from 'vitest';
import type {Selectable} from 'kysely';
import type {CrmAccounts} from './schema';
import {journalMetadata,recordingKysely,type RecordedQuery} from './recordingKysely.testutil';
import {updateBusinessFields,updateBusinessResponsibleForLockedAccounts} from './updateBusinessFields';
import {setAccountClassifications} from './accountClassification';

const account={id:'5',nombre:'Hotel Sol',ciudad:'Colón',assignedUserEmail:'ana@example.com',deletedAt:null,archivedAt:null,mergedIntoId:null,doNotContact:false,referredToLeandro:false,referralMode:null,referredOriginalOwnerEmail:null,tipo:null,subtipo:null} as unknown as Selectable<CrmAccounts>;
const admin={email:'admin@example.com',displayName:'Admin',role:'admin' as const};
/** Rows for the journal writers: the business (also as the updated row), an active catalog vertical and an active seller. */
const respond=(q:RecordedQuery):readonly unknown[]=>{
 if(q.sql.startsWith('update "crmAccounts"')&&q.sql.includes('returning'))return [{...account,assignedUserEmail:'luis@example.com'}];
 if(q.sql.startsWith('select * from "crmAccounts"')||q.sql.startsWith('select "id" from "crmAccounts"'))return [account];
 if(q.sql.includes('from "crmVerticals"'))return [{id:'1',name:'Alojamiento'}];
 if(q.sql.includes('from "users"'))return [{email:'luis@example.com',role:'user'}];
 return [];
};
const run=async(write:(trx:Parameters<typeof updateBusinessFields>[0])=>Promise<unknown>)=>{const fake=recordingKysely({respond});await fake.db.transaction().execute(write);return journalMetadata(fake.queries);};

describe('via in the journal (spec 112 D8)',()=>{
 it.each([
  ['updateBusinessResponsibleForLockedAccounts',(actor:typeof admin&{via?:'mcp'})=>run(trx=>updateBusinessResponsibleForLockedAccounts(trx,[account],'luis@example.com',actor,{notifyAssignee:false}))],
  ['setAccountClassifications',(actor:typeof admin&{via?:'mcp'})=>run(trx=>setAccountClassifications({trx,accountId:'5',pairs:[{tipo:'Alojamiento',subtipo:null}],actor,reason:'account_save'}))],
 ] as const)('%s adds via only when the actor carries it',async(_name,write)=>{
  // Act
  const [withVia,without]=[await write({...admin,via:'mcp'}),await write(admin)];
  // Assert
  expect(withVia).toHaveLength(1);expect(withVia[0]).toMatchObject({via:'mcp'});
  expect(without).toHaveLength(1);expect(without[0]).not.toHaveProperty('via');
 });
 it('updateBusinessFields keeps the before/after metadata and adds via:mcp',async()=>{
  // Act
  const [withVia]=await run(trx=>updateBusinessFields(trx,['5'],{ciudad:'Concordia'},{...admin,via:'mcp'}));
  // Assert
  expect(Object.keys(withVia!)).toEqual(['before','after','via']);
  expect(withVia!.via).toBe('mcp');
 });
});

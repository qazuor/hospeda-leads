// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import superjson from 'superjson';
import type {RecordedQuery} from '../helpers/recordingKysely.testutil';

const state=vi.hoisted(()=>({queries:[] as RecordedQuery[],respond:(_q:RecordedQuery):readonly unknown[]=>[],user:{id:7,email:'ana@example.com',displayName:'Ana',role:'user' as 'admin'|'user'}}));
vi.mock('../helpers/db',async()=>{const {recordingKysely}=await import('../helpers/recordingKysely.testutil');const fake=recordingKysely({respond:q=>state.respond(q)});state.queries=fake.queries;return {db:fake.db};});
vi.mock('../helpers/getServerUserSession',()=>({getServerUserSession:async()=>({user:state.user})}));
const {post,saveContact}=await import('./commercial');
const {db}=await import('../helpers/db');
const {journalMetadata}=await import('../helpers/recordingKysely.testutil');

const now=new Date('2026-12-03T12:00:00.000Z');
const account={id:'5',nombre:'Hotel Sol',ciudad:'Colón',assignedUserEmail:'ana@example.com',deletedAt:null,archivedAt:null,mergedIntoId:null,doNotContact:false,referredToLeandro:false,referralMode:null,referredOriginalOwnerEmail:null};
const contact=(over:Record<string,unknown>)=>({id:'40',accountId:'5',name:'Juan',position:null,phone:null,email:null,preferredChannel:null,isPrimary:false,notes:null,deletedAt:null,...over});
/** Scripted rows: the business, the person being edited (`old`), the current primary people, and the saved row echoing what was written. */
const script=({old,primaries=[]}:{old?:Record<string,unknown>;primaries?:Record<string,unknown>[]})=>(q:RecordedQuery):readonly unknown[]=>{
 if(q.sql.startsWith('select * from "crmAccounts"'))return [account];
 if(q.sql.startsWith('select * from "crmContacts"')&&q.sql.includes('"isPrimary" =' ))return primaries;
 if(q.sql.startsWith('select * from "crmContacts"'))return old?[old]:[];
 if(q.sql.startsWith('insert into "crmContacts"'))return [contact({id:'41',name:q.parameters[1],isPrimary:true})];
 if(q.sql.startsWith('update "crmContacts" set "accountId"'))return [contact({...old,name:q.parameters[1]})];
 return [];
};
const send=async(body:Record<string,unknown>)=>{const response=await post(new Request('http://crm.test/_api/commercial',{method:'POST',body:superjson.stringify(body)}));return {status:response.status,body:superjson.parse<Record<string,unknown>>(await response.text())};};
const statements=()=>state.queries.map(q=>q.sql);

describe('contact_save through POST /_api/commercial (regression for the saveContact extraction)',()=>{
 beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);state.queries.length=0;state.user={id:7,email:'ana@example.com',displayName:'Ana',role:'user'};});
 afterEach(()=>{vi.useRealTimers();});
 it('adds a primary person: unmarks the previous primary, inserts, and journals both',async()=>{
  // Arrange
  state.respond=script({primaries:[contact({id:'39',name:'Marta',isPrimary:true})]});
  // Act
  const result=await send({action:'contact_save',accountId:'5',name:'Juan',phone:'3447 400 200',isPrimary:true});
  // Assert
  expect(result).toEqual({status:200,body:{id:'41'}});
  expect(statements()).toEqual([
   "select set_config('crm.actor_email',$1,true)",
   'SELECT id FROM crm_accounts WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',
   'select * from "crmAccounts" where "id" = $1',
   'select * from "crmContacts" where "accountId" = $1 and "isPrimary" = $2 and "deletedAt" is null',
   'update "crmContacts" set "isPrimary" = $1, "updatedAt" = $2 where "accountId" = $3 and "isPrimary" = $4',
   'insert into "crmCommercialJournal" ("accountId", "contactId", "action", "actorEmail", "actorName", "metadata") values ($1, $2, $3, $4, $5, $6)',
   'insert into "crmContacts" ("accountId", "name", "position", "phone", "email", "preferredChannel", "isPrimary", "notes", "updatedAt") values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *',
   'insert into "crmCommercialJournal" ("accountId", "contactId", "action", "actorEmail", "actorName", "metadata") values ($1, $2, $3, $4, $5, $6)',
  ]);
  expect(state.queries[6]!.parameters).toEqual(['5','Juan',null,'3447 400 200',null,null,true,null,now]);
  const journals=state.queries.filter(q=>q.sql.startsWith('insert into "crmCommercialJournal"'));
  expect(journals.map(q=>q.parameters.slice(0,5))).toEqual([['5','39','contact_primary_changed','ana@example.com','Ana'],['5','41','contact_created','ana@example.com','Ana']]);
  const [primary,created]=journalMetadata(state.queries);
  expect(primary).toEqual({before:contact({id:'39',name:'Marta',isPrimary:true}),after:contact({id:'39',name:'Marta',isPrimary:false})});
  expect(created).toEqual({before:null,after:contact({id:'41',name:'Juan',isPrimary:true})});
 });
 it('edits a person and keeps the «Entendido» acknowledgement only in the journal',async()=>{
  // Arrange
  const old=contact({phone:'111111'});
  state.respond=script({old});
  // Act
  const result=await send({action:'contact_save',accountId:'5',id:'40',name:'Juan Pérez',phone:'222222',isPrimary:false,personPhoneDncAcknowledged:true});
  // Assert
  expect(result).toEqual({status:200,body:{id:'40'}});
  expect(statements().slice(3)).toEqual([
   'select * from "crmContacts" where "id" = $1 and "accountId" = $2 and "deletedAt" is null',
   'update "crmContacts" set "accountId" = $1, "name" = $2, "position" = $3, "phone" = $4, "email" = $5, "preferredChannel" = $6, "isPrimary" = $7, "notes" = $8, "updatedAt" = $9 where "id" = $10 returning *',
   'insert into "crmCommercialJournal" ("accountId", "contactId", "action", "actorEmail", "actorName", "metadata") values ($1, $2, $3, $4, $5, $6)',
  ]);
  expect(state.queries[4]!.parameters).toEqual(['5','Juan Pérez',null,'222222',null,null,false,null,now,'40']);
  expect(state.queries[5]!.parameters.slice(0,5)).toEqual(['5','40','contact_updated','ana@example.com','Ana']);
  expect(journalMetadata(state.queries)).toEqual([{before:old,after:{...contact({phone:'111111',name:'Juan Pérez'}),personPhoneDncAcknowledged:true}}]);
 });
 it('refuses a person that is no longer in the business with 404 and writes nothing',async()=>{
  // Arrange
  state.respond=script({});
  // Act
  const result=await send({action:'contact_save',accountId:'5',id:'40',name:'Juan'});
  // Assert
  expect(result.status).toBe(404);
  expect(statements().some(s=>s.startsWith('insert')||s.startsWith('update'))).toBe(false);
 });
 it('refuses a seller on another seller\'s business with 403',async()=>{
  // Arrange
  state.respond=script({});state.user={id:8,email:'otra@example.com',displayName:'Otra',role:'user'};
  // Act
  const result=await send({action:'contact_save',accountId:'5',name:'Juan'});
  // Assert
  expect(result.status).toBe(403);
  expect(statements().some(s=>s.startsWith('insert')||s.startsWith('update'))).toBe(false);
 });
});

describe('saveContact (spec 112 block A)',()=>{
 beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);state.queries.length=0;});
 afterEach(()=>{vi.useRealTimers();});
 const admin={id:1,email:'admin@example.com',displayName:'Admin',role:'admin' as const};
 it('marks every journal row with via:mcp when the actor carries it',async()=>{
  // Arrange
  state.respond=script({primaries:[contact({id:'39',name:'Marta',isPrimary:true})]});
  // Act
  const result=await db.transaction().execute(trx=>saveContact(trx,{...admin,via:'mcp'},{action:'contact_save',accountId:'5',name:'Juan',isPrimary:true}));
  // Assert
  expect(result).toEqual({id:'41'});
  expect(journalMetadata(state.queries).map(m=>m.via)).toEqual(['mcp','mcp']);
 });
 it('writes no via key when the actor does not carry it',async()=>{
  // Arrange
  state.respond=script({primaries:[contact({id:'39',name:'Marta',isPrimary:true})]});
  // Act
  await db.transaction().execute(trx=>saveContact(trx,admin,{action:'contact_save',accountId:'5',name:'Juan',isPrimary:true}));
  // Assert
  const metadata=journalMetadata(state.queries);
  expect(metadata).toHaveLength(2);
  for(const m of metadata)expect(m).not.toHaveProperty('via');
 });
});

import {describe,it,expect} from 'vitest';
import {Kysely,PostgresAdapter,PostgresIntrospector,PostgresQueryCompiler} from 'kysely';
import {businessSearchSql,businessTableSource,ownBusinessSql} from './businessTable';

const k=new Kysely<unknown>({dialect:{createAdapter:()=>new PostgresAdapter(),createDriver:()=>({init:async()=>{},acquireConnection:async()=>{throw new Error('unused')},beginTransaction:async()=>{},commitTransaction:async()=>{},rollbackTransaction:async()=>{},releaseConnection:async()=>{},destroy:async()=>{}}),createIntrospector:db=>new PostgresIntrospector(db),createQueryCompiler:()=>new PostgresQueryCompiler()}});

describe('business projection (spec 111)',()=>{
  it('reads only crm_accounts and its satellites, never leads',()=>{
    // Arrange / Act
    const {sql,parameters}=businessTableSource().compile(k);
    // Assert
    expect(sql).toContain('from crm_accounts a');
    expect(sql).not.toMatch(/\bleads\b/);
    expect(sql).toContain('a.status as business_status');
    expect(sql).toContain('(a.verified_at is not null) as verified');
    expect(sql).toContain('a.no_answer_streak');
    expect(sql).toContain('crm_messages');
    expect(parameters).toContain(false);
  });
  it('scopes the next task to the seller when given',()=>{
    const {sql,parameters}=businessTableSource({nextTaskAssignee:'seller@example.com'}).compile(k);
    expect(sql).toContain('t.assigned_user_email=');
    expect(parameters).toContain('seller@example.com');
    expect(businessTableSource().compile(k).sql).not.toContain('t.assigned_user_email=');
  });
  it('includes the trash only on request',()=>{
    expect(businessTableSource({includeDeleted:true}).compile(k).parameters).toContain(true);
  });
  it('builds the own-business condition with the referral rule',()=>{
    const {sql,parameters}=ownBusinessSql({email:'a@example.com'}).compile(k);
    expect(sql).toContain('b.referred_to_leandro and b.referred_original_owner_email=');
    expect(parameters).toEqual(['a@example.com','a@example.com']);
  });
  it('searches business columns, people and notes by id sets',()=>{
    const {sql}=businessSearchSql('Ñandú').compile(k);
    expect(sql).toContain('crm_accounts s');
    expect(sql).toContain('crm_contacts s');
    expect(sql).toContain('crm_account_notes s');
  });
});

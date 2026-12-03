import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';

// Migration 077 backfill (owner decision 2026-12-02): old referrals become «Pedir ayuda». The original seller is the responsible again
// (with the automatic tasks the referral had moved) only when she is active and accepted her invitation; merged businesses are skipped.
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable DB');
const database=postgres(process.env.DATABASE_URL,{max:1,prepare:false,path:process.env.CRM_TEST_DATABASE_SOCKET});
const rollback=new Error('intentional test rollback');
try{
 await database.begin(async tx=>{
  const schema='crm_referral_mode_migration_'+Date.now();
  await tx.unsafe(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public`);
  for(const name of (await readdir('migrations')).filter(n=>n.endsWith('.sql')&&n<'077').sort())await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  const user=async(email,role,{active=true,accepted=true}={})=>{const [row]=await tx`INSERT INTO users(email,display_name,role,deactivated_at) VALUES(${email},${email},${role},${active?null:new Date()}) RETURNING id`;if(accepted)await tx`INSERT INTO user_passwords(user_id,password_hash) VALUES(${row.id},'x')`;return email;};
  const admin=await user('admin-077@example.com','admin'),active=await user('active-077@example.com','user'),inactive=await user('inactive-077@example.com','user',{active:false}),invited=await user('invited-077@example.com','user',{accepted:false});
  const account=async(original)=>{const [row]=await tx`INSERT INTO crm_accounts(nombre,assigned_user_email,referred_to_leandro,referred_original_owner_email) VALUES(${'Negocio '+original},${admin},true,${original}) RETURNING id`;return String(row.id);};
  const task=async(accountId,kind,origin)=>String((await tx`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,kind,origin) VALUES(${accountId},'Tarea','followup',${admin},CURRENT_DATE,${kind},${origin}) RETURNING id`)[0].id);
  const restored=await account(active),stays=await account(inactive),pending=await account(invited),merged=await account(active);
  const target=String((await tx`INSERT INTO crm_accounts(nombre) VALUES('Destino') RETURNING id`)[0].id);
  const auto={restored:await task(restored,'next_contact','automatic'),stays:await task(stays,'next_contact','automatic')},manual=await task(restored,'manual','self');
  await tx`UPDATE crm_accounts SET merged_into_id=${target} WHERE id=${merged}`;
  await tx.unsafe(await readFile('migrations/077_referral_mode.sql','utf8'));
  const rows=Object.fromEntries((await tx`SELECT id,assigned_user_email,referral_mode FROM crm_accounts WHERE id IN ${tx([restored,stays,pending,merged])}`).map(row=>[String(row.id),row]));
  assert.deepEqual([rows[restored].assigned_user_email,rows[restored].referral_mode],[active,'help'],'an active original seller is the responsible again');
  assert.deepEqual([rows[stays].assigned_user_email,rows[stays].referral_mode],[admin,'help'],'an inactive original seller does not come back');
  assert.deepEqual([rows[pending].assigned_user_email,rows[pending].referral_mode],[admin,'help'],'a seller who never accepted the invitation does not come back');
  assert.deepEqual([rows[merged].assigned_user_email,rows[merged].referral_mode],[admin,null],'merged businesses are skipped');
  const owner=async id=>(await tx`SELECT assigned_user_email FROM crm_tasks WHERE id=${id}`)[0].assigned_user_email;
  assert.equal(await owner(auto.restored),active,'the automatic task follows the restored seller');
  assert.equal(await owner(auto.stays),admin,'tasks stay when the seller is not restored');
  assert.equal(await owner(manual),admin,'manual tasks stay');
  assert.equal((await tx`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id IN ${tx([restored,stays,pending])}`)[0].n,0,'the backfill writes no journal rows');
  throw rollback;
 });
}catch(error){if(error!==rollback)throw error;}
finally{await database.end();}
console.log('Referral mode migration 077: backfill OK');

import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';
import type {UserDeleteBlockers} from './userDeletion';

/**
 * Counts, in ONE query, every non-cascading reference to each user (SET NULL would silently drop ownership, RESTRICT would make the DB refuse). Soft-deleted rows still count: the FK still points at the user.
 * Mirrors the FKs to users(id)/users(email) in migrations 001, 004, 006, 019, 022, 037, 042 and 053.
 */
export async function loadUserDeleteBlockers(executor:Kysely<DB>|Transaction<DB>,userIds:readonly number[]):Promise<Map<number,UserDeleteBlockers>>{
  const result=new Map<number,UserDeleteBlockers>();
  if(!userIds.length)return result;
  const rows=(await sql<{id:number;businesses:number;managements:number;tasks:number;history:number}>`SELECT u.id,
    ((SELECT count(*) FROM crm_accounts x WHERE x.assigned_user_email=u.email)+(SELECT count(*) FROM crm_accounts x WHERE x.referred_original_owner_email=u.email AND x.assigned_user_email IS DISTINCT FROM u.email))::int AS businesses,
    ((SELECT count(*) FROM leads x WHERE x.assigned_user_email=u.email)+(SELECT count(*) FROM leads x WHERE x.referred_previous_assigned_user_email=u.email AND x.assigned_user_email IS DISTINCT FROM u.email))::int AS managements,
    (SELECT count(*) FROM crm_tasks x WHERE x.assigned_user_email=u.email)::int AS tasks,
    ((SELECT count(*) FROM crm_messages x WHERE x.completed_by_email=u.email)
     +(SELECT count(*) FROM crm_message_template_versions x WHERE x.actor_email=u.email)
     +(SELECT count(*) FROM crm_inbound_messages x WHERE x.captured_by_email=u.email)
     +(SELECT count(*) FROM crm_instagram_threads x WHERE x.verified_by_user_id=u.id)
     +(SELECT count(*) FROM crm_communication_responses x WHERE x.actor_email=u.email)
     +(SELECT count(*) FROM crm_communication_response_corrections x WHERE x.actor_email=u.email)
     +(SELECT count(*) FROM crm_communication_interaction_corrections x WHERE x.actor_email=u.email)
     +(SELECT count(*) FROM crm_auto_registrations x WHERE x.user_email=u.email OR x.voided_by_email=u.email))::int AS history
    FROM users u WHERE u.id=ANY(${userIds as number[]}::integer[])`.execute(executor)).rows;
  for(const row of rows)result.set(row.id,{businesses:row.businesses,managements:row.managements,tasks:row.tasks,history:row.history});
  return result;
}

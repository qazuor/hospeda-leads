// Spec 111 (Fase 7, T-701): SQL core of the production data step that must run on the 066 schema BEFORE migrations 067–072.
// It keeps only the businesses in K (filtered or already worked) with their people, classifications, seller groups and evidence,
// and deletes every commercial activity so the fail-closed guard of migration 067 passes. Nothing here connects to a database by
// itself: callers pass a postgres.js transaction. Never run it from an agent or against a database the owner did not approve.

/**
 * Businesses that stay (K): not trashed, not merged, and filtered or already worked under the old model. Wrapped in `coalesce(…,false)`
 * because `review_status` is usually NULL: without it `NOT (K)` is NULL for those rows and the «delete» count misses them.
 */
export const KEEP_CONDITION=`coalesce(deleted_at IS NULL AND merged_into_id IS NULL AND (review_status='filtered' OR status IN ('reviewed','in_management','no_follow_up_scheduled','recontact')),false)`;

/** Tables emptied completely, in a foreign-key safe order (user triggers are disabled while they run). */
export const WIPED_TABLES=Object.freeze([
 'crm_sales_material_share_attempts','crm_sales_material_shares','crm_auto_registrations','crm_communication_reads',
 'crm_communication_interaction_corrections','crm_communication_response_corrections','crm_communication_journal','crm_document_links',
 'crm_inbound_messages','crm_communication_responses','crm_messages','crm_email_events','email_outbox','crm_pipeline_events',
 'crm_objections','lead_notes',
]);
/** Tables emptied after the documents step (activities are referenced by documents with ON DELETE SET NULL). */
export const WIPED_AFTER_DOCUMENTS=Object.freeze([
 'crm_activities','crm_tasks','lead_journal','leads','crm_contact_restrictions','crm_commercial_journal','crm_account_merges',
 'crm_work_journal','crm_instagram_threads',
]);
/** Every table the step writes; their user triggers (audit, projections, live notifications) are disabled inside the transaction. */
export const TOUCHED_TABLES=Object.freeze([...WIPED_TABLES,'crm_document_versions','crm_documents',...WIPED_AFTER_DOCUMENTS,
 'crm_resource_journal','crm_data_evidence','crm_account_classifications','crm_account_seller_group_members','crm_account_seller_groups',
 'crm_contacts','crm_accounts']);
/** Tables that migration 067 requires empty (same list as its guard). */
export const GUARD_TABLES=Object.freeze(['leads','lead_notes','lead_journal','crm_tasks','crm_activities','crm_work_journal','crm_pipeline_events',
 'crm_objections','crm_messages','email_outbox','crm_email_events','crm_communication_responses','crm_communication_response_corrections',
 'crm_communication_interaction_corrections','crm_communication_journal','crm_inbound_messages','crm_auto_registrations',
 'crm_sales_material_shares','crm_sales_material_share_attempts','crm_document_links','crm_commercial_journal','crm_account_merges']);
/** Resource-journal entities whose rows go with their wiped table. */
const JOURNAL_ENTITIES=['crm_messages','crm_inbound_messages','crm_auto_registrations','crm_contact_restrictions','crm_document_links','crm_sales_material_shares'];

/** Error with a Spanish operator message; the script prints it and exits without committing. */
export class ResetAbort extends Error{}

/**
 * Fails unless the connection sees the 066 schema (managements still exist, `review_status` not dropped yet).
 * @param {{tx: import('postgres').TransactionSql}} input
 * @returns {Promise<{database:string}>}
 */
export async function assertSchema066({tx}){
 const [row]=await tx`SELECT current_database() AS database,to_regclass('leads') IS NOT NULL AS leads,
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='crm_accounts' AND column_name='review_status') AS review`;
 if(!row.leads||!row.review)throw new ResetAbort('La base no está en el esquema 066 (sin tabla leads o sin review_status): este paso solo corre antes de 067.');
 return {database:row.database};
}

/**
 * Group counts before any change (the «Previa» query of the runbook).
 * @param {{tx: import('postgres').TransactionSql}} input
 */
export async function businessGroups({tx}){
 const [g]=await tx.unsafe(`SELECT count(*) FILTER (WHERE ${KEEP_CONDITION})::int AS keep,count(*) FILTER (WHERE NOT (${KEEP_CONDITION}))::int AS delete,
  count(*) FILTER (WHERE ${KEEP_CONDITION} AND archived_at IS NOT NULL)::int AS "keepArchived",count(*) FILTER (WHERE ${KEEP_CONDITION} AND is_client)::int AS "keepClients",
  count(*) FILTER (WHERE ${KEEP_CONDITION} AND do_not_contact)::int AS "keepDnc" FROM crm_accounts`);
 const owners=await tx.unsafe(`SELECT coalesce(assigned_user_email,'(sin responsable)') AS owner,count(*)::int AS n FROM crm_accounts WHERE ${KEEP_CONDITION} GROUP BY 1 ORDER BY 1`);
 return {...g,byOwner:Object.fromEntries(owners.map(r=>[r.owner,r.n]))};
}

/**
 * Runs every statement of the step inside the caller's transaction and returns the affected rows per step. The caller commits
 * (execute) or rolls back (dry run). Aborts when the expected counts are given and differ, or when the result would not pass 067.
 * @param {{tx: import('postgres').TransactionSql; expectKeep?: number; expectDelete?: number}} input
 */
export async function runReset({tx,expectKeep,expectDelete}){
 await assertSchema066({tx});
 const groups=await businessGroups({tx});
 if(expectKeep!==undefined&&expectKeep!==groups.keep)throw new ResetAbort(`Negocios a conservar: se esperaban ${expectKeep} y hay ${groups.keep}. Repetí el dry run.`);
 if(expectDelete!==undefined&&expectDelete!==groups.delete)throw new ResetAbort(`Negocios a borrar: se esperaban ${expectDelete} y hay ${groups.delete}. Repetí el dry run.`);
 const steps={};
 const run=async(label,statement)=>{const result=await tx.unsafe(statement);steps[label]=(steps[label]??0)+result.count;};
 for(const table of TOUCHED_TABLES)await tx.unsafe(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
 await tx.unsafe(`DROP TABLE IF EXISTS pg_temp.spec111_keep,pg_temp.spec111_doomed_contacts,pg_temp.spec111_doomed_documents`);
 await tx.unsafe(`CREATE TEMP TABLE spec111_keep ON COMMIT DROP AS SELECT id FROM crm_accounts WHERE ${KEEP_CONDITION}`);
 await tx.unsafe(`CREATE TEMP TABLE spec111_doomed_contacts ON COMMIT DROP AS SELECT id FROM crm_contacts WHERE deleted_at IS NOT NULL OR account_id NOT IN (SELECT id FROM spec111_keep)`);
 await tx.unsafe(`CREATE TEMP TABLE spec111_doomed_documents ON COMMIT DROP AS SELECT id FROM crm_documents WHERE account_id IS NOT NULL`);
 for(const table of WIPED_TABLES)await run(table,`DELETE FROM ${table}`);
 await run('crm_document_versions',`DELETE FROM crm_document_versions WHERE document_id IN (SELECT id FROM spec111_doomed_documents)`);
 await run('crm_documents',`DELETE FROM crm_documents WHERE id IN (SELECT id FROM spec111_doomed_documents)`);
 await run('crm_documents (origen borrado → NULL)',`UPDATE crm_documents SET original_account_id=NULL WHERE original_account_id IS NOT NULL AND original_account_id NOT IN (SELECT id FROM spec111_keep)`);
 for(const table of WIPED_AFTER_DOCUMENTS)await run(table,`DELETE FROM ${table}`);
 await run('crm_resource_journal',`DELETE FROM crm_resource_journal WHERE entity IN (${JOURNAL_ENTITIES.map(e=>`'${e}'`).join(',')})
  OR (entity IN ('crm_documents','crm_document_versions') AND entity_id IN (SELECT id::text FROM spec111_doomed_documents))`);
 await run('crm_data_evidence',`DELETE FROM crm_data_evidence WHERE account_id NOT IN (SELECT id FROM spec111_keep) OR original_account_id NOT IN (SELECT id FROM spec111_keep)
  OR contact_id IN (SELECT id FROM spec111_doomed_contacts)`);
 await run('crm_account_classifications',`DELETE FROM crm_account_classifications WHERE account_id NOT IN (SELECT id FROM spec111_keep)`);
 await run('crm_account_seller_group_members',`DELETE FROM crm_account_seller_group_members WHERE account_id NOT IN (SELECT id FROM spec111_keep)`);
 await run('crm_account_seller_groups',`DELETE FROM crm_account_seller_groups g WHERE (SELECT count(*) FROM crm_account_seller_group_members m WHERE m.group_id=g.id)<2`);
 await run('crm_contacts',`DELETE FROM crm_contacts WHERE id IN (SELECT id FROM spec111_doomed_contacts)`);
 await run('crm_accounts',`DELETE FROM crm_accounts WHERE id NOT IN (SELECT id FROM spec111_keep)`);
 for(const table of TOUCHED_TABLES)await tx.unsafe(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
 const remaining=await verifyAfterReset({tx,keep:groups.keep});
 return {groups,steps,remaining};
}

/**
 * The «Posterior» checks: K exact, nothing trashed or merged, every 067 guard table empty, no restriction left.
 * @param {{tx: import('postgres').TransactionSql; keep: number}} input
 */
export async function verifyAfterReset({tx,keep}){
 const [accounts]=await tx.unsafe(`SELECT count(*)::int AS total,count(*) FILTER (WHERE NOT (${KEEP_CONDITION}))::int AS outside FROM crm_accounts`);
 if(accounts.total!==keep||accounts.outside!==0)throw new ResetAbort(`Verificación posterior: quedaron ${accounts.total} negocios (${accounts.outside} fuera de K); se esperaban ${keep}.`);
 const busy=[];
 for(const table of [...GUARD_TABLES,'crm_contact_restrictions','crm_communication_reads','crm_instagram_threads']){const [r]=await tx.unsafe(`SELECT EXISTS(SELECT 1 FROM ${table}) AS found`);if(r.found)busy.push(table);}
 if(busy.length)throw new ResetAbort('Verificación posterior: siguen con filas '+busy.join(', ')+'.');
 const [people]=await tx`SELECT count(*)::int AS n FROM crm_contacts`;
 return {accounts:accounts.total,contacts:people.n};
}

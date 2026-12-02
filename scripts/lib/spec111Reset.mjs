// Spec 111 (Fase 7, T-701): SQL core of the production data step that must run on the 066 schema BEFORE migrations 067–074.
// Owner rule of 2026-12-02: no business is ever deleted. Every business (trash, merged, archived, client, filtered or untouched) keeps
// its data, people, classifications, seller groups, Do-not-contact, referral, evidence and its business history. Every commercial
// activity is deleted, except the messages of the business «La Comarca» (the only real sales conversation), which are carried over.
//
// Migration 067 refuses to run while its guard tables have rows or while a business is trashed or merged, and it cannot be edited
// (migrations are immutable). So the rows the rule keeps but the guard forbids are parked in `spec111_carryover` (not a guard table):
// the trash / merge flags of every business, the merge records, the business journal and La Comarca's messages. Migration 074
// puts them back and renames the table to `spec111_carryover_done`. Nothing here connects to a database by itself: callers pass a
// postgres.js transaction. Never run it from an agent or against a database the owner did not approve.

/** Name searched (normalized like normalizeSearchSql: lower case, accents off, ñ kept) among the businesses. */
export const COMARCA_NAME='la comarca';
/** Parking table read and renamed by migration 074. */
export const CARRYOVER_TABLE='spec111_carryover';
/** Exactly normalizeSearchSql() in src/helpers/searchSql.ts (U+0303, the tilde of ñ, is not removed). */
const normalized=expression=>`normalize(regexp_replace(normalize(lower(coalesce(${expression},'')),NFD),E'[\\u0300-\\u0302\\u0304-\\u036f]','','g'),NFC)`;
/**
 * La Comarca's outgoing messages that are kept: sent with evidence (SENT_MESSAGE_STATUSES in businessContactSummary.ts) plus the
 * uncertain outcomes (`submitting`, `unknown`). Those stay so the reply guard of inboxReplyAvailability.ts still blocks a second send.
 * Drafts, unconfirmed opens, failed / rejected / cancelled / voided and «no se envió» are not messages and are deleted.
 */
export const KEPT_MESSAGE_STATUSES=Object.freeze(['manual_sent','accepted','delivery_confirmed','replied','submitting','unknown']);

/** Activity tables emptied, in a foreign-key safe order. Some first hand La Comarca's rows to the carry-over (see KEPT_ROWS). */
export const WIPED_TABLES=Object.freeze([
 'crm_sales_material_share_attempts','crm_sales_material_shares','crm_auto_registrations',
 'crm_communication_interaction_corrections','crm_communication_response_corrections','crm_communication_journal','crm_document_links',
 'crm_inbound_messages','crm_communication_responses','crm_messages','crm_email_events','email_outbox','crm_pipeline_events',
 'crm_objections','lead_notes',
]);
/** Rows of a wiped table that are carried over instead of deleted. */
const KEPT_ROWS=Object.freeze({
 crm_inbound_messages:'id IN (SELECT id FROM spec111_inbound)',
 crm_messages:'id IN (SELECT id FROM spec111_messages)',
 crm_email_events:'outbox_id IN (SELECT id FROM spec111_outbox)',
 email_outbox:'id IN (SELECT id FROM spec111_outbox)',
});
/** Tables emptied after the documents step (activities are referenced by documents with ON DELETE SET NULL). */
export const WIPED_AFTER_DOCUMENTS=Object.freeze(['crm_activities','crm_tasks','lead_journal','leads','crm_work_journal','crm_instagram_threads']);
/** Sources parked in the carry-over with the column that keys them, in the order migration 074 restores them. */
export const CARRYOVER_SOURCES=Object.freeze({crm_accounts:'id',crm_account_merges:'id',crm_commercial_journal:'id',email_outbox:'id',
 crm_email_events:'fingerprint',crm_messages:'id',crm_inbound_messages:'id'});
/** Every table the step writes; their user triggers (audit, projections, live notifications) are disabled inside the transaction. */
export const TOUCHED_TABLES=Object.freeze([...WIPED_TABLES,'crm_document_versions','crm_documents',...WIPED_AFTER_DOCUMENTS,
 'crm_communication_reads','crm_resource_journal','crm_commercial_journal','crm_account_merges','crm_contact_restrictions','crm_data_evidence','crm_accounts']);
/** Tables that migration 067 requires empty (same list as its guard). */
export const GUARD_TABLES=Object.freeze(['leads','lead_notes','lead_journal','crm_tasks','crm_activities','crm_work_journal','crm_pipeline_events',
 'crm_objections','crm_messages','email_outbox','crm_email_events','crm_communication_responses','crm_communication_response_corrections',
 'crm_communication_interaction_corrections','crm_communication_journal','crm_inbound_messages','crm_auto_registrations',
 'crm_sales_material_shares','crm_sales_material_share_attempts','crm_document_links','crm_commercial_journal','crm_account_merges']);
/** Resource-journal entities whose rows go with their wiped table (La Comarca's carried messages keep theirs). */
const JOURNAL_ENTITIES=['crm_auto_registrations','crm_document_links','crm_sales_material_shares'];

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

const carryoverExists=async({tx})=>(await tx`SELECT to_regclass(${CARRYOVER_TABLE}) IS NOT NULL AS found`)[0].found;
/** Account rows with their trash / merge flags, read from the row or (resumed run) from the carry-over. */
const accountsWithFlags=flags=>flags
 ?`SELECT a.*,coalesce(a.deleted_at,(c.row_data->>'deleted_at')::timestamptz) AS trash_at,coalesce(a.merged_into_id,(c.row_data->>'merged_into_id')::bigint) AS merged_to
  FROM crm_accounts a LEFT JOIN ${CARRYOVER_TABLE} c ON c.source='crm_accounts' AND c.row_key=a.id::text`
 :`SELECT a.*,a.deleted_at AS trash_at,a.merged_into_id AS merged_to FROM crm_accounts a`;

/**
 * A carry-over left by an earlier committed run is only trusted when it is consistent: no unknown source, no parked id that is also
 * back in its live table (074 would duplicate it) and no parked flag row whose business disappeared. Flags set on a business after
 * that run are not an inconsistency: runReset parks them again, newest value per column, so no flag is lost.
 * @param {{tx: import('postgres').TransactionSql}} input
 */
export async function validateCarryover({tx}){
 const problems=[];
 const [unknown]=await tx.unsafe(`SELECT count(*)::int AS n FROM ${CARRYOVER_TABLE} WHERE source NOT IN (${Object.keys(CARRYOVER_SOURCES).map(s=>`'${s}'`).join(',')})`);
 if(unknown.n)problems.push(`${unknown.n} filas con origen desconocido`);
 for(const [source,key] of Object.entries(CARRYOVER_SOURCES)){
  const [r]=await tx.unsafe(`SELECT count(*)::int AS n FROM ${CARRYOVER_TABLE} c ${source==='crm_accounts'?'LEFT ':''}JOIN ${source} x ON x.${key}::text=c.row_key
   WHERE c.source='${source}' AND x.${key} IS ${source==='crm_accounts'?'':'NOT '}NULL`);
  if(r.n)problems.push(source==='crm_accounts'?`${r.n} negocios apartados ya no existen`:`${r.n} filas de ${source} apartadas siguen también en la tabla`);
 }
 if(problems.length)throw new ResetAbort(`spec111_carryover no es consistente (${problems.join('; ')}). No sigas: restaurá el respaldo (runbook, rollback antes del deploy).`);
}

/**
 * Finds La Comarca. Every business whose normalized name contains «la comarca» is a match; a merged match stands for the business
 * that absorbed it (the end of its merge chain, where the conversation lives now); trashed matches and trashed ends are ignored.
 * Exactly one candidate must remain, or `comarcaId` (a match or a candidate) picks one. Otherwise it aborts and lists every match.
 * @param {{tx: import('postgres').TransactionSql; comarcaId?: string}} input
 */
export async function findComarca({tx,comarcaId}){
 const rows=await tx.unsafe(`WITH RECURSIVE b AS (${accountsWithFlags(await carryoverExists({tx}))}),
  m AS (SELECT id FROM b WHERE ${normalized('nombre')} LIKE '%'||${normalized(`'${COMARCA_NAME}'`)}||'%'),
  up(match_id,id,merged_to,depth) AS (SELECT b.id,b.id,b.merged_to,0 FROM b JOIN m USING(id)
   UNION ALL SELECT up.match_id,b.id,b.merged_to,up.depth+1 FROM up JOIN b ON b.id=up.merged_to WHERE up.depth<50)
  SELECT x.id::text AS id,x.nombre,x.ciudad,x.assigned_user_email AS owner,x.trash_at IS NOT NULL AS trashed,
   r.id::text AS "rootId",r.nombre AS "rootName",r.ciudad AS "rootCity",r.assigned_user_email AS "rootOwner",r.trash_at IS NOT NULL AS "rootTrashed"
  FROM m JOIN b x ON x.id=m.id LEFT JOIN up ON up.match_id=m.id AND up.merged_to IS NULL LEFT JOIN b r ON r.id=up.id ORDER BY x.id`);
 const listing=rows.map(r=>`#${r.id} «${r.nombre}» (${r.ciudad??'sin ciudad'}, ${r.owner??'sin responsable'}${r.trashed?', en papelera':r.rootId!==r.id?`, fusionado en #${r.rootId} «${r.rootName}»`:''})`).join('; ')||'ninguno';
 const candidates=new Map(rows.filter(r=>!r.trashed&&r.rootId&&!r.rootTrashed).map(r=>[r.rootId,{id:r.rootId,nombre:r.rootName,ciudad:r.rootCity,owner:r.rootOwner}]));
 let chosen;
 if(comarcaId!==undefined){
  const hit=rows.find(r=>r.id===comarcaId||r.rootId===comarcaId);
  chosen=hit?candidates.get(hit.rootId):undefined;
  if(!chosen)throw new ResetAbort(`«La Comarca»: --comarca-id=${comarcaId} no es una de las coincidencias vivas. Encontrados: ${listing}.`);
 }else{
  if(candidates.size!==1)throw new ResetAbort(`«La Comarca»: se esperaba exactamente un negocio vivo y hay ${candidates.size}. Encontrados: ${listing}. Si es uno de ellos, repetí con --comarca-id=<id>.`);
  chosen=[...candidates.values()][0];
 }
 return {...chosen,listing};
}

/**
 * Every merge record (live or parked) must point where its source is merged; 074 checks the same after restoring, so a mismatch
 * here would only fail later, in the deploy.
 * @param {{tx: import('postgres').TransactionSql}} input
 */
export async function assertMergesConsistent({tx}){
 const flags=await carryoverExists({tx});
 const parked=flags?`UNION ALL SELECT (row_data->>'source_id')::bigint,(row_data->>'destination_id')::bigint FROM ${CARRYOVER_TABLE} WHERE source='crm_account_merges'`:'';
 const bad=await tx.unsafe(`WITH b AS (${accountsWithFlags(flags)}),m(source_id,destination_id) AS (SELECT source_id,destination_id FROM crm_account_merges ${parked})
  SELECT m.source_id::text AS source,m.destination_id::text AS destination,b.merged_to::text AS merged FROM m JOIN b ON b.id=m.source_id
  WHERE b.merged_to IS DISTINCT FROM m.destination_id ORDER BY 1 LIMIT 20`);
 if(bad.length)throw new ResetAbort('Fusiones inconsistentes (registro de fusión ≠ merged_into_id): '+bad.map(r=>`#${r.source} → registro #${r.destination}, fila ${r.merged?'#'+r.merged:'sin fusionar'}`).join('; ')+'. Consultá al propietario antes de seguir.');
}

/**
 * Business counts (they never change) plus the status mapping migration 068 will apply. Reads the carry-over on a resumed run.
 * @param {{tx: import('postgres').TransactionSql}} input
 */
export async function businessGroups({tx}){
 const verified=`(review_status='filtered' OR status IN ('reviewed','in_management','no_follow_up_scheduled','recontact'))`;
 const [g]=await tx.unsafe(`WITH b AS (${accountsWithFlags(await carryoverExists({tx}))}) SELECT count(*)::int AS total,
  count(*) FILTER (WHERE trash_at IS NOT NULL)::int AS trash,count(*) FILTER (WHERE merged_to IS NOT NULL)::int AS merged,
  count(*) FILTER (WHERE archived_at IS NOT NULL)::int AS archived,count(*) FILTER (WHERE is_client)::int AS clients,
  count(*) FILTER (WHERE review_status='filtered')::int AS filtered,count(*) FILTER (WHERE ${verified})::int AS verified,
  count(*) FILTER (WHERE do_not_contact)::int AS dnc,count(*) FILTER (WHERE referred_to_leandro)::int AS referred FROM b`);
 const mapping=await tx.unsafe(`SELECT coalesce(status,'(nulo)') AS "oldStatus",coalesce(review_status='filtered',false) AS filtered,is_client AS client,
  CASE WHEN is_client THEN 'client' ELSE 'new' END AS "newStatus",coalesce(${verified},false) AS verified,count(*)::int AS n
  FROM crm_accounts GROUP BY 1,2,3,4,5 ORDER BY 1,2,3`);
 const owners=await tx.unsafe(`SELECT coalesce(assigned_user_email,'(sin responsable)') AS owner,count(*)::int AS n FROM crm_accounts GROUP BY 1 ORDER BY 1`);
 return {...g,mapping:[...mapping],byOwner:Object.fromEntries(owners.map(r=>[r.owner,r.n]))};
}

/** Parses `table:n,table:n` (the dry run prints it). An empty string means every count is zero. */
export function parseCounts(raw){
 const out={};
 for(const part of raw.split(',').map(s=>s.trim()).filter(Boolean)){
  const m=/^([a-z_]+):(\d+)$/.exec(part);if(!m)throw new ResetAbort(`Conteo mal escrito: «${part}» (formato tabla:número).`);out[m[1]]=Number(m[2]);
 }
 return out;
}
/** `table:n` for every non-zero entry, in a stable order (what the operator copies). */
export const formatCounts=counts=>Object.entries(counts).filter(([,n])=>n>0).sort(([a],[b])=>a.localeCompare(b)).map(([t,n])=>`${t}:${n}`).join(',');

/**
 * Runs every statement of the step inside the caller's transaction. The caller commits (execute) or rolls back (dry run).
 * An existing carry-over aborts unless `resume` (then it must pass validateCarryover). Business total and La Comarca are checked
 * before any change; the per-table counts before returning, so a mismatch throws and the caller's transaction rolls back.
 * @param {{tx: import('postgres').TransactionSql; resume?: boolean; comarcaId?: string; expectBusinesses?: number; expectComarca?: string; expectDeleted?: Record<string,number>; expectCarried?: Record<string,number>}} input
 */
export async function runReset({tx,resume=false,comarcaId,expectBusinesses,expectComarca,expectDeleted,expectCarried}){
 await assertSchema066({tx});
 const existing=await carryoverExists({tx});
 if(existing&&!resume)throw new ResetAbort('Ya existe spec111_carryover de una corrida anterior confirmada. Si la 074 todavía no se aplicó y querés repetir el paso, usá --resume; si no, restaurá el respaldo.');
 if(!existing&&resume)throw new ResetAbort('--resume pero no existe spec111_carryover: corré sin --resume.');
 if(existing)await validateCarryover({tx});
 const comarca=await findComarca({tx,comarcaId});
 await assertMergesConsistent({tx});
 const groups=await businessGroups({tx});
 if(expectBusinesses!==undefined&&expectBusinesses!==groups.total)throw new ResetAbort(`Negocios: se esperaban ${expectBusinesses} y hay ${groups.total}. Repetí el dry run.`);
 if(expectComarca!==undefined&&expectComarca!==comarca.id)throw new ResetAbort(`«La Comarca»: se esperaba #${expectComarca} y se encontró #${comarca.id}. Repetí el dry run.`);
 const deleted={},carried={};
 const run=async(label,statement)=>{const result=await tx.unsafe(statement);deleted[label]=(deleted[label]??0)+result.count;};
 const carry=async(source,select,conflict='DO NOTHING')=>{
  const result=await tx.unsafe(`INSERT INTO ${CARRYOVER_TABLE} AS t(source,row_key,row_data) ${select} ON CONFLICT(source,row_key) ${conflict}`);carried[source]=result.count;
 };
 for(const table of TOUCHED_TABLES)await tx.unsafe(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
 // Created inside the caller's transaction, so a dry run leaves nothing behind.
 await tx.unsafe(`CREATE TABLE IF NOT EXISTS ${CARRYOVER_TABLE}(source text NOT NULL,row_key text NOT NULL,row_data jsonb NOT NULL,
  stashed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(source,row_key))`);
 await tx.unsafe(`DROP TABLE IF EXISTS pg_temp.spec111_family,pg_temp.spec111_messages,pg_temp.spec111_inbound,pg_temp.spec111_outbox,pg_temp.spec111_doomed_documents`);
 // La Comarca and every business merged into it (the timeline reads the whole family). Kept ids include rows already carried (resume).
 await tx.unsafe(`CREATE TEMP TABLE spec111_family ON COMMIT DROP AS WITH RECURSIVE f(id) AS (SELECT ${Number(comarca.id)}::bigint
  UNION SELECT b.id FROM (${accountsWithFlags(true)}) b JOIN f ON f.id=b.merged_to) SELECT id FROM f`);
 const kept=KEPT_MESSAGE_STATUSES.map(s=>`'${s}'`).join(',');
 await tx.unsafe(`CREATE TEMP TABLE spec111_messages ON COMMIT DROP AS SELECT id FROM crm_messages WHERE account_id IN (SELECT id FROM spec111_family) AND status IN (${kept})
  UNION SELECT row_key::uuid FROM ${CARRYOVER_TABLE} WHERE source='crm_messages'`);
 await tx.unsafe(`CREATE TEMP TABLE spec111_inbound ON COMMIT DROP AS SELECT id FROM crm_inbound_messages WHERE account_id IN (SELECT id FROM spec111_family)
  UNION SELECT row_key::uuid FROM ${CARRYOVER_TABLE} WHERE source='crm_inbound_messages'`);
 await tx.unsafe(`CREATE TEMP TABLE spec111_outbox ON COMMIT DROP AS SELECT outbox_id AS id FROM crm_messages WHERE id IN (SELECT id FROM spec111_messages) AND outbox_id IS NOT NULL
  UNION SELECT row_key::bigint FROM ${CARRYOVER_TABLE} WHERE source='email_outbox'`);
 // Library documents stay even with a business (shared material); only the business's own documents go.
 await tx.unsafe(`CREATE TEMP TABLE spec111_doomed_documents ON COMMIT DROP AS SELECT id FROM crm_documents WHERE account_id IS NOT NULL AND NOT library`);

 // 1. Carry-over. Business flags (newest non-null value per column wins, so a flag set after an earlier run is not lost), merge
 //    records and the business journal: history about the business and its people (filtered, merged, archived, data and people
 //    changes). Management, task and message history lives in lead_journal, crm_work_journal, crm_communication_journal and
 //    crm_resource_journal, which are deleted below.
 await carry('crm_accounts',`SELECT 'crm_accounts',id::text,jsonb_build_object('deleted_at',deleted_at,'merged_into_id',merged_into_id) FROM crm_accounts WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL`,
  `DO UPDATE SET row_data=jsonb_build_object('deleted_at',coalesce(nullif(EXCLUDED.row_data->'deleted_at','null'::jsonb),t.row_data->'deleted_at'),
   'merged_into_id',coalesce(nullif(EXCLUDED.row_data->'merged_into_id','null'::jsonb),t.row_data->'merged_into_id')),stashed_at=now()`);
 await carry('crm_account_merges',`SELECT 'crm_account_merges',id::text,to_jsonb(m) FROM crm_account_merges m`);
 await carry('crm_commercial_journal',`SELECT 'crm_commercial_journal',id::text,to_jsonb(j) FROM crm_commercial_journal j`);
 //    La Comarca's messages, without their links to deleted activity (tasks, activities, responses, outbox rows not carried).
 await carry('email_outbox',`SELECT 'email_outbox',id::text,to_jsonb(o)||jsonb_build_object('lead_id',NULL,
  'inbound_message_id',CASE WHEN inbound_message_id IN (SELECT id FROM spec111_inbound) THEN inbound_message_id END) FROM email_outbox o WHERE ${KEPT_ROWS.email_outbox}`);
 await carry('crm_email_events',`SELECT 'crm_email_events',fingerprint,to_jsonb(e) FROM crm_email_events e WHERE ${KEPT_ROWS.crm_email_events}`);
 await carry('crm_messages',`SELECT 'crm_messages',id::text,to_jsonb(m)||jsonb_build_object('lead_id',NULL,'activity_id',NULL,'task_id',NULL,'delegated_task_id',NULL,
  'outbox_id',CASE WHEN outbox_id IN (SELECT id FROM spec111_outbox) THEN outbox_id END) FROM crm_messages m WHERE ${KEPT_ROWS.crm_messages}`);
 await carry('crm_inbound_messages',`SELECT 'crm_inbound_messages',id::text,to_jsonb(i)||jsonb_build_object('lead_id',NULL,'response_id',NULL,
  'linked_message_id',CASE WHEN linked_message_id IN (SELECT id FROM spec111_messages) THEN linked_message_id END) FROM crm_inbound_messages i WHERE ${KEPT_ROWS.crm_inbound_messages}`);
 await tx.unsafe(`UPDATE crm_accounts SET deleted_at=NULL,merged_into_id=NULL WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL`);
 await tx.unsafe(`DELETE FROM crm_account_merges`);
 await tx.unsafe(`DELETE FROM crm_commercial_journal`);

 // 2. References to managements on rows that stay (067 drops these columns; its guard refuses restrictions with a lead_id). A
 //    restriction of a management without contact_id becomes business-wide: the safe direction.
 await tx.unsafe(`UPDATE crm_contact_restrictions SET lead_id=NULL WHERE lead_id IS NOT NULL`);
 await tx.unsafe(`UPDATE crm_data_evidence SET lead_id=NULL WHERE lead_id IS NOT NULL`);
 await tx.unsafe(`UPDATE crm_documents SET lead_id=NULL WHERE lead_id IS NOT NULL AND id NOT IN (SELECT id FROM spec111_doomed_documents)`);

 // 3. Activity. Carried rows leave their table too (074 brings them back); only the rest counts as deleted.
 for(const table of WIPED_TABLES){
  const keep=KEPT_ROWS[table];
  if(!keep){await run(table,`DELETE FROM ${table}`);continue;}
  await run(table,`DELETE FROM ${table} WHERE NOT coalesce(${keep},false)`);
  await tx.unsafe(`DELETE FROM ${table} WHERE ${keep}`);
 }
 await run('crm_communication_reads',`DELETE FROM crm_communication_reads WHERE account_id NOT IN (SELECT id FROM spec111_family)`);
 await run('crm_document_versions',`DELETE FROM crm_document_versions WHERE document_id IN (SELECT id FROM spec111_doomed_documents)`);
 await run('crm_documents',`DELETE FROM crm_documents WHERE id IN (SELECT id FROM spec111_doomed_documents)`);
 for(const table of WIPED_AFTER_DOCUMENTS)await run(table,`DELETE FROM ${table}`);
 await run('crm_resource_journal',`DELETE FROM crm_resource_journal WHERE entity IN (${JOURNAL_ENTITIES.map(e=>`'${e}'`).join(',')})
  OR (entity='crm_messages' AND entity_id NOT IN (SELECT id::text FROM spec111_messages))
  OR (entity='crm_inbound_messages' AND entity_id NOT IN (SELECT id::text FROM spec111_inbound))
  OR (entity IN ('crm_documents','crm_document_versions') AND (entity_id IN (SELECT id::text FROM spec111_doomed_documents)
   OR coalesce(after_value->>'document_id',before_value->>'document_id') IN (SELECT id::text FROM spec111_doomed_documents)))`);
 for(const table of TOUCHED_TABLES)await tx.unsafe(`ALTER TABLE ${table} ENABLE TRIGGER USER`);

 const remaining=await verifyAfterReset({tx,total:groups.total});
 if(expectDeleted!==undefined&&formatCounts(expectDeleted)!==formatCounts(deleted))throw new ResetAbort(`Filas a borrar: se esperaba «${formatCounts(expectDeleted)}» y da «${formatCounts(deleted)}». Nada se guardó; repetí el dry run.`);
 if(expectCarried!==undefined&&formatCounts(expectCarried)!==formatCounts(carried))throw new ResetAbort(`Filas a conservar: se esperaba «${formatCounts(expectCarried)}» y da «${formatCounts(carried)}». Nada se guardó; repetí el dry run.`);
 return {comarca,groups,deleted,carried,remaining};
}

/**
 * The «Posterior» checks: same number of businesses, no flag left for 067's guard, every guard table empty, no restriction tied to a
 * management, and the carry-over totals that migration 074 restores.
 * @param {{tx: import('postgres').TransactionSql; total: number}} input
 */
export async function verifyAfterReset({tx,total}){
 const [accounts]=await tx.unsafe(`SELECT count(*)::int AS total,count(*) FILTER (WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL)::int AS flagged FROM crm_accounts`);
 if(accounts.total!==total||accounts.flagged!==0)throw new ResetAbort(`Verificación posterior: hay ${accounts.total} negocios (${accounts.flagged} con papelera/fusión en la fila); se esperaban ${total} y 0.`);
 const busy=[];
 for(const table of [...GUARD_TABLES,'crm_instagram_threads']){const [r]=await tx.unsafe(`SELECT EXISTS(SELECT 1 FROM ${table}) AS found`);if(r.found)busy.push(table);}
 const [restriction]=await tx`SELECT EXISTS(SELECT 1 FROM crm_contact_restrictions WHERE lead_id IS NOT NULL) AS found`;
 if(restriction.found)busy.push('crm_contact_restrictions (con lead_id)');
 if(busy.length)throw new ResetAbort('Verificación posterior: siguen con filas '+busy.join(', ')+'.');
 const rows=await tx.unsafe(`SELECT source,count(*)::int AS n FROM ${CARRYOVER_TABLE} GROUP BY source`);
 const [people]=await tx`SELECT count(*)::int AS n FROM crm_contacts`;
 return {accounts:accounts.total,contacts:people.n,carryover:Object.fromEntries(Object.keys(CARRYOVER_SOURCES).map(s=>[s,rows.find(x=>x.source===s)?.n??0]))};
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';

/**
 * Seeds the disposable video database at a story checkpoint: `0` is the demo base (El Ceibo does not exist yet), `8` is
 * the base plus an unread email from Cabañas Brisa del Palmar and its «te respondió» notice (videos 2 and 7), `2` is `8`
 * plus «Casa Ceibo» in Concordia under another seller (the look-alike video 3 warns about), `3` is `2` plus El Ceibo
 * created through the real «Agregar negocio» handler (what video 3 leaves), `4` is `3` plus Laura Benítez and the note
 * «Prefiere que le escriban a la tarde», saved through the real handlers (what video 4 leaves), `6` is `4` plus the sales
 * material «Presentación corta · Alojamientos», created through the real admin handler (what video 7 starts from), `9` is
 * the state video 10 starts from (El Ceibo «Contactado» with Laura Benítez). Usage: `tsx demo/seed.ts <checkpoint>`.
 */
const checkpoint = process.argv[2] ?? '';
assert.ok(['0', '2', '3', '4', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15'].includes(checkpoint), 'Pass the checkpoint to seed: 0, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14 or 15.');
const withHero = ['9', '10', '11', '12', '13', '14', '15'].includes(checkpoint);
/** Video 11 starts after video 10: El Ceibo «Interesado» and Hostería del Lago «Contactado», each with its automatic task. */
const afterVisits = ['10', '11', '12', '13', '14', '15'].includes(checkpoint);
/** Video 12 starts after video 11: El Ceibo's task postponed, and Las Glicinas' «No le interesa» from three months ago due today. */
const afterTasks = ['11', '12', '13', '14', '15'].includes(checkpoint);
/** Video 13 starts after video 12 (its four marks applied), with the dates three days on: El Ceibo's postponed task is due today. */
const afterStatuses = ['12', '13', '14', '15'].includes(checkpoint);
/** Video 14 starts after video 13: El Ceibo is «Cliente», Laura has an email, and «Material» has its three demo pieces (files served by demo/r2-stub.mjs). */
const afterSale = ['13', '14', '15'].includes(checkpoint);
/**
 * Video 15 starts after video 14 with Laura's first two Hospeda payments: the trial ran three months ago and the payments were
 * credited on the 10th of the month before last and of last month, so «Mis ganancias» shows one row in each month. Video 16 starts
 * after video 15, which only looks: checkpoint 15 is the same state.
 */
const withEarnings = ['14', '15'].includes(checkpoint);
const libraryTitles = { guide: 'Cómo completar tu ficha', internal: 'Guion de llamada · Alojamientos', social: 'Nació la nueva forma de viajar' } as const;
const withReply = ['2', '3', '4', '6', '8'].includes(checkpoint);
const withLookAlike = ['2', '3', '4', '6'].includes(checkpoint);
const createHero = ['3', '4', '6', '7'].includes(checkpoint);
const heroPeople = ['4', '6', '7'].includes(checkpoint);
/** Video 9 starts after videos 7 and 8: the WhatsApp to Laura was opened and Sofía's script has a token. */
const withScript = checkpoint === '7';
const withMaterial = checkpoint === '6';
const materialTitle = 'Presentación corta · Alojamientos';
const replyBusiness = 'Cabañas Brisa del Palmar';
const replyEmail = 'reservas@brisadelpalmar.demo.test';

const fixed = {
  seller: 'sofia@demo.hospeda.test',
  admin: 'martin@demo.hospeda.test',
  otherSeller: 'lucas@demo.hospeda.test',
  lookAlike: 'Casa Ceibo',
  hero: 'Casa de Campo El Ceibo',
  taskBusiness: 'Hostería del Lago',
};
const databaseUrl = process.env.DATABASE_URL ?? '';
const parsedUrl = (() => {
  try { return new URL(databaseUrl); } catch { return null; }
})();
assert.equal(process.env.CRM_VIDEO_DATABASE, '1', 'Set CRM_VIDEO_DATABASE=1 to opt into the disposable video seed.');
assert.ok(
  parsedUrl && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname) && parsedUrl.port === '5492' && parsedUrl.pathname === '/crm_video' && parsedUrl.search === '',
  'Refusing to seed: DATABASE_URL must point to localhost/127.0.0.1:5492/crm_video, with no query parameters. Use only the disposable crm_video database.',
);
const [{ db }, { setServerSession }, { notifyBusinessReplied }, { post: commercialPOST }, { handle: notePOST }, { post: materialPOST }, { post: communicationPOST }, { tokenCreate }, { handle: communicationRegisterPOST }, { post: workPOST }, { handle: verificationPOST }, { storeHospedaEvent, processHospedaEvents }, { hospedaEnvelopeSchema }, { post: reviewPOST }, { decidePOST: linkDecidePOST }, { createPOST: payoutPOST }, { default: superjson }] = await Promise.all([
  import('../../src/helpers/db.js'),
  import('../../src/helpers/getSetServerSession.js'),
  import('../../src/helpers/inboundNotice.js'),
  import('../../src/endpoints/commercial.js'),
  import('../../src/endpoints/business_notes_POST.js'),
  import('../../src/endpoints/salesMaterials.js'),
  import('../../src/endpoints/communication.js'),
  import('../../src/endpoints/userscript.js'),
  import('../../src/endpoints/business_communication_POST.js'),
  import('../../src/endpoints/work.js'),
  import('../../src/endpoints/business_verification_POST.js'),
  import('../../src/helpers/hospedaProcessor.js'),
  import('../../src/helpers/hospedaContract.js'),
  import('../../src/endpoints/admin_review.js'),
  import('../../src/endpoints/admin_hospeda_links.js'),
  import('../../src/endpoints/admin_payouts.js'),
  import('superjson'),
]);

/** Sends the same request the CRM page sends, as the seeded seller, and fails loudly when the handler refuses it. */
async function callApi({ handler, path, cookie, body, json = false }: { handler: (request: Request) => Promise<Response>; path: string; cookie: string; body: unknown; json?: boolean }): Promise<Record<string, unknown>> {
  const response = await handler(new Request(`http://localhost${path}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: json ? JSON.stringify(body) : superjson.stringify(body) }));
  const text = await response.text();
  assert.ok(response.ok, `${path} failed (${response.status}): ${text}`);
  return (json ? JSON.parse(text) : superjson.parse(text)) as Record<string, unknown>;
}

async function runSeed(): Promise<void> {
  const now = new Date();
  const seller = await db.insertInto('users').values({
    email: fixed.seller, displayName: 'Sofía Medina', fullName: 'Sofía Medina', role: 'user', sex: 'F',
  }).onConflict((conflict) => conflict.column('email').doUpdateSet({ displayName: 'Sofía Medina', fullName: 'Sofía Medina', role: 'user' })).returningAll().executeTakeFirstOrThrow();
  const admin = await db.insertInto('users').values({
    email: fixed.admin, displayName: 'Martín Ríos', fullName: 'Martín Ríos', role: 'admin',
  }).onConflict((conflict) => conflict.column('email').doUpdateSet({ displayName: 'Martín Ríos', fullName: 'Martín Ríos', role: 'admin' })).returningAll().executeTakeFirstOrThrow();
  await db.insertInto('users').values({
    email: fixed.otherSeller, displayName: 'Lucas Pereyra', fullName: 'Lucas Pereyra', role: 'user', sex: 'M',
  }).onConflict((conflict) => conflict.column('email').doUpdateSet({ displayName: 'Lucas Pereyra', fullName: 'Lucas Pereyra', role: 'user' })).execute();
  // The CRM only assigns businesses to people who accepted their invitation (a password row). The hash is unusable on
  // purpose: the take signs in with the seeded session cookie, never with a password.
  await sql`INSERT INTO user_passwords(user_id,password_hash) SELECT u.id,'!video-demo-no-login' FROM users u WHERE u.email IN (${fixed.seller},${fixed.otherSeller}) AND NOT EXISTS (SELECT 1 FROM user_passwords p WHERE p.user_id=u.id)`.execute(db);
  await db.insertInto('crmVerticals').values({ name: 'Alojamiento', sortOrder: 1, active: true }).onConflict((conflict) => conflict.column('name').doUpdateSet({ active: true })).execute();
  for (const city of ['Colón', 'Concordia', 'Gualeguaychú']) {
    await db.insertInto('crmCities').values({ name: city, active: true }).onConflict((conflict) => conflict.column('name').doUpdateSet({ active: true })).execute();
  }
  // Personal views live in app_settings (video 5 saves «Nuevos de Colón»): every checkpoint starts without them.
  await db.deleteFrom('appSettings').where('key', '=', `lead_saved_views:${seller.id}`).execute();
  // Video 8 creates Sofía's first script token: every checkpoint starts without tokens (the other takes simulate the script).
  await db.deleteFrom('crmUserscriptTokens').where('userId', '=', seller.id).execute();
  // General tasks (video 11 creates «Imprimir folletos para las visitas») have no business, so the cleanup below misses them.
  await db.deleteFrom('crmTasks').where('accountId', 'is', null).where('assignedUserEmail', 'in', [fixed.seller, fixed.otherSeller]).execute();
  /** A fresh session for one demo user, as the cookie the CRM sets at sign-in. */
  const sessionCookie = async (userId: number): Promise<string> => {
    await db.deleteFrom('sessions').where('userId', '=', userId).execute();
    const sessionId = randomUUID();
    await db.insertInto('sessions').values({ id: sessionId, userId, expiresAt: new Date(now.getTime() + 7 * 86400000) }).execute();
    const response = new Response();
    await setServerSession(response, { id: sessionId, createdAt: now.getTime(), lastAccessed: now.getTime() });
    const value = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(value, 'Session cookie was not created');
    return value;
  };
  const cookie = await sessionCookie(seller.id);

  const names = [fixed.hero, fixed.taskBusiness, 'Cabañas Brisa del Palmar', 'Posada Río Uruguay', 'Complejo Las Glicinas', 'Refugio del Puerto', 'Termas del Molino', 'La Casa de los Lapachos', fixed.lookAlike];
  const oldAccounts = await db.selectFrom('crmAccounts').select('id').where('nombre', 'in', names).execute();
  const oldIds = oldAccounts.map((row) => row.id);
  // Not tied to the demo businesses, so they are cleared on every run (also the first one on a database left by a partial run).
  await db.transaction().execute(async (trx) => {
    // Earnings and payouts are append-only (their triggers refuse deletes): on this disposable database they go with triggers off.
    await sql`set local session_replication_role = replica`.execute(trx);
    await sql`delete from seller_earnings`.execute(trx);
    await sql`delete from seller_payouts`.execute(trx);
    await sql`set local session_replication_role = origin`.execute(trx);
    // Hospeda customers: the demo database holds only the ones this seed delivers.
    for (const table of ['hospeda_link_marks', 'hospeda_links', 'hospeda_refund_decisions', 'hospeda_chargeback_reversals', 'hospeda_payments', 'hospeda_clients', 'hospeda_listings', 'hospeda_users', 'hospeda_events']) await sql`delete from ${sql.table(table)}`.execute(trx);
  });
  if (oldIds.length) await db.transaction().execute(async (trx) => {
    await sql`create temp table video_demo_history_ids(entity text not null, entity_id text not null) on commit drop`.execute(trx);
    await sql`insert into video_demo_history_ids select 'crm_accounts', id::text from crm_accounts where id in (${sql.join(oldIds)}) union all select 'crm_contacts', id::text from crm_contacts where account_id in (${sql.join(oldIds)}) union all select 'crm_tasks', id::text from crm_tasks where account_id in (${sql.join(oldIds)}) union all select 'crm_activities', id::text from crm_activities where account_id in (${sql.join(oldIds)}) union all select 'crm_messages', id::text from crm_messages where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)}) union all select 'crm_inbound_messages', id::text from crm_inbound_messages where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_task_postponements where account_id in (${sql.join(oldIds)}) or task_id in (select id from crm_tasks where account_id in (${sql.join(oldIds)}))`.execute(trx);
    await sql`delete from crm_message_media where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_messages where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_inbound_messages where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_document_links where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_document_versions where document_id in (select id from crm_documents where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)}))`.execute(trx);
    await sql`delete from crm_documents where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_sales_material_shares where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_communication_response_corrections where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_communication_interaction_corrections where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_communication_responses where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_communication_journal where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_contact_restrictions where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_data_evidence where account_id in (${sql.join(oldIds)}) or original_account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_account_merges where source_id in (${sql.join(oldIds)}) or destination_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_communication_reads where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_notices where user_email in (${fixed.seller}, ${fixed.admin}) or account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_work_journal where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_commercial_journal where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_activities where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_tasks where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_account_sales where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_contacts where account_id in (${sql.join(oldIds)})`.execute(trx);
    // Deleting tasks, activities and contacts writes journal rows through triggers: clear them again last.
    await sql`delete from crm_work_journal where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_commercial_journal where account_id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_accounts where id in (${sql.join(oldIds)})`.execute(trx);
    await sql`delete from crm_resource_journal r using video_demo_history_ids h where r.entity=h.entity and r.entity_id=h.entity_id`.execute(trx);
  });

  // The demo material is recreated on every checkpoint that has it; messages that carried it went with the demo businesses.
  const demoMaterials = sql`(select id from crm_sales_materials where title in (${sql.join([materialTitle, ...Object.values(libraryTitles)])}))`;
  await sql`delete from crm_message_media where material_id in ${demoMaterials}`.execute(db);
  await sql`delete from crm_sales_material_shares where material_id in ${demoMaterials}`.execute(db);
  await sql`delete from crm_sales_material_category_links where material_id in ${demoMaterials}`.execute(db);
  await sql`delete from crm_sales_material_versions where material_id in ${demoMaterials}`.execute(db);
  await sql`delete from crm_sales_materials where id in ${demoMaterials}`.execute(db);

  const records = [
    { name: fixed.hero, city: 'Colón', status: 'contacted' as const, phone: '+54 9 3447 000-001' },
    { name: fixed.taskBusiness, city: 'Colón', status: 'new' as const, phone: '+54 9 3447 000-002' },
    { name: 'Cabañas Brisa del Palmar', city: 'Colón', status: 'interested' as const, phone: '+54 9 3447 000-003' },
    { name: 'Posada Río Uruguay', city: 'Concordia', status: 'contacted' as const, phone: '+54 9 345 000-004' },
    { name: 'Complejo Las Glicinas', city: 'Gualeguaychú', status: 'not_interested' as const, phone: '+54 9 3446 000-005' },
    { name: 'Refugio del Puerto', city: 'Colón', status: 'new' as const, phone: '+54 9 3447 000-006' },
    { name: 'Termas del Molino', city: 'Concordia', status: 'interested' as const, phone: '+54 9 345 000-007' },
    { name: 'La Casa de los Lapachos', city: 'Gualeguaychú', status: 'contacted' as const, phone: '+54 9 3446 000-008' },
    { name: fixed.lookAlike, city: 'Concordia', status: 'contacted' as const, phone: '+54 9 345 000-009', owner: fixed.otherSeller },
  ];
  const accountIds = new Map<string, string>();
  for (const record of records.filter((item) => (withHero || item.name !== fixed.hero) && (withLookAlike || item.name !== fixed.lookAlike))) {
    const owner = 'owner' in record ? record.owner : fixed.seller;
    const values = {
      nombre: record.name, tipo: 'Alojamiento', ciudad: record.city, telefono: record.phone, whatsapp: record.phone,
      assignedUserEmail: owner, status: record.status, verifiedAt: now, verifiedByEmail: owner,
      email: record.name === replyBusiness ? replyEmail : null,
    };
    const accountId = (await db.insertInto('crmAccounts').values(values).returning('id').executeTakeFirstOrThrow()).id;
    accountIds.set(record.name, String(accountId));
    await db.insertInto('crmAccountClassifications').values({ accountId, tipo: 'Alojamiento', subtipo: null, createdBy: owner }).execute();
  }
  if (withHero) {
    const heroId = BigInt(accountIds.get(fixed.hero)!);
    const contact = await db.insertInto('crmContacts').values({
      accountId: heroId, name: 'Laura Benítez', position: 'Dueña', phone: '+54 9 3447 000-001', isPrimary: true, ...(afterSale ? { email: 'laura@ceibo.demo.test' } : {}),
    }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('crmActivities').values({
      accountId: heroId, typeId: 'message', title: 'WhatsApp · Hablamos', occurredAt: new Date(now.getTime() - 3 * 86400000),
      how: 'whatsapp', outcome: 'talked', actorEmail: fixed.seller, notes: null,
    }).execute();
    assert.ok(contact.id);
  }
  const taskId = BigInt(accountIds.get(fixed.taskBusiness)!);
  await db.insertInto('crmTasks').values({
    accountId: taskId, title: 'Contactar', typeId: 'followup', assignedUserEmail: fixed.seller,
    dueDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(now),
    kind: 'next_contact', origin: 'automatic', createdByEmail: fixed.seller,
  }).execute();
  if (withReply) {
    // The same unread email video 7 answers; storing it through the real notice helper creates «… te respondió».
    const accountId = accountIds.get(replyBusiness)!;
    const inbound = (await sql<{ id: string }>`INSERT INTO crm_inbound_messages(id,account_id,channel,match_method,from_address,from_name,subject,text_body,received_at,status,source,external_id)
      VALUES(${randomUUID()}::uuid,${accountId}::bigint,'email','sender_email',${replyEmail},'Graciela Sosa','Consulta','¿Me pasás los precios?',${new Date(now.getTime() - 40 * 60000)},'pending_review','email_worker',${`video-demo-${randomUUID()}`}) RETURNING id::text`.execute(db)).rows[0];
    assert.ok(inbound, 'The demo email was not stored');
    assert.ok(await notifyBusinessReplied(db, { inboundId: String(inbound.id) }), 'The «te respondió» notice was not created');
  }
  /** The text Sofía sent Laura in video 7: video 9's simulated chat shows it as her message. */
  let whatsappText: string | undefined;
  if (createHero) {
    // Same requests the CRM pages send in videos 3 and 4, so the business and its history match the recordings.
    await callApi({ handler: commercialPOST, path: '/_api/commercial', cookie, body: { action: 'account_save', requestKey: randomUUID(), nombre: fixed.hero, rubro: 'Alojamiento', ciudad: 'Colón', whatsapp: '3447 000001', telefono: null, perfilInstagram: null } });
    if (heroPeople) {
      const hero = await db.selectFrom('crmAccounts').select('id').where('nombre', '=', fixed.hero).executeTakeFirstOrThrow();
      const accountId = String(hero.id);
      await callApi({ handler: commercialPOST, path: '/_api/commercial', cookie, body: { action: 'contact_save', accountId, name: 'Laura Benítez', position: 'Propietario/a', phone: '3447 000001', isPrimary: true } });
      await callApi({ handler: notePOST, path: '/_api/business/notes', cookie, body: { accountId, body: 'Prefiere que le escriban a la tarde', requestKey: randomUUID() } });
      if (withScript) {
        // Video 7's «Abrir WhatsApp con Laura Benítez»: the same prepare and dispatch requests the composer sends.
        const laura = await db.selectFrom('crmContacts').select('id').where('accountId', '=', String(accountId)).where('name', '=', 'Laura Benítez').executeTakeFirstOrThrow();
        const template = await db.selectFrom('messageTemplates').select('id').where('name', '=', 'Verificación del negocio · WhatsApp').executeTakeFirstOrThrow();
        const prepared = await callApi({ handler: communicationPOST, path: '/_api/communication', cookie, body: { action: 'prepare_general', id: randomUUID(), accountId, contactId: String(laura.id), channel: 'whatsapp', purpose: 'verification', otherPurpose: null, templateId: String(template.id) } });
        assert.ok(typeof prepared.id === 'string' && typeof prepared.revision === 'number', 'The WhatsApp draft was not prepared');
        await callApi({ handler: communicationPOST, path: '/_api/communication', cookie, body: { action: 'dispatch', id: prepared.id, revision: prepared.revision, confirm: true } });
        whatsappText = String(prepared.body);
      }
    }
  }
  if (withMaterial) {
    // Created by the admin through the same request «Material» sends; a link, so the demo needs no file storage.
    await callApi({ handler: materialPOST, path: '/_api/sales_materials', cookie: await sessionCookie(admin.id), body: { action: 'create', id: randomUUID(), title: materialTitle, description: 'Qué es Hospeda y cómo te ayuda a recibir más reservas.', kind: 'deliverable', source: 'url', categoryIds: [], verticals: ['Alojamiento'], version: { url: 'https://hospeda.com.ar/' } } });
  }
  if (afterVisits) {
    // Video 10's two registrations, through the same request «Registrar comunicación» sends. The script runs them three days
    // earlier; here the follow-ups land where video 11 finds them: El Ceibo today, Hostería del Lago tomorrow.
    const arDay = (offset: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(now.getTime() + offset * 86400000));
    const register = async (name: string, how: string, outcome: string, date: string): Promise<void> => {
      const account = await db.selectFrom('crmAccounts').select('id').where('nombre', '=', name).where('deletedAt', 'is', null).executeTakeFirstOrThrow();
      await callApi({ handler: communicationRegisterPOST, path: '/_api/business/communication', cookie, body: { accountId: String(account.id), requestKey: randomUUID(), how, outcome, next: { kind: 'date', date } } });
    };
    await register(fixed.hero, 'in_person', 'interested', arDay(0));
    await register(fixed.taskBusiness, 'whatsapp', 'talked', arDay(1));
    if (afterTasks) {
      // Video 11's «Posponer» on El Ceibo's task: «No llegué», in 3 days, through the same request «Mis tareas» sends.
      const task = await db.selectFrom('crmTasks').innerJoin('crmAccounts', 'crmAccounts.id', 'crmTasks.accountId').select(['crmTasks.id', 'crmTasks.updatedAt'])
        .where('crmAccounts.nombre', '=', fixed.hero).where('crmTasks.completedAt', 'is', null).executeTakeFirstOrThrow();
      // On checkpoint 12 the dates run three days on: the task was due three days ago and was postponed to today.
      let version = new Date(task.updatedAt);
      if (afterStatuses) version = (await db.updateTable('crmTasks').set({ dueDate: arDay(-3) }).where('id', '=', task.id).returning('updatedAt').executeTakeFirstOrThrow()).updatedAt;
      await callApi({ handler: workPOST, path: '/_api/work', cookie, body: { action: 'task_postpone', taskId: String(task.id), expectedUpdatedAt: new Date(version).toISOString(), reasonCode: 'not_reached', date: arDay(afterStatuses ? 0 : 3) } });
      // Las Glicinas said no three months ago and asked to be called again today: registered now, then dated back.
      await register('Complejo Las Glicinas', 'call', 'not_interested', arDay(0));
      const glicinas = await db.selectFrom('crmAccounts').select('id').where('nombre', '=', 'Complejo Las Glicinas').executeTakeFirstOrThrow();
      const past = new Date(now.getTime() - 92 * 86400000);
      await db.updateTable('crmActivities').set({ occurredAt: past, createdAt: past }).where('accountId', '=', glicinas.id).execute();
      await db.updateTable('crmTasks').set({ createdAt: past, updatedAt: past }).where('accountId', '=', glicinas.id).execute();
      // Dating back writes its own journal rows (no actor): drop them and date the original ones back too.
      await db.deleteFrom('crmWorkJournal').where('accountId', '=', glicinas.id).where('actorEmail', 'is', null).execute();
      await db.updateTable('crmWorkJournal').set({ createdAt: past }).where('accountId', '=', glicinas.id).execute();
      if (afterStatuses) {
        // Video 12's four steps, through the same requests its dialogs send.
        const accountId = async (name: string): Promise<string> => String((await db.selectFrom('crmAccounts').select('id').where('nombre', '=', name).executeTakeFirstOrThrow()).id);
        await register('Complejo Las Glicinas', 'call', 'interested', arDay(7));
        await callApi({ handler: commercialPOST, path: '/_api/commercial', cookie, body: { action: 'dnc_record', accountId: await accountId('La Casa de los Lapachos'), reason: 'No quiere recibir más mensajes' } });
        await callApi({ handler: verificationPOST, path: '/_api/business/verification', cookie, body: { action: 'report_not_exists', accountId: await accountId('Refugio del Puerto'), note: 'Cerró, ahora hay una farmacia' } });
        await callApi({ handler: commercialPOST, path: '/_api/commercial', cookie, body: { action: 'refer', accountId: await accountId('Posada Río Uruguay'), referred: true, mode: 'help', note: 'Pide hablar con alguien de Hospeda' } });
        // Hospeda's video A1: Laura signed up, published El Ceibo and started the free trial. The three events go through the CRM's own
        // inbox and processor, which suggests the link the admin confirms in «Clientes de Hospeda».
        const userId = 'video-demo-laura';
        const at = (daysAgo: number): string => new Date(now.getTime() - daysAgo * 86400000).toISOString();
        /** The 10th of the month `back` months ago, at noon in Argentina: a payment's credit time. */
        const tenth = (back: number): Date => { const [y, m] = arDay(0).split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 - back, 10, 15)); return d; };
        const trialStart = withEarnings ? new Date(tenth(2).getTime() - 30 * 86400000) : new Date(at(2));
        const signUp = withEarnings ? new Date(trialStart.getTime() - 2 * 86400000) : new Date(at(3));
        const listing = { listingId: 'video-demo-ceibo', vertical: 'accommodation', ownerUserId: userId, name: fixed.hero, slug: 'casa-de-campo-el-ceibo', publicUrl: null, city: 'Colón', destinationName: 'Colón', email: null, phone: null, whatsapp: '+54 9 3447 000001' };
        const events: [string, string, Record<string, unknown>][] = [
          ['user.created', signUp.toISOString(), { userId, email: 'laura@ceibo.demo.test', displayName: 'Laura Benítez', firstName: 'Laura', lastName: 'Benítez', phones: { mobile: '+54 9 3447 000001', whatsapp: null, work: null, home: null }, city: 'Colón', region: 'Entre Ríos', createdAt: signUp.toISOString() }],
          ['listing.created', signUp.toISOString(), { ...listing, status: 'DRAFT', previousStatus: null }],
          ['listing.status_changed', trialStart.toISOString(), { ...listing, status: 'PUBLISHED', previousStatus: 'DRAFT' }],
          ['trial.started', trialStart.toISOString(), { trialId: 'video-demo-trial', startedAt: trialStart.toISOString(), endsAt: new Date(trialStart.getTime() + 30 * 86400000).toISOString() }],
        ];
        for (const [index, [type, occurredAt, data]] of events.entries()) {
          const id = randomUUID();
          await storeHospedaEvent({ envelope: hospedaEnvelopeSchema.parse({ id, seq: index + 1, type, version: 1, occurredAt, emittedAt: occurredAt, historical: false, naturalKey: `${type}:${id}`, subject: { userId, vertical: type.startsWith('user.') ? null : 'accommodation' }, data }), via: 'push' });
        }
        await processHospedaEvents({});
        if (afterSale) {
          // Video 13: Sofía registers the sale, Martín confirms it and links Laura's Hospeda customer, through the same requests.
          const adminCookie = await sessionCookie(admin.id);
          const hero = await accountId(fixed.hero);
          await callApi({ handler: communicationRegisterPOST, path: '/_api/business/communication', cookie, body: { accountId: hero, requestKey: randomUUID(), how: 'call', outcome: 'sold', next: { kind: 'none' } } });
          const sale = await db.selectFrom('crmAccountSales').select('id').where('accountId', '=', String(hero)).orderBy('id', 'desc').executeTakeFirstOrThrow();
          await callApi({ handler: reviewPOST, path: '/_api/admin/review', cookie: adminCookie, body: { action: 'confirm_sale', saleId: String(sale.id) } });
          const link = await db.selectFrom('hospedaLinks').select(['id', 'version']).where('userId', '=', userId).executeTakeFirstOrThrow();
          await callApi({ handler: linkDecidePOST, path: `/_api/admin/hospeda/links/${link.id}/decide`, cookie: adminCookie, body: { action: 'confirm', expectedVersion: link.version, business: { kind: 'existing', accountId: hero }, attribution: 'seller', sellerEmail: fixed.seller, commissionBase: 'list', fichaCompleta: false } });
          await seedLibrary({ adminEmail: admin.email, adminCookie });
          if (withEarnings) {
            // Laura's first two payments on the Básico plan. The CRM files a commission in the month it processes the payment, so each
            // one is processed with this process's clock on its credit day: the real ledger code puts «pago 1» and «pago 2» in their months.
            const plan = { planId: 'plan-basic', planSlug: 'basic', planName: 'Básico', planVersionId: 'pv-basic-1', vertical: 'accommodation', billingCycle: 'monthly', cycleMonths: 1, listAmountMinor: 1500000, monthlyListAmountMinor: 1500000, currency: 'ARS' };
            for (const sequence of [1, 2]) {
              const creditedAt = tenth(3 - sequence);
              const periodEnd = new Date(Date.UTC(creditedAt.getUTCFullYear(), creditedAt.getUTCMonth() + 1, 10, 15));
              const id = randomUUID();
              await atClock(creditedAt, async () => {
                await storeHospedaEvent({ envelope: hospedaEnvelopeSchema.parse({ id, seq: events.length + sequence, type: 'payment.credited', version: 1, occurredAt: creditedAt.toISOString(), emittedAt: creditedAt.toISOString(), historical: false, naturalKey: `payment.credited:${id}`, subject: { userId, vertical: 'accommodation' }, data: { creditId: `video-demo-credit-${sequence}`, paymentId: `video-demo-payment-${sequence}`, manualPaymentId: null, source: 'card', subscriptionId: 'video-demo-sub', chainId: 'video-demo-sub', subscriptionClass: 'PRINCIPAL', sequence, kind: 'period', periodStart: creditedAt.toISOString(), periodEnd: periodEnd.toISOString(), creditedAt: creditedAt.toISOString(), plan, addonInstanceId: null, chargedAmountMinor: 1500000, currency: 'ARS' } }), via: 'push' });
                await processHospedaEvents({});
              });
            }
            // Martín's «Anotar pago»: half of what Sofía earned, so «Saldo a cobrar» shows earned, paid and what is left.
            await callApi({ handler: payoutPOST, path: '/_api/admin/payouts', cookie: adminCookie, body: { sellerEmail: fixed.seller, paidOn: arDay(-3), amount: 7500, note: 'Comisión de octubre' } });
          }
        }
      }
    }
  }
  // Video 8's token «Notebook oficina», created through the same request «Crear token» sends; the take hands it to the script.
  const scriptToken = withScript ? (await callApi({ handler: tokenCreate, path: '/_api/userscript/tokens', cookie, body: { label: 'Notebook oficina' }, json: true })).token : undefined;
  assert.ok(admin.id);
  process.stdout.write(JSON.stringify({ cookie, adminCookie: await sessionCookie(admin.id), sellerEmail: seller.email, checkpoint, scriptToken, whatsappText, seededAt: new Date().toISOString() }) + '\n');
}

/**
 * Runs `run` with this process's clock moved to `at` (time keeps passing from there), then puts the real clock back. Only the seed
 * uses it, so the CRM's own code files a past payment in the month it was credited, as it would have when it happened.
 */
async function atClock<T>(at: Date, run: () => Promise<T>): Promise<T> {
  const RealDate = Date;
  const offset = at.getTime() - RealDate.now();
  class ShiftedDate extends RealDate {
    constructor(...args: unknown[]) {
      // No arguments means «now»; any other form (a time, a string, year/month/day parts) is a plain Date.
      if (args.length === 0) super(RealDate.now() + offset); else super(...(args as [number]));
    }
    static now(): number { return RealDate.now() + offset; }
  }
  globalThis.Date = ShiftedDate as DateConstructor;
  try { return await run(); } finally { globalThis.Date = RealDate; }
}

/**
 * Video 14's «Material»: the guide to send, an internal call script and a «Para tus redes» piece. The two files are written where
 * demo/r2-stub.mjs serves them and registered the way the e2e material tests do (tests/browser/material-share.e2e.ts): a material row
 * plus its version row with the object key. The internal script is a link, created through the admin's own request.
 */
async function seedLibrary({ adminEmail, adminCookie }: { adminEmail: string; adminCookie: string }): Promise<void> {
  const r2Dir = process['env'].CRM_VIDEO_R2_DIR;
  assert.ok(r2Dir, 'Set CRM_VIDEO_R2_DIR (the folder demo/r2-stub.mjs serves) to seed checkpoint 13.');
  const { mkdir, writeFile, readFile } = await import('node:fs/promises');
  const { join, dirname } = await import('node:path');
  const { rm, access } = await import('node:fs/promises');
  // The folder is wiped only when it is the demo store: the seed leaves a marker there, or the folder is new.
  const marker = join(r2Dir, '.crm-video-r2');
  const isDemoStore = await access(marker).then(() => true, () => false);
  const exists = await access(r2Dir).then(() => true, () => false);
  assert.ok(isDemoStore || !exists, `CRM_VIDEO_R2_DIR (${r2Dir}) already exists and is not the demo store (no .crm-video-r2 marker). Point it at a new folder.`);
  await mkdir(r2Dir, { recursive: true });
  await writeFile(marker, 'Demo R2 store for the seller training videos (videos/demo/seed.ts). Safe to delete.\n');
  await rm(join(r2Dir, 'materials'), { recursive: true, force: true });
  const fileMaterial = async ({ title, description, kind, fileName, mime, body }: { title: string; description: string; kind: 'deliverable' | 'social'; fileName: string; mime: string; body: Buffer }): Promise<void> => {
    const id = randomUUID();
    const key = `materials/${id}/v1-${randomUUID()}.${fileName.split('.').pop()}`;
    await mkdir(dirname(join(r2Dir, key)), { recursive: true });
    await writeFile(join(r2Dir, key), body);
    await sql`insert into crm_sales_materials(id, title, description, kind, source, created_by_email, verticals) values (${id}, ${title}, ${description}, ${kind}, 'file', ${adminEmail}, array['Alojamiento']::text[])`.execute(db);
    await sql`insert into crm_sales_material_versions(id, material_id, version, object_key, file_name, mime_type, byte_size, actor_email) values (${randomUUID()}, ${id}, 1, ${key}, ${fileName}, ${mime}, ${body.length}, ${adminEmail})`.execute(db);
    await sql`update crm_sales_materials set current_version = 1 where id = ${id}`.execute(db);
  };
  // The guide is an image rendered from HTML, so it reads like a real handout in the preview (a PDF would not show in headless Chromium).
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const guide = await (async () => {
    try {
      const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
      await page.setContent(`<html lang="es"><body style="font-family:system-ui,sans-serif;color:#0f2742;margin:0;padding:48px 40px;background:linear-gradient(#eaf5ff,#ffffff 60%);min-height:772px;box-sizing:border-box;zoom:1.75">
        <p style="color:#1677c9;font-weight:700;letter-spacing:.08em">HOSPEDA · GUÍA PARA ALOJAMIENTOS</p>
        <h1 style="font-size:40px;margin:8px 0 24px">Cómo completar tu ficha</h1>
        <p style="font-size:18px;line-height:1.5">Una ficha completa recibe más consultas. Seguí estos pasos desde tu panel de Hospeda.</p>
        <ol style="font-size:18px;line-height:1.9">
          <li><b>Fotos:</b> subí al menos 8, con buena luz. La primera es la portada.</li>
          <li><b>Descripción:</b> contá qué hace distinto a tu alojamiento y qué hay cerca.</li>
          <li><b>Servicios:</b> marcá todo lo que ofrecés (wifi, pileta, cochera, desayuno).</li>
          <li><b>Precios y temporadas:</b> cargá las tarifas para que los viajeros sepan qué esperar.</li>
          <li><b>Contacto:</b> revisá que tu WhatsApp y tu email estén al día.</li>
        </ol>
        <p style="margin-top:32px;font-size:16px;color:#4a6178">¿Dudas? Escribile a tu asesora de Hospeda.</p></body></html>`);
      return await page.screenshot({ type: 'png' });
    } finally { await browser.close(); }
  })();
  await fileMaterial({ title: libraryTitles.guide, description: 'Paso a paso para que el alojamiento deje su ficha completa en Hospeda.', kind: 'deliverable', fileName: 'como-completar-tu-ficha.png', mime: 'image/png', body: guide });
  // The launch post, as a JPEG under the cover limit, so the card shows the piece itself instead of a generic icon.
  const original = await readFile(join(process['env'].HOSPEDA_MARKETING_ASSETS_DIR ?? '/home/qazuor/projects/WEBS/marketing', 'PARA_PUBLICAR', '1.1 - post.png'));
  const shrink = await chromium.launch();
  const post = await (async () => {
    try {
      const page = await shrink.newPage({ viewport: { width: 1080, height: 1440 } });
      await page.setContent(`<body style="margin:0"><img style="display:block;width:1080px;height:1440px" src="data:image/png;base64,${original.toString('base64')}"></body>`);
      return await page.screenshot({ type: 'jpeg', quality: 82 });
    } finally { await shrink.close(); }
  })();
  await fileMaterial({ title: libraryTitles.social, description: 'Posteo de lanzamiento de Hospeda para tu Instagram o tu Facebook.', kind: 'social', fileName: 'hospeda-lanzamiento.jpg', mime: 'image/jpeg', body: post });
  await callApi({ handler: materialPOST, path: '/_api/sales_materials', cookie: adminCookie, body: { action: 'create', id: randomUUID(), title: libraryTitles.internal, description: 'Qué preguntar en la primera llamada y cómo responder las dudas más comunes.', kind: 'internal', source: 'url', categoryIds: [], verticals: ['Alojamiento'], version: { url: 'https://hospeda.com.ar/' } } });
}

try {
  await runSeed();
} finally {
  await db.destroy();
}

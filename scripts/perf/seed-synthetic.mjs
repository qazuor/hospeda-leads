import { hash } from "bcryptjs";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
if (process.env.CRM_TEST_DATABASE !== "1") throw new Error("CRM_TEST_DATABASE=1 is required for the synthetic dataset seed");

const socketPath = process.env.CRM_TEST_DATABASE_SOCKET;
const parsedUrl = new URL(databaseUrl);
const host = parsedUrl.hostname;
const localHost = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
const pgHost = process.env.PGHOST;
const localPgHost = !pgHost || ["localhost", "127.0.0.1", "::1", "[::1]"].includes(pgHost);
const unixSocketHost = host === "" && Boolean(socketPath) && localPgHost;
// Opt-in for a disposable container IP: CRM_PERF_ALLOW_HOST must equal the URL host exactly.
const allowedHost = process.env.CRM_PERF_ALLOW_HOST;
const allowlistedHost = Boolean(allowedHost) && host === allowedHost;
if (!localHost && !unixSocketHost && !allowlistedHost) {
  throw new Error("Synthetic dataset seed only allows a local DATABASE_URL host, CRM_TEST_DATABASE_SOCKET, or an exact CRM_PERF_ALLOW_HOST match");
}

const sql = postgres(databaseUrl, { max: 1, ...(socketPath ? { path: socketPath } : {}) });
// Spec 111 (§Rendimiento): businesses only, no managements. 2,000 businesses per seller is the «Mis negocios» target scale.
const counts = { accounts: 8000, contacts: 10000, tasks: 9000, activities: 50000, notes: 6000 };
const batchSize = 1000;
let state = 0x5eed1234;
function random() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 0x100000000;
}
function pick(values) { return values[Math.floor(random() * values.length)]; }
function chunks(values, size = batchSize) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}
async function insertJson(tx, table, columns, types, rows) {
  for (const batch of chunks(rows)) {
    const json = JSON.stringify(batch);
    const definitions = columns.map((column, index) => `${column} ${types[index]}`).join(",");
    await tx.unsafe(
      `INSERT INTO ${table} (${columns.join(",")}) SELECT ${columns.join(",")} FROM jsonb_to_recordset($1::text::jsonb) AS rows(${definitions})`,
      [json],
    );
  }
}

const cities = ["Concepción del Uruguay", "Colón", "Gualeguaychú", "Paraná", "Victoria", "Federación", "Concordia"];
const verticals = ["Alojamiento", "Gastronomía", "Actividades", "Turismo rural"];
// Spec 111 business statuses, weighted towards the open ones a seller works every day.
const statuses = ["new", "new", "new", "contacted", "contacted", "interested", "sold_pending", "client", "not_interested"];
const names = ["La Ribera", "Los Aromos", "Casa del Río", "El Ceibo", "Las Acacias", "Puerto Viejo", "Brisa Norte"];
const firstNames = ["Ana", "Carlos", "Lucía", "Mateo", "Sofía", "Julián", "Valentina", "Tomás", "Micaela", "Facundo"];
const lastNames = ["Gómez", "Pérez", "Fernández", "López", "Martínez", "Díaz", "Acosta", "Benítez"];
const sellers = Array.from({ length: 4 }, (_, index) => ({
  email: `seller${index + 1}@example.test`, name: `Vendedor ${index + 1}`, role: "user",
}));
const users = [{ email: "admin@example.com", name: "Admin Test", role: "admin" }, ...sellers];
const passwordHash = await hash("test-password-123", 10);
const day = offset => new Date(Date.UTC(2026, 9, 20 + offset)).toISOString().slice(0, 10);

try {
  await sql.begin(async tx => {
    const existing = await tx`SELECT count(*)::int AS count FROM crm_accounts WHERE nombre LIKE 'Perf synthetic #%';`;
    if (existing[0].count > 0) throw new Error("Synthetic dataset already exists; use a freshly migrated and seeded local database");

    for (const user of users) {
      await tx`INSERT INTO authorized_emails(email,display_name,active) VALUES(${user.email},${user.name},true) ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,active=true`;
    }
    const userRows = await tx`
      INSERT INTO users(email,display_name,role)
      SELECT email,name,role FROM jsonb_to_recordset(${JSON.stringify(users)}::text::jsonb) AS u(email text,name text,role user_role)
      ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,role=EXCLUDED.role RETURNING id,email
    `;
    for (const user of userRows) await tx`INSERT INTO user_passwords(user_id,password_hash) VALUES(${user.id},${passwordHash}) ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash`;
    for (const [index, name] of verticals.entries()) await tx`INSERT INTO crm_verticals(name,sort_order,active) VALUES(${name},${index + 1},true) ON CONFLICT(name) DO NOTHING`;
    for (const name of cities) await tx`INSERT INTO crm_cities(name,active) VALUES(${name},true) ON CONFLICT(name) DO NOTHING`;

    const accountRows = Array.from({ length: counts.accounts }, (_, index) => ({
      nombre: `Perf synthetic #${String(index + 1).padStart(4, "0")} ${pick(names)}`,
      ciudad: pick(cities), tipo: pick(verticals), email: `business${index + 1}@example.test`,
      telefono: `+54934${String(20000000 + Math.floor(random() * 79999999))}`,
      assigned_user_email: sellers[index % sellers.length].email, status: pick(statuses),
      no_answer_streak: Math.floor(random() * 4), do_not_contact: random() < 0.03,
      verified_at: random() < 0.4 ? "2026-10-01T12:00:00.000Z" : null,
      deleted_at: random() < 0.02 ? "2026-09-15T12:00:00.000Z" : null,
    }));
    const accounts = [];
    for (const batch of chunks(accountRows)) {
      const inserted = await tx`
        INSERT INTO crm_accounts(nombre,ciudad,tipo,email,telefono,assigned_user_email,status,no_answer_streak,do_not_contact,verified_at,deleted_at)
        SELECT nombre,ciudad,tipo,email,telefono,assigned_user_email,status,no_answer_streak,do_not_contact,verified_at,deleted_at
        FROM ROWS FROM (jsonb_to_recordset(${JSON.stringify(batch)}::text::jsonb) AS (nombre text,ciudad text,tipo text,email text,telefono text,assigned_user_email text,status text,no_answer_streak integer,do_not_contact boolean,verified_at timestamptz,deleted_at timestamptz)) WITH ORDINALITY AS a
        ORDER BY ordinality
        RETURNING id
      `;
      accounts.push(...inserted.map(row => row.id));
    }
    await tx`INSERT INTO crm_account_classifications(account_id,tipo) SELECT a.id,a.tipo FROM crm_accounts a WHERE a.nombre LIKE 'Perf synthetic #%' AND a.deleted_at IS NULL ON CONFLICT DO NOTHING`;
    // Trashed businesses accept no new children (crm_active_account_guard).
    const live = accounts.filter((_, index) => !accountRows[index].deleted_at);
    const ownerOf = new Map(accounts.map((id, index) => [id, accountRows[index].assigned_user_email]));

    const contactRows = Array.from({ length: counts.contacts }, (_, index) => {
      const accountId = index < live.length ? live[index] : pick(live);
      return {
        account_id: accountId, name: `${pick(firstNames)} ${pick(lastNames)}`,
        phone: `+54934${String(20000000 + Math.floor(random() * 79999999))}`,
        email: `contact${index + 1}@example.test`, is_primary: index < live.length,
      };
    });
    await insertJson(tx, "crm_contacts", ["account_id", "name", "phone", "email", "is_primary"], ["bigint", "text", "text", "text", "boolean"], contactRows);

    const taskRows = Array.from({ length: counts.tasks }, (_, index) => {
      const accountId = pick(live);
      const pending = random() < 0.3;
      return {
        account_id: accountId,
        title: `${pick(["Llamar", "Enviar información", "Retomar contacto", "Hacer seguimiento"])} ${index + 1}`,
        type_id: pick(["followup", "call", "message", "meeting", "visit", "other"]),
        assigned_user_email: ownerOf.get(accountId), due_date: day(Math.floor(random() * 60) - 20),
        priority: pick(["alta", "media", "baja"]), status: pending ? "pending" : "completed",
        // A completed task must have a completion timestamp; pending tasks must not.
        completed_at: pending ? null : "2026-10-20T12:00:00.000Z",
        kind: pick(["manual", "next_contact", "next_contact", "retake"]), origin: pick(["self", "self", "automatic", "admin"]),
      };
    });
    const completedTasks = [];
    for (const batch of chunks(taskRows)) {
      const inserted = await tx`
        INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,priority,status,completed_at,kind,origin)
        SELECT account_id,title,type_id,assigned_user_email,due_date,priority,status,completed_at,kind,origin
        FROM ROWS FROM (jsonb_to_recordset(${JSON.stringify(batch)}::text::jsonb) AS (account_id bigint,title text,type_id text,assigned_user_email text,due_date date,priority text,status text,completed_at timestamptz,kind text,origin text)) WITH ORDINALITY AS t
        ORDER BY ordinality
        RETURNING id
      `;
      // crm_activities.task_id is unique and the app creates it when a task is completed, so only completed tasks may own an activity.
      for (const [batchIndex, row] of inserted.entries()) if (batch[batchIndex].status === "completed") completedTasks.push({ id: row.id, accountId: batch[batchIndex].account_id });
    }

    // Registered communications (how/outcome) feed «Último contacto»; the rest are plain activities.
    const activityRows = Array.from({ length: counts.activities }, (_, index) => {
      const task = index < completedTasks.length ? completedTasks[index] : null;
      const accountId = task?.accountId ?? pick(live);
      const communication = random() < 0.7;
      return {
        account_id: accountId, task_id: task?.id ?? null,
        type_id: pick(["followup", "call", "message", "meeting", "visit", "other"]),
        title: `Actividad sintética ${index + 1}`,
        occurred_at: new Date(Date.UTC(2026, 0, 1 + Math.floor(random() * 292), Math.floor(random() * 24))).toISOString(),
        participants: "", contact_ids: [],
        how: communication ? pick(["call", "whatsapp", "in_person", "instagram", "other"]) : null,
        outcome: communication ? pick(["no_answer", "talked", "interested", "not_interested"]) : null,
        notes: `Registro sintético ${index + 1}`, actor_email: ownerOf.get(accountId),
      };
    });
    await insertJson(tx, "crm_activities", ["account_id", "task_id", "type_id", "title", "occurred_at", "participants", "contact_ids", "how", "outcome", "notes", "actor_email"], ["bigint", "bigint", "text", "text", "timestamptz", "text", "jsonb", "text", "text", "text", "text"], activityRows);

    const noteRows = Array.from({ length: counts.notes }, (_, index) => {
      const accountId = pick(live);
      return { account_id: accountId, body: `Nota sintética ${index + 1}: seguimiento de prueba para mediciones locales.`, author_email: ownerOf.get(accountId) };
    });
    await insertJson(tx, "crm_account_notes", ["account_id", "body", "author_email"], ["bigint", "text", "text"], noteRows);
  });

  const tableNames = ["crm_accounts", "crm_contacts", "crm_tasks", "crm_activities", "crm_account_notes"];
  const finalCounts = {};
  for (const table of tableNames) {
    const [row] = await sql.unsafe(`SELECT count(*)::int AS count FROM ${table}`);
    finalCounts[table] = row.count;
  }
  console.log("Synthetic dataset inserted successfully.");
  console.log("Final table row counts:");
  for (const [table, count] of Object.entries(finalCounts)) console.log(`  ${table}: ${count}`);
} finally {
  await sql.end();
}

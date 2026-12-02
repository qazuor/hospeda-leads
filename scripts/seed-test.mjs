import { hash } from "bcryptjs";
import postgres from "postgres";

// Spec 111 synthetic seed (no managements): businesses in every status, tasks of every kind (including a general one), a pending sale,
// a business request, a «no existe» report and a notice. Destructive by contract: only for a disposable database.
const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error("DATABASE_URL is required");
if(process.env.CRM_TEST_DATABASE!=='1')throw new Error('CRM_TEST_DATABASE=1 is required for the destructive test seed');
const sql=postgres(databaseUrl,{max:1,path:process.env.CRM_TEST_DATABASE_SOCKET});
const passwordHash=await hash("test-password-123",10);
const ADMIN='admin@example.com',SELLER='seller@example.com';

/** Argentine calendar day `offset` days from today (YYYY-MM-DD). */
const day=offset=>{
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const d=new Date(`${today}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);
};

await sql.begin(async tx=>{
  await tx`
    INSERT INTO authorized_emails(email,display_name,active)
    VALUES(${ADMIN},'Admin Test',true),(${SELLER},'Vendedora Test',true)
    ON CONFLICT(email) DO UPDATE SET active=true
  `;
  const users=await tx`
    INSERT INTO users(email,display_name,role,sex)
    VALUES(${ADMIN},'Admin Test','admin',NULL),(${SELLER},'Vendedora Test','user','F')
    ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,role=EXCLUDED.role
    RETURNING id
  `;
  for(const user of users)await tx`
    INSERT INTO user_passwords(user_id,password_hash)
    VALUES(${user.id},${passwordHash})
    ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash
  `;
  for(const [name,order] of [['Alojamiento',1],['Gastronomía',2],['Experiencias',3]])await tx`
    INSERT INTO crm_verticals(name,sort_order,active) VALUES(${name},${order},true) ON CONFLICT(name) DO NOTHING
  `;
  for(const city of ['Concepción del Uruguay','Colón'])await tx`INSERT INTO crm_cities(name,active) VALUES(${city},true) ON CONFLICT(name) DO NOTHING`;

  // One business per status. The first keeps the historical name other suites look up.
  const businesses=[
    {nombre:'Negocio de prueba',tipo:'Alojamiento',ciudad:'Concepción del Uruguay',email:'lead@example.com',owner:ADMIN,status:'new',verified:false},
    {nombre:'Hostería del Río',tipo:'Alojamiento',ciudad:'Colón',telefono:'3447 421180',owner:SELLER,status:'new',verified:true},
    {nombre:'Parrilla La Costa',tipo:'Gastronomía',ciudad:'Colón',whatsapp:'+54 9 3447 55-1111',owner:SELLER,status:'contacted',verified:true},
    {nombre:'Cabañas El Ñandú',tipo:'Alojamiento',ciudad:'Colón',perfilInstagram:'@cabanaselnandu',owner:SELLER,status:'interested',verified:true},
    {nombre:'Kayak Uruguay',tipo:'Experiencias',ciudad:'Concepción del Uruguay',owner:SELLER,status:'sold_pending',verified:true},
    {nombre:'Hotel Centro',tipo:'Alojamiento',ciudad:'Concepción del Uruguay',owner:ADMIN,status:'client',verified:true},
    {nombre:'Bar del Puerto',tipo:'Gastronomía',ciudad:'Colón',owner:SELLER,status:'not_interested',verified:true},
    {nombre:'Camping Sin Dueño',tipo:'Alojamiento',ciudad:'Colón',owner:null,status:'new',verified:false},
  ];
  const ids={};
  for(const b of businesses){
    const [row]=await tx`
      INSERT INTO crm_accounts(nombre,tipo,ciudad,email,telefono,whatsapp,perfil_instagram,assigned_user_email,status,verified_at,verified_by_email)
      VALUES(${b.nombre},${b.tipo},${b.ciudad},${b.email??null},${b.telefono??null},${b.whatsapp??null},${b.perfilInstagram??null},${b.owner},${b.status},
        ${b.verified?new Date():null},${b.verified?(b.owner??ADMIN):null})
      RETURNING id
    `;
    ids[b.nombre]=row.id;
    // Keep the business classifications consistent with the display copy (spec 106).
    await tx`INSERT INTO crm_account_classifications(account_id,tipo,subtipo) VALUES(${row.id},${b.tipo},NULL)`;
  }
  await tx`INSERT INTO crm_contacts(account_id,name,position,phone,is_primary) VALUES(${ids['Hostería del Río']},'Marta','Dueña','3447 421180',true)`;

  // A registered communication explains the sold_pending business; its sale is pending admin confirmation.
  const [activity]=await tx`
    INSERT INTO crm_activities(account_id,type_id,title,occurred_at,how,outcome,actor_email)
    VALUES(${ids['Kayak Uruguay']},'call','Llamada · Vendido',now(),'call','sold',${SELLER}) RETURNING id
  `;
  await tx`INSERT INTO crm_account_sales(account_id,seller_email,previous_status,activity_id) VALUES(${ids['Kayak Uruguay']},${SELLER},'interested',${activity.id})`;
  await tx`UPDATE crm_accounts SET no_answer_streak=2 WHERE id=${ids['Parrilla La Costa']}`;

  // Tasks of every kind and origin, plus a general task without business.
  const tasks=[
    {account:ids['Hostería del Río'],title:'Volver a llamar',kind:'next_contact',origin:'automatic',due:day(-1),assignee:SELLER},
    {account:ids['Cabañas El Ñandú'],title:'Seguir con la propuesta',kind:'next_contact',origin:'automatic',due:day(0),assignee:SELLER},
    {account:ids['Bar del Puerto'],title:'Retomar',kind:'retake',origin:'automatic',due:day(90),assignee:SELLER},
    {account:ids['Kayak Uruguay'],title:'Preguntarle cómo le va',kind:'sold_followup',origin:'automatic',due:day(7),assignee:SELLER},
    {account:ids['Parrilla La Costa'],title:'Llevar folletos',kind:'manual',origin:'self',due:day(2),assignee:SELLER},
    {account:ids['Negocio de prueba'],title:'Revisar datos de contacto',kind:'manual',origin:'admin',due:day(1),assignee:SELLER},
    {account:null,title:'Preparar la reunión del lunes',kind:'manual',origin:'self',due:day(3),assignee:SELLER},
  ];
  for(const t of tasks)await tx`
    INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,kind,origin,created_by_email)
    VALUES(${t.account},${t.title},'followup',${t.assignee},${t.due},${t.kind},${t.origin},${t.origin==='admin'?ADMIN:t.origin==='self'?t.assignee:null})
  `;

  // Admin review queue: a pending request for an unassigned business and a «no existe» report.
  await tx`INSERT INTO crm_business_requests(account_id,requester_email,kind,owner_at_request) VALUES(${ids['Camping Sin Dueño']},${SELLER},'assign',NULL)`;
  await tx`INSERT INTO crm_account_reports(account_id,reporter_email,note) VALUES(${ids['Negocio de prueba']},${SELLER},'Cerró el año pasado')`;
  await tx`INSERT INTO crm_account_notes(account_id,author_email,body) VALUES(${ids['Hostería del Río']},${SELLER},'Atiende a la tarde')`;
  await tx`INSERT INTO crm_notices(user_email,kind,account_id,title,body,link) VALUES(${SELLER},'task_assigned',${ids['Negocio de prueba']},'El admin te asignó una tarea','Revisar datos de contacto','/tasks')`;
});
console.log("Seed completed");
await sql.end();

import {describe,expect,it,vi,beforeEach,afterEach} from 'vitest';
import type {CompiledQuery,DatabaseConnection,Driver,QueryResult} from 'kysely';
const h=vi.hoisted(()=>({compiled:[] as {sql:string;parameters:unknown[]}[],session:{getServerUserSession:vi.fn()}}));
vi.mock('../helpers/getServerUserSession',()=>h.session);
vi.mock('../helpers/db',async()=>{
  const {CamelCasePlugin,Kysely,PostgresAdapter,PostgresIntrospector,PostgresQueryCompiler}=await import('kysely');
  const {kyselyIdentifierOverrides}=await import('../helpers/schema');
  class Plugin extends CamelCasePlugin{protected override snakeCase(s:string):string{return kyselyIdentifierOverrides[s]??super.snakeCase(s)}}
  // Records the compiled SQL of every statement without any database; count queries get one row so the handler completes.
  class Connection implements DatabaseConnection{
    async executeQuery<R>(query:CompiledQuery):Promise<QueryResult<R>>{
      h.compiled.push({sql:query.sql,parameters:[...query.parameters]});
      return {rows:/^select count\(/i.test(query.sql)?[{count:'0'} as R]:[]};
    }
    // eslint-disable-next-line require-yield
    async *streamQuery():AsyncIterableIterator<never>{throw new Error('not supported')}
  }
  class RecordingDriver implements Driver{
    async init(){} async acquireConnection(){return new Connection()} async beginTransaction(){} async commitTransaction(){} async rollbackTransaction(){} async releaseConnection(){} async destroy(){}
  }
  return {db:new Kysely({dialect:{createAdapter:()=>new PostgresAdapter(),createDriver:()=>new RecordingDriver(),createIntrospector:db=>new PostgresIntrospector(db),createQueryCompiler:()=>new PostgresQueryCompiler()},plugins:[new Plugin()]})};
});
import {handle} from './leads_GET';

const user={id:7,email:'seller@example.com',displayName:'Vendedor Ñandú',role:'user'};
const admin={...user,role:'admin'};
const json=(value:unknown)=>JSON.stringify(value);
const rule=(field:string,operator:string,value?:string,value2?:string)=>({field,operator,...(value===undefined?{}:{value}),...(value2===undefined?{}:{value2})});
// Spec 111: each case is a query string; the matrix covers every branch of the filter builder over crm_accounts.
const cases:Record<string,{query:Record<string,string>;user?:typeof user}>={
  'business default seller':{query:{pageSize:'50',sortBy:'nombre',sortDir:'asc'}},
  'business default admin':{query:{pageSize:'50'},user:admin},
  'quick search with ñ and accents':{query:{q:'Ñandú José cañón'}},
  'quick search by phone in another format':{query:{q:'+54 9 351 555-1234'}},
  'set filters include/exclude':{query:{ciudades:json(['Paraná','__EMPTY__']),excludeCiudades:json(['Gualeguay']),tipos:json(['Alojamiento','__EMPTY__']),excludeSubtipos:json(['__EMPTY__','Hotel']),assignedUsers:json(['u@example.com']),suscripciones:json(['__EMPTY__']),excludeOrigenes:json(['__EMPTY__','web']),origenes:json(['x'])},user:admin},
  'singular legacy filters':{query:{ciudad:'Paraná',tipo:'Alojamiento',subtipo:'Hotel',assignedUser:'u@x.com'}},
  'text filters all modes':{query:{textFilters:json([{field:'nombre',mode:'contains',value:' Ñu '},{field:'email',mode:'not_contains',value:'Gmail'},{field:'telefono',mode:'equals',value:'123'},{field:'contactPhone',mode:'contains',value:'222'},{field:'whatsapp',mode:'not_empty'},{field:'sitioWeb',mode:'not_equals',value:'x'},{field:'contactName',mode:'empty'}])}},
  'date filters':{query:{dateFilters:json([{field:'fechaCreacion',from:'2026-01-02',to:'2026-02-03'},{field:'updatedAt',presence:'with'},{field:'fechaProximaAccion',presence:'without'},{field:'fechaUltimoContacto',presence:'all',from:'2026-03-01'}])}},
  'ids':{query:{idExact:' H5 ',idMin:'2',idMax:'9'}},
  'notes contains':{query:{notesMode:'contains',notesText:'Ñoño'}},
  'notes not_equals':{query:{notesMode:'not_equals',notesText:'x'}},
  'notes empty':{query:{notesMode:'empty'}},
  'filter groups AND of OR':{query:{filterGroups:json([
    {rules:[rule('ciudad','eq','Paraná'),rule('ciudad','eq','__EMPTY__'),rule('businessStatus','neq','client')]},
    {rules:[rule('nombre','contains','Ñandú'),rule('email','not_contains','x'),rule('telefono','eq','1'),rule('urlGmap','empty'),rule('perfilInstagram','not_empty')]},
  ])}},
  'filter groups current user and classifications':{query:{filterGroups:json([{rules:[rule('assignedUserEmail','eq','__CURRENT_USER__'),rule('tipo','eq','Alojamiento'),rule('subtipo','neq','__EMPTY__'),rule('tipo','empty')]}])},user:admin},
  'filter groups dates':{query:{filterGroups:json([{rules:[rule('fechaCreacion','on','2026-01-02'),rule('fechaUltimoContacto','before','2026-01-02'),rule('fechaProximaAccion','after','2026-01-02'),rule('updatedAt','between','2026-01-02','2026-02-02'),rule('createdAt','empty')]}])}},
  'filter groups notes':{query:{filterGroups:json([{rules:[rule('notes','contains','Ñu'),rule('notes','neq','b'),rule('notes','not_empty')]}])}},
  'filter groups spec 111 fields':{query:{filterGroups:json([{rules:[rule('verified','is_true'),rule('doNotContact','is_false'),rule('noAnswerStreak','gte','2'),rule('noAnswerStreak','between','1','3'),rule('businessStatus','eq','interested'),rule('businessStatus','empty'),rule('id','eq','H4')]}])}},
  'legacy filters are dropped':{query:{estados:json(['Nuevo']),prioridades:json(['Alta']),recurrent:'true',classification:'won',sortBy:'prioridad',filterGroups:json([{rules:[rule('estado','eq','Nuevo')]},{rules:[rule('businessStatus','eq','reviewed'),rule('ciudad','eq','Colón')]}])}},
  'deleted filter admin':{query:{filterGroups:json([{rules:[rule('deletedAt','is_true')]}])},user:admin},
  'contact presence + inactivity + next action':{query:{contactPresence:'contacted',inactiveDays:'30',nextAction:'overdue'}},
  'no contact + commercial status':{query:{contactPresence:'noContact',commercialStatus:'client'}},
  'sort by business status':{query:{sortBy:'businessStatus',sortDir:'desc'}},
  'sort by no answer streak':{query:{sortBy:'noAnswerStreak',sortDir:'asc'}},
  'anchor page':{query:{anchorAccountId:'12',alignAnchorPage:'true',pageSize:'25',page:'3'}},
  'filter options include':{query:{filterOptions:'include'}},
  'admin export':{query:{exportAll:'true'},user:admin},
};

describe('leads_GET compiled SQL (spec 111 projection over crm_accounts)',()=>{
  beforeEach(()=>{h.compiled.length=0;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-20T15:00:00Z'))});
  afterEach(()=>{vi.useRealTimers()});
  for(const [name,{query,user:who}] of Object.entries(cases)){
    it(`compiles ${name}`,async()=>{
      h.session.getServerUserSession.mockResolvedValue({user:who??user});
      const response=await handle(new Request('http://x/_api/leads?'+new URLSearchParams(query)));
      expect(response.status).toBe(200);
      const normalized=h.compiled.map(({sql,parameters})=>({sql,parameters:parameters.map(p=>p instanceof Date?'Date:'+p.toISOString():p)}));
      expect(normalized.every(({sql})=>!/\bleads\b/.test(sql.replace(/"leads"/g,'')))).toBe(true);
      await expect(JSON.stringify(normalized,null,1)+'\n').toMatchFileSnapshot(`./__sql_snapshots__/leads_GET/${name.replace(/[^a-z0-9]+/gi,'-')}.json`);
    });
  }
  it('lists every live business for a seller, keeping her next-task columns scoped to her own tasks',async()=>{
    h.session.getServerUserSession.mockResolvedValue({user});
    await handle(new Request('http://x/_api/leads?filterOptions=include'));
    const statements=h.compiled.filter(({sql})=>sql.includes('crm_accounts a'));
    expect(statements.length).toBeGreaterThan(0);
    for(const statement of statements){
      expect(statement.sql).not.toContain('b.assigned_user_email=');
      expect(statement.sql).toContain('a.archived_at is null');
      expect(statement.sql).toContain('t.assigned_user_email=');
      expect(statement.parameters).toContain(user.email);
    }
  });
  it('flags removed legacy filters',async()=>{
    h.session.getServerUserSession.mockResolvedValue({user});
    const response=await handle(new Request('http://x/_api/leads?'+new URLSearchParams({estados:json(['Nuevo'])})));
    expect(await response.text()).toContain('"removedLegacyFilters":true');
  });
  it('rejects a seller export',async()=>{
    h.session.getServerUserSession.mockResolvedValue({user});
    const response=await handle(new Request('http://x/_api/leads?exportAll=true'));
    expect(response.status).toBe(403);
    expect(h.compiled).toHaveLength(0);
  });
  it('rejects the trash filter for a seller',async()=>{
    h.session.getServerUserSession.mockResolvedValue({user});
    const response=await handle(new Request('http://x/_api/leads?'+new URLSearchParams({filterGroups:json([{rules:[rule('deletedAt','is_true')]}])})));
    expect(response.status).toBe(403);
  });
});

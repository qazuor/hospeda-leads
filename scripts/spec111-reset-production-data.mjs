// Spec 111 (Fase 7, T-701): production data step, run by the operator with the owner's written OK. Never by an agent.
// Runbook: docs/spec111-runbook-datos-produccion.md. Runs on the 066 schema, before the deploy that applies migrations 067–072.
//
//   Dry run (default): node scripts/spec111-reset-production-data.mjs
//     Executes every statement in one transaction and ROLLS BACK; prints the business groups and the rows per step.
//   Execute:           node scripts/spec111-reset-production-data.mjs --execute --database-name=<db> --expect-keep=<N> --expect-delete=<M>
//     <db> must equal current_database(); N and M are the counts of the dry run. One SERIALIZABLE transaction; any mismatch aborts.
//
// The app must be stopped: the step takes exclusive locks while it disables user triggers (audit and projections) on the tables it empties.
import postgres from 'postgres';
import {ResetAbort,runReset} from './lib/spec111Reset.mjs';

const args=process.argv.slice(2);
const flag=name=>args.includes('--'+name);
const value=name=>{const hit=args.find(a=>a.startsWith('--'+name+'='));return hit?hit.slice(name.length+3):undefined;};
const known=new Set(['execute','database-name','expect-keep','expect-delete']);
const unknown=args.filter(a=>!known.has(a.replace(/^--/,'').split('=')[0]));
if(unknown.length)throw new Error('Argumentos desconocidos: '+unknown.join(' '));
const execute=flag('execute');
const count=name=>{const raw=value(name);if(raw===undefined||!/^\d+$/.test(raw))throw new Error(`--${name}=<número> es obligatorio con --execute (copialo del dry run).`);return Number(raw);};
const url=process.env.DATABASE_URL;
if(!url)throw new Error('Falta DATABASE_URL (exportala en la sesión; el script no lee archivos .env).');

const database=postgres(url,{max:1,prepare:false,onnotice:()=>{}});
const rollback=new Error('dry run rollback');
let report;
try{
 if(execute){
  const name=value('database-name'),expectKeep=count('expect-keep'),expectDelete=count('expect-delete');
  if(!name)throw new Error('--database-name=<nombre> es obligatorio con --execute.');
  const [{current}]=await database`SELECT current_database() AS current`;
  if(current!==name)throw new ResetAbort(`--database-name=${name} no coincide con la base conectada (${current}).`);
  await database.begin('ISOLATION LEVEL SERIALIZABLE',async tx=>{report=await runReset({tx,expectKeep,expectDelete});});
 }else{
  await database.begin('ISOLATION LEVEL SERIALIZABLE',async tx=>{report=await runReset({tx});throw rollback;}).catch(error=>{if(error!==rollback)throw error;});
 }
 const [{current}]=await database`SELECT current_database() AS current`;
 console.log(execute?`EJECUTADO en ${current}. Ahora: verificación posterior del runbook y deploy (067–072).`:`DRY RUN en ${current}: nada se guardó.`);
 console.log('Negocios:',JSON.stringify({keep:report.groups.keep,delete:report.groups.delete,keepArchived:report.groups.keepArchived,keepClients:report.groups.keepClients,keepDnc:report.groups.keepDnc}));
 console.log('Por responsable:',JSON.stringify(report.groups.byOwner));
 console.log('Filas por paso:');for(const [step,n] of Object.entries(report.steps))console.log(`  ${step}: ${n}`);
 console.log('Después:',JSON.stringify(report.remaining));
 if(!execute)console.log(`Para ejecutar: --execute --database-name=${current} --expect-keep=${report.groups.keep} --expect-delete=${report.groups.delete}`);
}catch(error){
 console.error(error instanceof ResetAbort?'ABORTADO: '+error.message:error);
 process.exitCode=1;
}finally{
 await database.end();
}

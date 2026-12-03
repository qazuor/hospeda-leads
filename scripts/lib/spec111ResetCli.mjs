// Spec 111 (T-701): argument handling, transaction and report of the production data step. The entry point
// (scripts/spec111-reset-production-data.mjs) only builds the connection; tests call runResetCli with their own connection so the
// real dry-run ROLLBACK and execute paths are exercised.
import {ResetAbort,formatCounts,parseCounts,runReset} from './spec111Reset.mjs';

const KNOWN=new Set(['execute','resume','database-name','comarca-id','expect-businesses','expect-comarca','expect-deleted','expect-carried']);

/**
 * Parses the arguments, runs the step (dry run: one SERIALIZABLE transaction rolled back; execute: committed) and prints the report.
 * @param {{sql: import('postgres').Sql; args: string[]; log?: (line:string)=>void; error?: (line:unknown)=>void}} input
 * @returns {Promise<{exitCode:number; report?: Awaited<ReturnType<typeof runReset>>; command?: string}>}
 */
export async function runResetCli({sql,args,log=console.log,error=console.error}){
 const flag=name=>args.includes('--'+name);
 const value=name=>{const hit=args.find(a=>a.startsWith('--'+name+'='));return hit?hit.slice(name.length+3):undefined;};
 const required=name=>{const raw=value(name);if(raw===undefined)throw new ResetAbort(`--${name}=… es obligatorio con --execute (copialo del dry run).`);return raw;};
 const id=raw=>{if(raw!==undefined&&!/^[1-9]\d*$/.test(raw))throw new ResetAbort(`Id inválido: «${raw}».`);return raw;};
 try{
  const unknown=args.filter(a=>!KNOWN.has(a.replace(/^--/,'').split('=')[0]));
  if(unknown.length)throw new ResetAbort('Argumentos desconocidos: '+unknown.join(' '));
  const execute=flag('execute'),resume=flag('resume'),comarcaId=id(value('comarca-id'));
  let report;
  if(execute){
   const name=required('database-name'),businesses=required('expect-businesses');
   if(!/^\d+$/.test(businesses))throw new ResetAbort('--expect-businesses debe ser un número.');
   const expect={expectBusinesses:Number(businesses),expectComarca:id(required('expect-comarca')),
    expectDeleted:parseCounts(required('expect-deleted')),expectCarried:parseCounts(required('expect-carried'))};
   const [{current}]=await sql`SELECT current_database() AS current`;
   if(current!==name)throw new ResetAbort(`--database-name=${name} no coincide con la base conectada (${current}).`);
   await sql.begin('ISOLATION LEVEL SERIALIZABLE',async tx=>{report=await runReset({tx,resume,comarcaId,...expect});});
  }else{
   const rollback=new Error('dry run rollback');
   await sql.begin('ISOLATION LEVEL SERIALIZABLE',async tx=>{report=await runReset({tx,resume,comarcaId});throw rollback;}).catch(e=>{if(e!==rollback)throw e;});
  }
  const [{current}]=await sql`SELECT current_database() AS current`;
  const {comarca,groups,deleted,carried,remaining}=report;
  log(execute?`EJECUTADO en ${current}. Ahora: verificación posterior del runbook y deploy inmediato (067–074).`:`DRY RUN en ${current}: nada se guardó.`);
  log(`La Comarca: #${comarca.id} «${comarca.nombre}» (${comarca.ciudad??'sin ciudad'}, ${comarca.owner??'sin responsable'}). Coincidencias: ${comarca.listing}`);
  const {mapping,byOwner,...counts}=groups;
  log('Negocios (no se borra ninguno): '+JSON.stringify(counts));
  log('Por responsable: '+JSON.stringify(byOwner));
  log('Estado que pondrá la 068 (estado viejo, filtrado, cliente → estado nuevo, verificado: cantidad):');
  for(const r of mapping)log(`  ${r.oldStatus}, ${r.filtered?'filtrado':'sin filtrar'}, ${r.client?'cliente':'no cliente'} → ${r.newStatus}, ${r.verified?'Verificado':'sin verificar'}: ${r.n}`);
  log('Filas borradas por tabla:');for(const [table,n] of Object.entries(deleted))log(`  ${table}: ${n}`);
  log('Filas apartadas en esta corrida para la 074: '+JSON.stringify(carried));
  log('Después: '+JSON.stringify(remaining));
  const command=`--execute${resume?' --resume':''}${comarcaId?` --comarca-id=${comarcaId}`:''} --database-name=${current} --expect-businesses=${groups.total} --expect-comarca=${comarca.id} --expect-deleted=${formatCounts(deleted)} --expect-carried=${formatCounts(carried)}`;
  if(!execute)log('Para ejecutar: '+command);
  return {exitCode:0,report,command};
 }catch(e){
  error(e instanceof ResetAbort?'ABORTADO: '+e.message:e);
  return {exitCode:1};
 }
}

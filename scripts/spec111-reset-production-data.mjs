// Spec 111 (Fase 7, T-701): production data step, run by the operator with the owner's written OK. Never by an agent.
// Runbook: docs/spec111-runbook-datos-produccion.md. Runs on the 066 schema, right before the deploy that applies migrations 067–074.
// No business is deleted; all activity is, except La Comarca's messages (carried over and restored by migration 074).
//
//   Dry run (default): node scripts/spec111-reset-production-data.mjs [--comarca-id=<id>] [--resume]
//     Executes every statement in one transaction and ROLLS BACK; prints businesses, La Comarca, the status mapping and the rows per table.
//   Execute:           node scripts/spec111-reset-production-data.mjs --execute --database-name=<db> --expect-businesses=<N>
//                        --expect-comarca=<id> --expect-deleted=<table:n,...> --expect-carried=<source:n,...>
//     <db> must equal current_database(); the rest is the «Para ejecutar» line of the dry run. One SERIALIZABLE transaction.
//   --comarca-id=<id>  picks La Comarca when the name matches several live businesses (it must be one of the matches).
//   --resume           only when spec111_carryover exists from an earlier committed run and 074 was not applied; it is validated first.
//
// The app must be stopped: the step takes exclusive locks while it disables user triggers (audit and projections) on the tables it writes.
import postgres from 'postgres';
import {runResetCli} from './lib/spec111ResetCli.mjs';

const url=process.env.DATABASE_URL;
if(!url)throw new Error('Falta DATABASE_URL (exportala en la sesión; el script no lee archivos .env).');
const sql=postgres(url,{max:1,prepare:false,onnotice:()=>{}});
try{
 const {exitCode}=await runResetCli({sql,args:process.argv.slice(2)});
 process.exitCode=exitCode;
}finally{
 await sql.end();
}

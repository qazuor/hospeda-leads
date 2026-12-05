import { serve } from "@hono/node-server";
import type {Server} from "node:http";
import {app} from "./app";
import {db} from "../helpers/db";
import {closeData} from "./mcp/data";
import {createShutdown} from "./shutdown";
import {scheduleSalesMaterialUploadSweep} from "../helpers/salesMaterialService";
import {refreshInstagramToken} from '../endpoints/inboundInstagram';
import {hospedaIntegrationEnabled} from '../helpers/hospedaConfig';
import {HOSPEDA_PULL_INTERVAL_MS,pullHospedaEvents} from '../helpers/hospedaPull';
import {kickHospedaProcessor,runDailyEarningsSweep} from '../helpers/hospedaProcessor';

const port=Number(process.env.PORT||3001);
const server=serve({fetch:app.fetch,port},(info)=>{
  console.log(`Hospeda Leads listening on http://localhost:${info.port}`);
}) as Server;
const instagramRefreshTimer=setInterval(()=>void refreshInstagramToken(),24*60*60*1000);
instagramRefreshTimer.unref();
void refreshInstagramToken();
// Spec 113: every 5 minutes, pull Hospeda's feed (when HOSPEDA_API_URL and HOSPEDA_INTEGRATION_KEY are set) and run the event processor
// (retries with backoff). Nothing runs while HOSPEDA_INTEGRATION_ENABLED is off.
// Once per Argentina day the same tick also runs the reimputation grace sweep of real earnings.
const hospedaTick=async()=>{if(!hospedaIntegrationEnabled())return;await pullHospedaEvents();await kickHospedaProcessor();await runDailyEarningsSweep();};
const hospedaTimer=setInterval(()=>void hospedaTick(),HOSPEDA_PULL_INTERVAL_MS);
hospedaTimer.unref();
void hospedaTick();
// Abandoned sales material uploads (spec 89 §6.4): every 6 hours, a no-op without R2 configuration.
const stopUploadSweep=scheduleSalesMaterialUploadSweep({db});
const shutdown=createShutdown({server,closeResources:async()=>{stopUploadSweep();clearInterval(hospedaTimer);await db.destroy();await closeData();},exit:(code)=>process.exit(code),log:(message)=>console.log(message)});
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>void shutdown(signal));

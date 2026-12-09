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
import {HOSPEDA_CATALOG_INTERVAL_MS,refreshHospedaCatalog} from '../helpers/hospedaCatalog';
import {scheduleNoticePushSweep} from '../helpers/noticePush';
import {scheduleNoticeEmailSweep} from '../helpers/noticeDigest';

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
// Spec 113 P7: Hospeda's plans and prices on start and every 6 hours (also after a live catalog.changed, from the processor).
const catalogTick=()=>{if(hospedaIntegrationEnabled())void refreshHospedaCatalog();};
const catalogTimer=setInterval(catalogTick,HOSPEDA_CATALOG_INTERVAL_MS);
catalogTimer.unref();
catalogTick();
// Abandoned sales material uploads (spec 89 §6.4): every 6 hours, a no-op without R2 configuration.
const stopUploadSweep=scheduleSalesMaterialUploadSweep({db});
// Spec 115: notices as push notifications every 30 s, only with NOTICE_DELIVERY_ENABLED=1, an allowed host and VAPID keys.
const stopNoticePushSweep=scheduleNoticePushSweep({db});
// Spec 115: fallback emails and the 08:00 summary every 5 minutes (same gate plus BREVO_API_KEY); housekeeping runs regardless.
const stopNoticeEmailSweep=scheduleNoticeEmailSweep({db});
const shutdown=createShutdown({server,closeResources:async()=>{stopUploadSweep();await stopNoticePushSweep();await stopNoticeEmailSweep();clearInterval(hospedaTimer);clearInterval(catalogTimer);await db.destroy();await closeData();},exit:(code)=>process.exit(code),log:(message)=>console.log(message)});
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>void shutdown(signal));

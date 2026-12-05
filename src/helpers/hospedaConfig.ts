import {argentinaInstant,localDay} from './workDates';

/**
 * Spec 113 §Configuración: the Hospeda integration reads `process.env` only. Off by default: without `HOSPEDA_INTEGRATION_ENABLED=1`
 * the webhook answers 503 and neither the pull nor the processor timer runs. Values are never logged.
 */

/** True when the owner switched the integration on. */
export const hospedaIntegrationEnabled=(env:NodeJS.ProcessEnv=process.env):boolean=>env.HOSPEDA_INTEGRATION_ENABLED==='1';

/** Webhook signing secret, or null when the integration is off or the secret is missing (→ 503). */
export function hospedaWebhookSecret(env:NodeJS.ProcessEnv=process.env):string|null {
 const secret=env.HOSPEDA_WEBHOOK_SECRET?.trim();
 return hospedaIntegrationEnabled(env)&&secret?secret:null;
}

/** Pull feed settings, or null when the integration is off or `HOSPEDA_API_URL` / `HOSPEDA_INTEGRATION_KEY` are missing. */
export function hospedaPullConfig(env:NodeJS.ProcessEnv=process.env):{apiUrl:string;integrationKey:string}|null {
 const apiUrl=env.HOSPEDA_API_URL?.trim().replace(/\/+$/,''),integrationKey=env.HOSPEDA_INTEGRATION_KEY?.trim();
 if(!hospedaIntegrationEnabled(env)||!apiUrl||!integrationKey)return null;
 try{const url=new URL(apiUrl);if(url.protocol!=='https:'&&url.protocol!=='http:')return null;}catch{return null;}
 return {apiUrl,integrationKey};
}

/**
 * Spec 113 P2: first Argentina day whose credited payments generate earnings (`HOSPEDA_EARNINGS_START_DATE`, `YYYY-MM-DD`, the day of the
 * deploy that switches the integration on). Returns the instant that day starts in Argentina, or null when it is unset or invalid: then
 * no earnings are generated or corrected at all (the ledger is left as it is). Independent of `HOSPEDA_INTEGRATION_ENABLED`.
 */
export function hospedaEarningsStartDate(env:NodeJS.ProcessEnv=process.env):Date|null {
 const value=env.HOSPEDA_EARNINGS_START_DATE?.trim();
 if(!value||!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value))return null;
 const start=argentinaInstant(`${value}T00:00`);
 return Number.isNaN(start.getTime())||localDay(start)!==value?null:start;
}

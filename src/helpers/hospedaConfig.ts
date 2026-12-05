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

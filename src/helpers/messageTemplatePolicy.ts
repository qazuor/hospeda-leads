import {plural} from '../content/vocabulary';
type TemplateScope = {channel:string;vertical?:string|null;verticals?:readonly string[];commercialProfile?:string|null;purpose?:string|null};

/** Segmentation is explicit: channel, purpose, vertical and profile. A value the business does not have never hides models. */
export function templateCompatibility(template:TemplateScope,context:TemplateScope):string|null {
  if(template.channel!==context.channel)return 'El modelo corresponde a otro canal.';
  if(template.purpose&&context.purpose&&template.purpose!==context.purpose)return 'El modelo corresponde a otro propósito.';
  const verticals=(context.verticals?.length?context.verticals:[context.vertical??'']).map(v=>v.trim()).filter(Boolean),profile=context.commercialProfile?.trim();
  if(verticals.length&&template.vertical?.trim()&&!verticals.some(v=>canonicalVertical(template.vertical!.trim())===canonicalVertical(v)))
    return `El modelo corresponde a la vertical ${template.vertical.trim()}.`;
  if(profile&&template.commercialProfile?.trim()&&template.commercialProfile.trim()!==profile)
    return `El modelo corresponde al perfil ${template.commercialProfile.trim()}.`;
  return null;
}

/** Most specific first (vertical, profile, purpose); stable for ties. */
export function orderTemplatesBySpecificity<T extends {vertical?:string|null;commercialProfile?:string|null;purpose?:string|null}>(templates:T[]){
 const score=(t:T)=>Number(!!t.vertical)+Number(!!t.commercialProfile)+Number(!!t.purpose);
 return [...templates].sort((a,b)=>score(b)-score(a));
}

/**
 * Templates offered by the business composer (spec 111 smoke M5): same channel, active, generic or of one of the business's verticals
 * (singular/plural spellings match), and with a purpose the business status allows (`allowedPurposes`, the server's purpose rule; a
 * template without purpose always fits). The purpose that fits the status only orders the list (those first, then the most specific):
 * it no longer hides the other allowed generic templates. The draft then takes the template's purpose ({@link composerDraftPurpose}).
 */
export function businessComposerTemplates<T extends {channel:string;vertical?:string|null;commercialProfile?:string|null;purpose?:string|null;active?:boolean}>({templates,channel,verticals,purpose,allowedPurposes}:{templates:readonly T[];channel:string;verticals:readonly (string|null|undefined)[];purpose:string|null;allowedPurposes:readonly string[]}):T[]{
 const scope={channel,verticals:verticals.filter((v):v is string=>!!v?.trim()),commercialProfile:null};
 const usable=templates.filter(t=>t.active!==false&&(!t.purpose||allowedPurposes.includes(t.purpose))&&templateCompatibility(t,scope)===null);
 const fits=(t:T)=>!!purpose&&t.purpose===purpose;
 return [...orderTemplatesBySpecificity(usable.filter(fits)),...orderTemplatesBySpecificity(usable.filter(t=>!fits(t)))];
}

/**
 * The template to highlight as «Sugerido»: the first of an already ordered list ({@link businessComposerTemplates}), unless it was written
 * for a purpose other than the one the business status asks for. Null means no highlight.
 */
export function suggestedTemplateId({templates,purpose}:{templates:readonly {id:string;purpose?:string|null}[];purpose:string|null}):string|null{
 const first=templates[0];
 return first&&(!first.purpose||!purpose||first.purpose===purpose)?String(first.id):null;
}

/**
 * The scope line of the business composer (smoke 2): what the list is filtered by (the business's verticals and its status) and how many
 * templates of the channel are left out. The commercial profile does not filter it, so it is not mentioned.
 */
export function composerScopeLine({verticals,excluded}:{verticals:readonly (string|null|undefined)[];excluded:number}):string {
 const named=[...new Set(verticals.map(v=>v?.trim()).filter((v):v is string=>!!v))];
 const head=named.length?`Modelos generales y de ${named.join(' y ')} que corresponden al estado del negocio.`:'El negocio no tiene vertical: se muestran los modelos de todas las verticales que corresponden a su estado.';
 return excluded>0?`${head} ${plural(excluded,'modelo','modelos')} de este canal no ${excluded===1?'aparece':'aparecen'}: ${excluded===1?'es':'son'} de otra vertical o para otro estado.`:head;
}

/** Purpose of a draft prepared from the business composer: the chosen template's (when allowed), otherwise the status default. */
export function composerDraftPurpose<P extends string>({templatePurpose,fallback,allowedPurposes}:{templatePurpose:string|null|undefined;fallback:P;allowedPurposes:readonly P[]}):P{
 return templatePurpose&&(allowedPurposes as readonly string[]).includes(templatePurpose)?templatePurpose as P:fallback;
}

export const TEMPLATE_SCOPE_HELP='La vertical y el perfil limitan dónde aparece el modelo. “Todas las verticales” y “Todos los perfiles” lo hacen general. Si el negocio no tiene alguno de esos datos, se muestran todos los valores de ese dato para revisar antes de elegir.';
import {canonicalVertical} from './verticalColors';

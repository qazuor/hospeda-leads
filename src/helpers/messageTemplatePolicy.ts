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

export const TEMPLATE_SCOPE_HELP='La vertical y el perfil limitan dónde aparece el modelo. “Todas las verticales” y “Todos los perfiles” lo hacen general. Si el negocio no tiene alguno de esos datos, se muestran todos los valores de ese dato para revisar antes de elegir.';
import {canonicalVertical} from './verticalColors';

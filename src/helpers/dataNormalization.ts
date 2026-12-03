export type Validity='valid'|'invalid'|'ambiguous'|'missing'|'unverified';
export type Normalized={original:string|null; normalized:string|null; validity:Validity; observations:string};
export const legacyBusinessFields=['nombre','ciudad','telefono','email','sitioWeb','urlGmap','perfilInstagram','perfilFacebook','perfilAirbnb','perfilBooking','perfilTurismoEntreRios','perfilMercadoLibre'] as const;
export const accountExtraFields=['tipo','subtipo','provincia','direccion','whatsapp','businessNotes','discoverySource','verificationUrls','verifiedOn'] as const;
export const businessFields=[...legacyBusinessFields,...accountExtraFields] as const;
export const businessImportFields=[...businessFields,'verticales','asignadoA'] as const;
export const importFields=[...businessFields,'estado','suscripcion','origen','fuenteReferencia','prioridad','notas','archivoAdjunto','fechaCreacion','fechaUltimoContacto','fechaProximaAccion','medioContactoPreferido','resultadoUltimoContacto','clientePotencialRecurrente','quienCargo','creadoPor','asignadoA'] as const;
export const dataFieldLabels:Record<string,string>={
 provincia:'Provincia',direccion:'Dirección',whatsapp:'WhatsApp comercial',businessNotes:'Notas del negocio',discoverySource:'Fuente de descubrimiento',verificationUrls:'Otros links',verifiedOn:'Fecha de verificación',
 nombre:'Nombre del negocio',ciudad:'Localidad',telefono:'Teléfono genérico',email:'Email',sitioWeb:'Sitio web',urlGmap:'Google Maps',
 perfilInstagram:'Instagram',perfilFacebook:'Facebook',perfilAirbnb:'Airbnb',perfilBooking:'Booking',perfilTurismoEntreRios:'Turismo Entre Ríos',perfilMercadoLibre:'Mercado Libre',
 tipo:'Vertical',subtipo:'Subtipo',verticales:'Verticales',estado:'Estado histórico',suscripcion:'Suscripción',origen:'Origen histórico',fuenteReferencia:'Fuente de referencia histórica',
 prioridad:'Prioridad',notas:'Notas históricas',archivoAdjunto:'Documento adjunto',fechaCreacion:'Fecha de creación',fechaUltimoContacto:'Último contacto',
 fechaProximaAccion:'Próxima acción',medioContactoPreferido:'Canal preferido',resultadoUltimoContacto:'Resultado del último contacto',
 clientePotencialRecurrente:'Potencial recurrente',quienCargo:'Quién cargó (histórico)',creadoPor:'Creado por (histórico)',asignadoA:'Responsable (nombre o email)',
 name:'Nombre de la persona',phone:'Teléfono',position:'Cargo',preferredChannel:'Canal preferido'
};
export const comparisonName=(s:string|null|undefined)=>(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es-AR').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
/**
 * First path segments Instagram uses for its own pages (posts, reels, stories, login, inbox, legal…), never a profile. `instagram.com/p/ABC`
 * or `instagram.com/accounts/login/?next=…` must not normalize to «p» or «accounts» (spec 98 review: they decide what is stored and what blocks).
 */
export const INSTAGRAM_RESERVED_SEGMENTS:ReadonlySet<string>=new Set(['p','reel','reels','tv','stories','explore','accounts','direct','about','legal','developer','developers','web','challenge','emails','oauth','api','graphql','privacy','terms','help','press','static','lite','download','session','nametag','directory','topics','locations','tags','ar','s','your_activity','settings','threads','create','invites','fragment','embed']);
export function normalizeInstagramProfile(value:string|null|undefined):string|null{if(!value)return null;let v=value.trim();try{if(/^https?:\/\//i.test(v)){const u=new URL(v);if(!/(^|\.)instagram\.com$/i.test(u.hostname))return null;v=u.pathname.split('/').filter(Boolean)[0]??'';}}catch{return null;}v=v.replace(/^@/,'').replace(/\/$/,'').toLowerCase();return /^[a-z0-9._]{1,30}$/.test(v)&&!INSTAGRAM_RESERVED_SEGMENTS.has(v)?v:null;}
export function normalizeField(field:string,value:string|null|undefined):Normalized{
 const original=value??null,s=value?.trim()??'';
 const result=(normalized:string|null,validity:Validity,observations=''):Normalized=>({original,normalized,validity,observations});
 if(!s)return result(null,'missing','Sin dato');
 if(field==='telefono'||field==='phone'||field==='whatsapp'){
  if(!/^\+?[\d\s().-]+$/.test(s))return result(null,'ambiguous','Varios números, internos o texto: revisar sin modificar.');
  const digits=s.replace(/\D/g,'');
  if(s.startsWith('+')||s.startsWith('00')){
   const d=s.startsWith('00')?digits.slice(2):digits;
   if(d.startsWith('54')&&!/^54(?:9\d{10}|\d{10})$/.test(d))return result(null,'ambiguous','Formato argentino internacional no inequívoco.');
   if(d.length<8||d.length>15)return result(null,'invalid','Longitud internacional inválida.');
   return result('+'+d,'valid');
  }
  if(/^549\d{10}$/.test(digits))return result('+'+digits,'valid');
  const national=digits.startsWith('0')?digits.slice(1):digits;
  if(/^\d{10}$/.test(national))return result('+54'+national,'valid','No se infiere si es móvil: no se agrega 9.');
  if(digits.length<6||digits.length>15)return result(null,'invalid','Longitud inválida.');
  return result(null,'ambiguous','Falta prefijo o contiene 15 local. No se infiere código de área ni móvil.');
 }
 if(field==='email'){
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))return result(null,'invalid','Email inválido o múltiples direcciones.');
  const at=s.lastIndexOf('@');return result(s.slice(0,at)+'@'+s.slice(at+1).toLowerCase(),'valid','Se conserva mayúscula/minúscula de la parte local.');
 }
 if(['sitioWeb','urlGmap','perfilInstagram','perfilFacebook','perfilAirbnb','perfilBooking','perfilTurismoEntreRios','perfilMercadoLibre','archivoAdjunto'].includes(field)){
  try{const explicit=/^https?:\/\//i.test(s);const u=new URL(explicit?s:'https://'+s);if(!u.hostname.includes('.')||u.username||u.password||!['http:','https:'].includes(u.protocol))throw new Error();return result(u.toString(),explicit?'valid':'ambiguous',explicit?'':'Protocolo ausente: sugerencia https, conservar original.');}catch{return result(null,'invalid','URL HTTP(S) inválida.');}
 }
 if(field==='nombre'||field==='ciudad'||field==='name')return result(comparisonName(s),'valid','Solo para comparar; no cambia el texto visible.');
 return result(s,'unverified');
}
// Candidate national-number digit strings for an Argentine phone: strips 00/54 country code, the mobile 9, the trunk 0 and the local "15" (before or after the area code). Empty for foreign numbers, service numbers (0800/0810...) and non-phone text.
function phoneForms(value:string|null|undefined):string[]{
 if(!value||!/^\+?[\d\s().-]+$/.test(value.trim()))return [];
 let d=value.replace(/\D/g,'');
 const international=value.trim().startsWith('+')||d.startsWith('00');
 if(d.startsWith('00'))d=d.slice(2);
 if(international&&!d.startsWith('54'))return [];
 if(d.startsWith('54')&&d.length>=12){d=d.slice(2);if(d.startsWith('9')&&d.length>10)d=d.slice(1);}
 if(d.startsWith('0')&&d.length>10)d=d.slice(1);
 if(/^(800|810|600|610)/.test(d))return [];
 const forms=new Set<string>();
 if(d.length===12){for(const i of [2,3,4])if(d.slice(i,i+2)==='15')forms.add(d.slice(0,i)+d.slice(i+2));}
 else if(d.length===10&&d.startsWith('15'))forms.add(d.slice(2));
 else forms.add(d);
 return [...forms];
}
/** Comparison keys (last 8 significant digits) for an Argentine phone. Empty for foreign or service numbers and anything under 8 digits. */
export function phoneSignificantKeys(value:string|null|undefined):string[]{
 return phoneForms(value).filter(f=>f.length>=8&&f.length<=10).map(f=>f.slice(-8));
}
/** Exact 10-digit national numbers (area code + number) an Argentine phone can stand for; one entry when unambiguous. */
export function phoneNationalKeys(value:string|null|undefined):string[]{
 return phoneForms(value).filter(f=>f.length===10);
}
/** Like comparisonName but keeps ñ (and ã, õ) distinct from n, consistent with normalizeSearchSql. */
export const strictComparisonName=(s:string|null|undefined)=>(s??'').normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g,'').normalize('NFC').toLocaleLowerCase('es-AR').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
export type Match={id:string; nombre:string; ciudad:string|null; reasons:string[]; kind:'duplicate_candidate'|'shared_person_or_related'; revision:string;current:Record<string,string|null>};
export function matchAccounts(input:Record<string,string|null|undefined>,rows:Array<{id:string;nombre:string;ciudad:string|null;telefono:string|null;email:string|null;sitioWeb:string|null;updatedAt:Date;direccion?:string|null;whatsapp?:string|null;perfilInstagram?:string|null;perfilFacebook?:string|null}>,options:{similarPhone?:boolean}={}):Match[]{
 return rows.flatMap(a=>{
  const reasons:string[]=[];
  const name=!!comparisonName(input.nombre)&&comparisonName(a.nombre)===comparisonName(input.nombre);
  const city=!!comparisonName(input.ciudad)&&comparisonName(a.ciudad)===comparisonName(input.ciudad);
  if(name&&city)reasons.push('Nombre y localidad normalizados coinciden');
  for(const [field,label] of [['telefono','Teléfono'],['email','Email'],['sitioWeb','Sitio web']] as const){
   const n=normalizeField(field,input[field]),v=normalizeField(field,a[field]);
   if(n.validity==='valid'&&v.validity==='valid'&&n.normalized&&n.normalized===v.normalized)reasons.push(label+' compartido');
  }
  if(options.similarPhone){
   // Per value: only phones that individually stand for exactly one national number can establish a shared phone; ambiguous ones just count as similar.
   const national=(...v:Array<string|null|undefined>)=>new Set(v.flatMap(x=>{const k=phoneNationalKeys(x);return k.length===1?k:[];}));
   const mine=national(input.telefono,input.whatsapp),theirs=national(a.telefono,a.whatsapp);
   if([...mine].some(k=>theirs.has(k))){if(!reasons.includes('Teléfono compartido'))reasons.push('Teléfono compartido');}
   else if(!reasons.includes('Teléfono compartido')){
    const similar=new Set([a.telefono,a.whatsapp].flatMap(v=>phoneSignificantKeys(v)));
    if(['telefono','whatsapp'].flatMap(f=>phoneSignificantKeys(input[f])).some(k=>similar.has(k)))reasons.push('Teléfono parecido');
   }
  }
  if(city&&comparisonName(input.direccion)&&comparisonName(input.direccion)===comparisonName(a.direccion))reasons.push('Dirección y localidad coinciden');
  for(const f of ['perfilInstagram','perfilFacebook'] as const){
   const clean=(v:string|null|undefined)=>{try{const u=new URL(v||'');if(!/^https?:$/.test(u.protocol))return null;return u.hostname.toLowerCase().replace(/^www\./,'')+u.pathname.replace(/\/$/,'').toLowerCase();}catch{return null;}};
   const value=clean(input[f]);if(value&&value===clean(a[f]))reasons.push(dataFieldLabels[f]+' compartido');
  }
  const wa=normalizeField('whatsapp',input.whatsapp),oldWa=normalizeField('whatsapp',a.whatsapp);
  if(wa.validity==='valid'&&oldWa.validity==='valid'&&wa.normalized===oldWa.normalized)reasons.push('WhatsApp compartido');
  return reasons.length?[{id:String(a.id),nombre:a.nombre,ciudad:a.ciudad,reasons,kind:name&&city?'duplicate_candidate' as const:'shared_person_or_related' as const,revision:a.updatedAt.toISOString(),current:Object.fromEntries(businessFields.map(f=>[f,String(a[f as keyof typeof a]??'')||null]))}]:[];
 });
}

/** Comparison keys of a business phone (generic phone or WhatsApp, smoke 3 M2): the one national number it stands for, else its valid international form. */
function phoneSignatures(value:string|null|undefined):string[]{
 const national=phoneNationalKeys(value);if(national.length===1)return ['phone:'+national[0]];
 const n=normalizeField('telefono',value);return n.validity==='valid'&&n.normalized?['phone:'+n.normalized]:[];
}
// Index comparison keys once; avoid quadratic normalization scans on the full CRM.
/**
 * Candidate duplicate pairs of the admin «Duplicados» page. Signatures: name+city, email, website, phone (generic phone and WhatsApp
 * cross-matched, smoke 3 M2) and Instagram username. Each pair carries the `matchAccounts` reasons plus a shared-phone or shared-Instagram
 * reason when only the cross-field signature found it.
 */
export function duplicateAccountPairs(rows:Parameters<typeof matchAccounts>[1]){
 const keys=new Map<string,number[]>();
 const signaturesOf=(a:Parameters<typeof matchAccounts>[1][number])=>{
  const name=comparisonName(a.nombre),city=comparisonName(a.ciudad);
  const signatures:string[]=name&&city?['name:'+JSON.stringify([name,city])]:[];
  for(const f of ['email','sitioWeb'] as const){const n=normalizeField(f,a[f]);if(n.validity==='valid'&&n.normalized)signatures.push(f+':'+n.normalized);}
  signatures.push(...phoneSignatures(a.telefono),...phoneSignatures(a.whatsapp));
  const instagram=normalizeInstagramProfile(a.perfilInstagram);if(instagram)signatures.push('instagram:'+instagram);
  return [...new Set(signatures)];
 };
 const all=rows.map(signaturesOf);
 all.forEach((signatures,i)=>{for(const key of signatures){const bucket=keys.get(key)??[];bucket.push(i);keys.set(key,bucket);}});
 const pairs=new Set<string>();
 for(const bucket of keys.values())for(let i=0;i<bucket.length;i++)for(let j=i+1;j<bucket.length;j++)pairs.add(bucket[i]+':'+bucket[j]);
 return [...pairs].map(pair=>{
  const [i,j]=pair.split(':').map(Number),a=rows[i],b=rows[j];
  const found=matchAccounts({nombre:a.nombre,ciudad:a.ciudad,telefono:a.telefono,email:a.email,sitioWeb:a.sitioWeb,whatsapp:a.whatsapp,direccion:a.direccion},[b],{similarPhone:true})[0];
  const shared=new Set(all[i].filter(k=>all[j].includes(k)));
  const reasons=(found?.reasons??[]).filter(r=>r!=='Teléfono parecido');
  if([...shared].some(k=>k.startsWith('phone:'))&&!reasons.includes('Teléfono compartido')&&!reasons.includes('WhatsApp compartido'))reasons.push('Teléfono compartido');
  if([...shared].some(k=>k.startsWith('instagram:'))&&!reasons.includes('Instagram compartido'))reasons.push('Instagram compartido');
  const kind=found?.kind??'shared_person_or_related' as const;
  const match:Match=found?{...found,reasons}:{id:String(b.id),nombre:b.nombre,ciudad:b.ciudad,reasons,kind,revision:b.updatedAt.toISOString(),current:Object.fromEntries(businessFields.map(f=>[f,String(b[f as keyof typeof b]??'')||null]))};
  return {a,b,match};
 });
}

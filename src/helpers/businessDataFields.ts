/**
 * Business data fields the «Editar» dialog changes, with the label Historia shows («Datos actualizados: Teléfono, Instagram», smoke 2).
 * Keys are the camelCase columns of `crm_accounts` as `account_updated` journals them; other columns (dates, flags, responsible) are not
 * data edits and are left out.
 */
export const BUSINESS_DATA_FIELD_LABELS:Readonly<Record<string,string>>={
 nombre:'Nombre',ciudad:'Ciudad',provincia:'Provincia',direccion:'Dirección',tipo:'Rubro',subtipo:'Subtipo',
 whatsapp:'WhatsApp',telefono:'Teléfono',email:'Email',sitioWeb:'Sitio web',urlGmap:'Google Maps',
 perfilInstagram:'Instagram',perfilFacebook:'Facebook',perfilAirbnb:'Airbnb',perfilBooking:'Booking',perfilTurismoEntreRios:'Turismo Entre Ríos',perfilMercadoLibre:'Mercado Libre',
 businessNotes:'Notas del negocio',discoverySource:'Cómo lo conociste',
};

const camel=(key:string)=>key.replace(/_([a-z])/g,(_,letter:string)=>letter.toUpperCase());
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const same=(a:unknown,b:unknown)=>(a==null||a==='')&&(b==null||b==='')||JSON.stringify(a)===JSON.stringify(b);

/** The labelled data fields that differ between the `before` and `after` of an `account_updated` journal entry, in label order. */
export function changedBusinessDataFields({before,after}:{before:unknown;after:unknown}):string[] {
 const b=record(before),a=record(after),changed=new Set<string>();
 for(const key of new Set([...Object.keys(b),...Object.keys(a)])){const name=camel(key);if(BUSINESS_DATA_FIELD_LABELS[name]&&!same(b[key],a[key]))changed.add(name);}
 return Object.keys(BUSINESS_DATA_FIELD_LABELS).filter(key=>changed.has(key));
}

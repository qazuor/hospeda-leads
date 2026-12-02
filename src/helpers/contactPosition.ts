/** Legacy free-text roles that mean a catalog role with another word. */
const SYNONYMS:Readonly<Record<string,string>>={duen:'propietari',recepcionista:'recepcion',vendedor:'ventas / comercial',vendedora:'ventas / comercial'};
const stem=(text:string):string=>{
 const plain=text.normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase().replace(/\/(a|o|as|os)$/,'');
 const base=SYNONYMS[plain]??plain;const cut=base.replace(/(as|os|a|o)$/,'');return SYNONYMS[cut]??cut;
};

/**
 * Smoke N3: the catalog role a legacy free-text role stands for («Dueña» → «Propietario/a», «encargada» → «Encargado/a»), ignoring case,
 * accents and gender endings. `null` when the value is empty, already in the catalog or has no clear match (the editor keeps showing it as
 * «no está en la lista»).
 */
export function matchContactPosition({value,positions}:{value:string|null|undefined;positions:readonly string[]}):string|null {
 const text=(value??'').trim();
 if(!text||positions.includes(text))return null;
 const key=stem(text);
 return positions.find(position=>stem(position)===key)??null;
}

import {UnstyledButton} from '@mantine/core';
import {ArrowRight,Search,Sparkles} from 'lucide-react';
import {Input} from './Input';
import {DisabledTooltip} from './Tooltip';
import {plural} from '../content/vocabulary';
import {normalizeSearchText} from '../helpers/searchText';
import styles from './ContactTemplateDialog.module.css';

/** Below this many templates the list is short enough to read, so the search stays out of the way. */
export const TEMPLATE_SEARCH_MIN=7;
export type ContactTemplateOption={id:string;name:string;vertical:string|null;commercialProfile:string|null;/** Rendered subject (email only). */subject:string|null;/** Rendered plain-text body. */text:string;/** Raw name, subject, scope and body for the search. */searchText:string};

/**
 * The template step of the contact dialog: the suggested template first with a readable preview, then the others as compact rows. Each
 * item is one button that prepares the draft. The free message is not here: it lives in the dialog footer, as the secondary way in.
 */
export function ContactTemplateList({options,search,onSearch,suggestedId,scopeLine,disabledReason,busy,onPick}:{options:readonly ContactTemplateOption[];/** Kept by the dialog, so it survives going back from a draft. */search:string;onSearch:(value:string)=>void;/** Null shows a plain list (nothing fits the business status). */suggestedId:string|null;scopeLine:string;/** Empty = the templates can be used. */disabledReason:string;busy:boolean;onPick:(id:string)=>void}){
 const searchable=options.length>=TEMPLATE_SEARCH_MIN,query=searchable?normalizeSearchText(search):'';
 const visible=options.filter(o=>normalizeSearchText(o.searchText).includes(query));
 const suggested=query?undefined:visible.find(o=>o.id===suggestedId),others=visible.filter(o=>o!==suggested);
 const disabled=!!disabledReason;
 const tags=(o:ContactTemplateOption)=>(o.vertical||o.commercialProfile)&&<span className={styles.tags}>{o.vertical&&<span>{o.vertical}</span>}{o.commercialProfile&&<span>{o.commercialProfile}</span>}</span>;
 const card=(o:ContactTemplateOption,highlighted:boolean)=><DisabledTooltip key={o.id} disabled={disabled} reason={disabledReason} style={{width:'100%'}}>
  <UnstyledButton type="button" className={styles.templateCard+(highlighted?' '+styles.suggested:'')} disabled={disabled} onClick={()=>onPick(o.id)}>
   {highlighted&&<span className={styles.suggestedLabel}><Sparkles size={14} aria-hidden="true"/>Sugerido para este negocio</span>}
   <span className={styles.templateTitle}><strong>{o.name}</strong>{tags(o)}{!highlighted&&<ArrowRight size={16} aria-hidden="true"/>}</span>
   {o.subject&&<span className={styles.subject}>Asunto: {o.subject}</span>}
   <span className={highlighted?styles.preview:styles.excerpt}>{o.text}</span>
   {highlighted&&<span className={styles.useTemplate}>Usar este mensaje<ArrowRight size={16} aria-hidden="true"/></span>}
  </UnstyledButton></DisabledTooltip>;
 return <section className={styles.templates}>
  <div className={styles.sectionHeading}><h3>Elegí un mensaje modelo</h3>{options.length>0&&<span className={styles.count}>{plural(options.length,'modelo','modelos')}</span>}</div>
  {options.length>0&&<p className={styles.recipientHelp}>Tocá uno para revisarlo y editarlo. No se manda nada todavía.</p>}
  <div className={styles.list} aria-busy={busy}>
   {suggested&&card(suggested,true)}
   {searchable&&<label className={styles.search}><Search size={16} aria-hidden="true"/><Input aria-label="Buscar mensaje modelo" placeholder="Buscar por nombre, perfil o contenido…" value={search} onChange={e=>onSearch(e.target.value)}/></label>}
   {suggested&&others.length>0&&<h4 className={styles.othersHeading}>Otros mensajes ({others.length})</h4>}
   {others.map(o=>card(o,false))}
  </div>
  {!visible.length&&<p className={styles.empty}>{options.length?'No hay mensajes modelo que coincidan con la búsqueda.':'No hay mensajes modelo disponibles para este canal y negocio. Podés escribir uno desde cero.'}</p>}
  <p className={styles.recipientHelp}>{scopeLine}</p>
 </section>;
}

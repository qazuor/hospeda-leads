import React,{useState} from 'react';
import {Card,UnstyledButton} from '@mantine/core';
import {Link} from 'react-router-dom';
import {ArrowRight,AtSign,CalendarDays,Globe,MapPin,Phone,Tag,UserRound} from 'lucide-react';
import {Button} from './Button';
import {Checkbox} from './Checkbox';
import {Skeleton} from './Skeleton';
import {Tooltip,TooltipContent,TooltipTrigger} from './Tooltip';
import {BUSINESS_COLUMNS} from '../helpers/businessListPreferences';
import type {OutputType} from '../endpoints/leads_GET.schema';
import type {BusinessColumnGroup} from '../helpers/businessColumnGroups';
import styles from './BusinessCard.module.css';

type Business=OutputType['rows'][number];
const metadata=new Set(['businessStatus','assignedUserEmail','ciudad','tipo','subtipo','commercialProfile','medioContactoPreferido']);
const contactFields=new Set(['telefono','email','contactPhone','contactEmail','whatsapp','sitioWeb','urlGmap','perfilInstagram','perfilFacebook','perfilAirbnb','perfilBooking','perfilTurismoEntreRios']);
const icons:Record<string,typeof Tag>={assignedUserEmail:UserRound,ciudad:MapPin,tipo:Tag,subtipo:Tag,commercialProfile:Tag,medioContactoPreferido:Phone,telefono:Phone,contactPhone:Phone,email:AtSign,contactEmail:AtSign,whatsapp:Phone,urlGmap:MapPin,fechaProximaAccion:ArrowRight,fechaCreacion:CalendarDays,fechaUltimoContacto:CalendarDays,createdAt:CalendarDays,updatedAt:CalendarDays};
/** Fields a seller needs at a glance on a phone; the rest sit behind "Ver más datos". */
const primary=new Set(['ciudad','businessStatus','fechaProximaAccion','telefono','whatsapp']);
/**
 * Card summary under the name: business code (H{id}) and city (spec 111: the code identifies the business everywhere).
 * Smoke 2: when the «Ciudad» column already shows as a card field, the summary keeps only the code so the city is not repeated.
 */
export function businessCardSummary(row:{code?:string|null;ciudad?:string|null},{cityField=false}:{cityField?:boolean}={}):string{
 return [row.code,cityField?null:row.ciudad].filter(Boolean).join(' · ');
}
const labels=new Map(BUSINESS_COLUMNS.map(column=>[column.key,column.label]));

function hasCardValue(row:Business,key:string,groups:BusinessColumnGroup[]=[]):boolean{
 const group=groups.find(item=>'group:'+item.id===key);if(group)return true;
 // Smoke 3 m12: «Teléfono» falls back to the WhatsApp number (new businesses store their phone there).
 if(key==='telefono')return !!(row.telefono?.trim()||row.whatsapp?.trim());
 const value=row[key as keyof Business];
 // False and zero are meaningful values; only absent data is omitted.
 return value!==null&&value!==undefined&&(typeof value!=='string'||value.trim()!=='')&&(!Array.isArray(value)||value.some(item=>item!==null&&item!==undefined&&String(item).trim()!==''));
}

export function BusinessCard({row,columns,groups=[],selected,onSelect,onOpen,onOpenRecord,renderValue,describeValue,isEditable}:{
 row:Business;columns:string[];selected:boolean;onSelect:()=>void;onOpen:()=>void;/** Called before the name link navigates to the record. */onOpenRecord?:()=>void;
 groups?:BusinessColumnGroup[];
 renderValue:(key:string)=>React.ReactNode;describeValue:(key:string)=>string;isEditable:(key:string)=>boolean;
}){
 const [expanded,setExpanded]=useState(false);const visible=columns.filter(key=>key!=='nombre'&&key!=='actions'&&hasCardValue(row,key,groups)),hasSecondary=visible.some(key=>!primary.has(key));
 return <Card component="article" id={'business-'+row.accountId} data-expanded={expanded} data-business-id={row.accountId} className={styles.card} padding={14} radius="md" withBorder onClick={event=>{if(!event.currentTarget.contains(event.target as Node))return;if(event.target instanceof Element&&event.target.closest('a[data-business-open]')){onOpenRecord?.();return;}if(window.getSelection()?.toString()||event.target instanceof Element&&event.target.closest('label'))return;if(!(event.target as Element).closest('a,button,input,label,select,textarea'))onOpen();}}>
  {/* Smoke 2: the name owns the header width; contact and note icons live in their own footer row and never squeeze it. */}
  <div className={styles.header}>
   <label className={styles.select}><Checkbox aria-label={'Seleccionar '+row.nombre} disabled={row.canModify===false} disabledReason="Solo la persona responsable del negocio o un administrador puede modificarlo." checked={selected} onChange={onSelect}/></label>
   <div className={styles.titleBlock}>
    <h2 className={styles.heading}><Link to={'/accounts/'+row.accountId} data-business-open className={styles.name} title={row.nombre}>{row.nombre}</Link></h2>
    <p className={styles.summary}>{businessCardSummary(row,{cityField:visible.includes('ciudad')})}</p>
   </div>
  </div>
  <dl className={styles.fields}>
   {visible.map(key=>{
    const label=groups.find(group=>'group:'+group.id===key)?.name??labels.get(key)??key,compact=metadata.has(key),contact=contactFields.has(key),next=key==='fechaProximaAccion';
    const Icon=icons[key]??(contact?Globe:Tag),description=describeValue(key);
    return <div key={key} data-card-field={key} className={[styles.field,compact?styles.metadata:'',contact?styles.contact:'',next?styles.next:'',primary.has(key)?'':styles.secondary,!compact?styles.wide:''].filter(Boolean).join(' ')}>
     <dt title={label} className={contact?styles.srOnly:undefined}>{!contact&&<Icon size={14} aria-hidden="true"/>}<span className={compact?styles.srOnly:undefined}>{label}</span></dt>
     <dd>{isEditable(key)?renderValue(key):<Tooltip><TooltipTrigger asChild><div className={contact?styles.truncated:styles.readValue} tabIndex={0} aria-label={label+': '+description}>{renderValue(key)}</div></TooltipTrigger><TooltipContent className={styles.tooltip}>{label}: {description}</TooltipContent></Tooltip>}</dd>
    </div>;
   })}
  </dl>
  {hasSecondary&&<Button size="sm" variant="ghost" className={styles.toggle} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Ver menos datos':'Ver más datos'}</Button>}
  {columns.includes('actions')&&<div className={styles.actions}>{renderValue('actions')}</div>}
 </Card>;
}

export function BusinessCardSkeleton({columns}:{columns:string[]}){
 return <Card component="article" className={styles.card} padding={14} radius="md" withBorder aria-hidden="true">
  <Skeleton className={styles.nameSkeleton}/><Skeleton className={styles.summarySkeleton}/>
  <div className={styles.fields}>{columns.filter(key=>key!=='nombre'&&key!=='actions').map(key=><Skeleton key={key} className={metadata.has(key)?styles.fieldSkeleton:styles.wideSkeleton}/>)}</div>
 </Card>;
}

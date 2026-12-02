import {AtSign,ChevronDown,Download,EyeOff,Eye,FileText,Image,ImagePlus,Instagram,Link2,MessageCircle,MoreHorizontal,Music,Pencil,Presentation,Trash2,Upload,Video} from 'lucide-react';
import {salesMaterialCoverUrl,salesMaterialFileUrl,type SalesMaterial} from '../endpoints/salesMaterials.schema';
import {SALES_MATERIAL_FORMAT_LABELS,formatBytes,salesMaterialFormat,type SalesMaterialFormat} from '../helpers/salesMaterialTypes';
import {formatDateTime} from '../helpers/crmDates';
import {Badge} from './Badge';
import {Button} from './Button';
import {Disclosure,DisclosureSummary} from './Disclosure';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuTrigger} from './DropdownMenu';
import type {SalesMaterialFormMode} from './SalesMaterialForm';
import {canPreviewSalesMaterial} from './SalesMaterialPreview';
import styles from './SalesMaterial.module.css';

export const SALES_MATERIAL_BUSY='La operación está en curso. Esperá a que termine para continuar.';
export const STORAGE_REASON='Almacenamiento no configurado: el archivo no se puede abrir por ahora.';
const formatIcons:Record<SalesMaterialFormat,typeof FileText>={image:Image,pdf:FileText,video:Video,audio:Music,office:Presentation,link:Link2};
/** Stable hue (0-359) of a category, so its placeholder keeps the same color everywhere. */
export const categoryHue=(id:string):number=>{let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))%360;return h;};
/**
 * Cover of a card: the stored cover (manual or automatic, or a small image itself) or, when there is none or storage is off,
 * a drawn placeholder with the format icon on the color of the first category (spec 95).
 */
export function SalesMaterialCover({material,storageConfigured}:{material:SalesMaterial;storageConfigured:boolean}){
 const format=salesMaterialFormat({mimeType:material.currentVersion?.mimeType??null});const Icon=formatIcons[format];const category=material.categories[0];
 if(material.hasCover&&storageConfigured)return <img src={salesMaterialCoverUrl({materialId:material.id,revision:material.revision})} alt="" loading="lazy"/>;
 return <span className={styles.placeholder} data-testid="cover-placeholder" style={category?{['--cover-hue' as string]:categoryHue(category.id)}:undefined} data-category={category?'true':undefined}>
  <Icon size={32} aria-hidden="true"/><span>{SALES_MATERIAL_FORMAT_LABELS[format]}</span>
 </span>;
}
/** Channel of «Mandar ▾». */
export type MaterialSendChannel='whatsapp'|'email'|'instagram';
/** Badge text of each kind. */
export const MATERIAL_KIND_LABELS={deliverable:'Entregable',internal:'Uso interno',social:'Para tus redes'} as const;
type CardProps={material:SalesMaterial;admin:boolean;selected:boolean;anchor:boolean;busy:boolean;storageConfigured:boolean;view?:'grid'|'list';onEdit:(mode:SalesMaterialFormMode)=>void;onArchive:(material:SalesMaterial)=>void;onPreview:(material:SalesMaterial)=>void;/** «Mandar ▾» (deliverable material only): pick a business, then the composer of that channel. */onSend?:(material:SalesMaterial,channel:MaterialSendChannel)=>void;/** Admin «Eliminar» (soft delete, the host confirms). */onDelete?:(material:SalesMaterial)=>void};
/**
 * Card of one material (spec 95, spec 111 D18): the cover and the title open the preview; «Ver» and, for deliverable material, «Mandar ▾»
 * (WhatsApp, Email, Instagram) are visible; «Para tus redes» shows «Ver» and «Descargar» and is never sent; internal material says it is
 * not sent. «⋯» holds Descargar and, for admins, Editar, Reemplazar archivo, Portada and (apart) Ocultar/Mostrar a vendedores and Eliminar.
 * `anchor` puts the `material-<id>` id on this card (a material listed under several categories is anchored once).
 */
export function SalesMaterialCard({material,admin,selected,anchor,busy,storageConfigured,view='grid',onEdit,onArchive,onPreview,onSend,onDelete}:CardProps){
 const current=material.currentVersion;const format=salesMaterialFormat({mimeType:current?.mimeType??null});
 const archived=material.status==='archived';const previewable=storageConfigured&&canPreviewSalesMaterial({material});
 const file=!!current&&!current.url;const busyProps={disabled:busy,title:busy?SALES_MATERIAL_BUSY:undefined};
 const showMenu=(file&&material.kind!=='social')||admin;
 return <article className={styles.card} data-view={view} data-kind={material.kind} data-selected={selected||undefined} data-archived={archived||undefined} id={anchor?'material-'+material.id:undefined} aria-label={material.title}>
  {previewable?<button type="button" className={styles.cover} data-format={format} tabIndex={-1} aria-hidden="true" onClick={()=>onPreview(material)}><SalesMaterialCover material={material} storageConfigured={storageConfigured}/></button>
   :<div className={styles.cover} data-format={format}><SalesMaterialCover material={material} storageConfigured={storageConfigured}/></div>}
  <div className={styles.body}>
   {/* `info` keeps the text apart from the actions: stacked on cards, side by side in list rows. */}
   <div className={styles.info}>
   <h3>{previewable?<button type="button" className={styles.titleButton} aria-label={'Vista previa de «'+material.title+'»'} onClick={()=>onPreview(material)}>{material.title}</button>:material.title}</h3>
   <div className={styles.badges}><Badge variant={material.kind==='deliverable'?'success':material.kind==='social'?'secondary':'warning'}>{MATERIAL_KIND_LABELS[material.kind]}</Badge><Badge variant="secondary">{SALES_MATERIAL_FORMAT_LABELS[format]}</Badge>{archived&&<Badge variant="destructive">Oculto a vendedores</Badge>}{material.categories.map(c=><Badge key={c.id} variant="outline">{c.name}</Badge>)}{(material.verticals??[]).map(v=><Badge key={'v:'+v} variant="secondary" aria-label={'Vertical '+v}>{v}</Badge>)}</div>
   {material.description&&<p className={styles.description}>{material.description}</p>}
   {admin&&!!material.internalNote&&<p className={styles.internalNote}><strong>Nota interna</strong>{' · '}{material.internalNote}</p>}
   {current&&<p className={styles.meta}>{current.url?'Enlace externo':`${current.fileName??'Archivo'}${current.byteSize?' · '+formatBytes({bytes:current.byteSize}):''}`} · versión {current.version}</p>}
   {material.kind==='internal'&&<p className={styles.meta}>Uso interno, no se manda.</p>}{material.kind==='social'&&<p className={styles.meta}>Para tus redes: descargalo y publicalo; no se manda a los negocios.</p>}
   </div>
   <div className={styles.cardActions}>
    {current&&(current.url?<Button asChild size="sm" variant="outline"><a href={salesMaterialFileUrl({versionId:current.id})} target="_blank" rel="noopener noreferrer">Ver</a></Button>
     :storageConfigured?<Button asChild size="sm" variant="outline"><a href={salesMaterialFileUrl({versionId:current.id})} target="_blank" rel="noopener noreferrer">Ver</a></Button>:<Button size="sm" variant="outline" disabled disabledReason={STORAGE_REASON}>Ver</Button>)}
    {material.kind==='social'&&file&&(storageConfigured?<Button asChild size="sm"><a href={salesMaterialFileUrl({versionId:current.id,disposition:'attachment'})}><Download size={15} aria-hidden="true"/>Descargar</a></Button>:<Button size="sm" disabled disabledReason={STORAGE_REASON}><Download size={15} aria-hidden="true"/>Descargar</Button>)}
    {material.kind==='deliverable'&&!archived&&onSend&&<DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" aria-label={'Mandar «'+material.title+'»'}>Mandar<ChevronDown size={15} aria-hidden="true"/></Button></DropdownMenuTrigger>
     <DropdownMenuContent align="end">
      <DropdownMenuItem onClick={()=>onSend(material,'whatsapp')}><MessageCircle size={15} aria-hidden="true"/>WhatsApp</DropdownMenuItem>
      <DropdownMenuItem onClick={()=>onSend(material,'email')}><AtSign size={15} aria-hidden="true"/>Email</DropdownMenuItem>
      <DropdownMenuItem onClick={()=>onSend(material,'instagram')}><Instagram size={15} aria-hidden="true"/>Instagram</DropdownMenuItem>
     </DropdownMenuContent></DropdownMenu>}
    {showMenu&&<DropdownMenu><DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={'Más acciones de «'+material.title+'»'}><MoreHorizontal size={18} aria-hidden="true"/></Button></DropdownMenuTrigger>
     <DropdownMenuContent align="end">
      {/* Disabled reasons are shown in the menu itself (a title alone is invisible on touch and to most users). */}
      {admin&&busy&&<DropdownMenuLabel className={styles.menuReason} role="note">{SALES_MATERIAL_BUSY}</DropdownMenuLabel>}
      {file&&material.kind!=='social'&&(storageConfigured?<DropdownMenuItem asChild><a href={salesMaterialFileUrl({versionId:current.id,disposition:'attachment'})}><Download size={15} aria-hidden="true"/>Descargar</a></DropdownMenuItem>
       :<DropdownMenuItem disabled title={STORAGE_REASON}><Download size={15} aria-hidden="true"/><span className={styles.menuItemText}>Descargar<small>{STORAGE_REASON}</small></span></DropdownMenuItem>)}
      {admin&&<>
       <DropdownMenuItem {...busyProps} onClick={()=>onEdit({type:'edit',material})}><Pencil size={15} aria-hidden="true"/>Editar</DropdownMenuItem>
       {!archived&&<DropdownMenuItem {...busyProps} onClick={()=>onEdit({type:'version',material})}><Upload size={15} aria-hidden="true"/>Reemplazar archivo</DropdownMenuItem>}
       {/* Spec 102 block 2: external links take a manual cover too (the server always allowed it). */}
       {!archived&&<DropdownMenuItem {...busyProps} onClick={()=>onEdit({type:'cover',material})}><ImagePlus size={15} aria-hidden="true"/>Portada</DropdownMenuItem>}
       <DropdownMenuSeparator/>
       <DropdownMenuItem {...busyProps} onClick={()=>onArchive(material)}>{archived?<Eye size={15} aria-hidden="true"/>:<EyeOff size={15} aria-hidden="true"/>}{archived?'Mostrar a vendedores':'Ocultar a vendedores'}</DropdownMenuItem>
       {onDelete&&<DropdownMenuItem {...busyProps} color="red" onClick={()=>onDelete(material)}><Trash2 size={15} aria-hidden="true"/>Eliminar</DropdownMenuItem>}
      </>}
     </DropdownMenuContent></DropdownMenu>}
   </div>
   {admin&&(material.versions?.length??0)>1&&<Disclosure><DisclosureSummary>Versiones anteriores ({material.versions!.length-1})</DisclosureSummary><div className={styles.versions}>{material.versions!.slice(1).map(v=><p key={v.id}><a href={salesMaterialFileUrl({versionId:v.id,disposition:'attachment'})}>Versión {v.version}: {v.url?'enlace externo':v.fileName}</a> · {v.actorEmail} · {formatDateTime(v.createdAt)}</p>)}</div></Disclosure>}
  </div>
 </article>;
}

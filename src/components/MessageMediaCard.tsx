import {FileText} from 'lucide-react';
import type {MessageMediaView} from '../endpoints/messageMediaMaterial.schema';
import {salesMaterialFileUrl} from '../endpoints/salesMaterials.schema';
import styles from './MessageMediaCard.module.css';

/** What a card says about how the material got there. Never claims anything about the file's delivery. */
const SOURCE_LABELS:Readonly<Record<NonNullable<MessageMediaView['matchSource']>,string>>={share:'Enviado desde el CRM',file_name:'Por el nombre del archivo',dhash:'Por la imagen',manual:'Elegido a mano'};
/** True when this viewer can open the material file: sellers only reach the current version of an active material. */
export const canOpenMaterial=({media,admin}:{media:MessageMediaView;admin:boolean}):boolean=>!!media.material?.versionId&&(admin||!media.material.archived);
/**
 * Spec 114 §7.6: under a WhatsApp message that carried a file. With a material: its title and «Abrir» (the existing material file route, opened in a new tab).
 * Without one nothing is added: the message keeps its placeholder text («[imagen]», «[documento: …]»). Audio never gets a card (its text is the transcript).
 */
export function MessageMediaCard({media,admin,children}:{media:MessageMediaView|null|undefined;admin:boolean;/** Actions added by the host (spec 114 T-009: «Cambiar material» / «Elegir material»). */children?:React.ReactNode}){
 if(!media||media.kind==='audio')return null;
 const material=media.material;
 if(!material&&!children)return null;
 return <div className={styles.card} data-testid="message-media-card">
  {material?<>
   <span className={styles.title}><FileText size={17} aria-hidden="true"/><span><b>{material.title}</b>{media.matchSource&&<><br/><span className={styles.hint}>{SOURCE_LABELS[media.matchSource]}{material.archived?' · Material archivado':''}</span></>}</span></span>
   <span className={styles.actions}>{canOpenMaterial({media,admin})&&<a href={salesMaterialFileUrl({versionId:material.versionId!})} target="_blank" rel="noopener noreferrer">Abrir material</a>}{children}</span>
  </>:<>
   <span className={styles.title}><span className={styles.hint}>Sin material asociado</span></span>
   <span className={styles.actions}>{children}</span>
  </>}
 </div>;
}

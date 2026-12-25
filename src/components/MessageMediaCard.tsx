import {useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {FileText} from 'lucide-react';
import {toast} from 'sonner';
import {CrmApiError} from '../helpers/apiClient';
import {postMessageMediaMaterial,type MessageMediaView} from '../endpoints/messageMediaMaterial.schema';
import {messageMediaViewUrl} from '../endpoints/messageMediaView.schema';
import {salesMaterialFileUrl} from '../endpoints/salesMaterials.schema';
import {Button} from './Button';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from './Dialog';
import {SalesMaterialPicker,type PickedSalesMaterial} from './SalesMaterialPicker';
import styles from './MessageMediaCard.module.css';

/** What a card says about how the material got there. Never claims anything about the file's delivery. */
const SOURCE_LABELS:Readonly<Record<NonNullable<MessageMediaView['matchSource']>,string>>={share:'Enviado desde el CRM',file_name:'Por el nombre del archivo',dhash:'Por la imagen',manual:'Elegido a mano'};
const BUSY='Estamos guardando el material del mensaje.';
/** «🎤 Audio 0:12 · transcripto»: the label under a message whose text is the transcript of a voice note (spec 114 §5.2). */
export const audioTranscriptLabel=(seconds:number|null):string=>`🎤 Audio${seconds===null?'':` ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`} · transcripto`;
/** Under an untranscribed voice note («[audio 0:12]»): how it gets its text. */
export const AUDIO_UNTRANSCRIBED='🎤 Sin transcribir. El texto se completa al reproducir el audio en WhatsApp Web con el script.';
/** True when this viewer can open the material file: sellers only reach the current version of an active material. */
export const canOpenMaterial=({media,admin}:{media:MessageMediaView;admin:boolean}):boolean=>!!media.material?.versionId&&(admin||!media.material.archived);
/** Spec 114 §7.4/§5.2: the stored copy of a customer's image, as a thumbnail that opens it larger. The `src` is the CRM route (a signed redirect), so no body, JSON or history carries the object key; the key is only inside the signed `Location` URL the browser follows. */
function CopyThumb({id}:{id:string}){
 const [open,setOpen]=useState(false),[failed,setFailed]=useState(false),url=messageMediaViewUrl({id});
 if(failed)return <span className={styles.hint} role="status">La copia de la imagen no está disponible.</span>;
 return <>
  <button type="button" className={styles.thumb} onClick={()=>setOpen(true)} aria-label="Ver la imagen más grande" data-testid="message-media-thumb"><img src={url} alt="Copia de la imagen del mensaje" loading="lazy" onError={()=>setFailed(true)}/></button>
  <Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>Imagen del mensaje</DialogTitle></DialogHeader>{open&&<img src={url} alt="Imagen del mensaje" className={styles.large} data-testid="message-media-large" onError={()=>{setOpen(false);setFailed(true);}}/>}</DialogContent></Dialog>
 </>;
}
/**
 * Spec 114 §7.6/§7.5: under a WhatsApp message that carried a file. With a material: its title, «Abrir material» (the existing material file route, new tab)
 * and, with write access, «Cambiar material» / «Quitar». Without one: «Elegir material» (write access only); the message keeps its placeholder text
 * («[imagen]», «[documento: …]»). Audio never gets a card, only a label: transcribed (its text is the transcript) or not yet. Every action blocks a double submit; on an error the picker
 * stays open with the choice so the seller can retry. The server checks write access again.
 */
export function MessageMediaCard({media,admin,accountId,canWrite}:{media:MessageMediaView|null|undefined;admin:boolean;accountId:string;canWrite:boolean}){
 const qc=useQueryClient(),lock=useRef(false),[picking,setPicking]=useState(false),[busy,setBusy]=useState(false),[removing,setRemoving]=useState(false),[error,setError]=useState('');
 if(!media)return null;
 // A transcribed voice note is plain text (the transcript) with a label; an untranscribed one keeps its «[audio m:ss]» text and says how to get it.
 if(media.kind==='audio')return media.transcribed?<p className={styles.audio} data-testid="audio-transcript-label">{audioTranscriptLabel(media.durationSeconds)}</p>:<p className={styles.audio} data-testid="audio-untranscribed-label">{AUDIO_UNTRANSCRIBED}</p>;
 const material=media.material,copy=media.hasCopy&&media.kind==='image';
 if(!material&&!canWrite&&!copy)return null;
 async function change(materialId:string|null){
  if(lock.current||!media)return;lock.current=true;setBusy(true);setRemoving(materialId===null);setError('');
  const refresh=()=>Promise.all([qc.invalidateQueries({queryKey:['business-timeline',accountId]}),qc.invalidateQueries({queryKey:['inbox','thread',accountId]})]);
  try{
   await postMessageMediaMaterial({mediaId:media.id,materialId,revision:media.revision});
   setPicking(false);toast.success(materialId?'Material del mensaje guardado.':'Se quitó el material del mensaje.');
   await refresh();
  }catch(e){
   // A stale revision never succeeds on retry: reload what feeds the card (the picker stays open) so the next attempt carries the fresh one.
   if(e instanceof CrmApiError&&(e.status===409||e.code==='MEDIA_CHANGED'))await refresh().catch(()=>undefined);
   setError((e instanceof Error?e.message:'No se pudo guardar el material.')+' Podés reintentar.');
  }finally{lock.current=false;setBusy(false);}
 }
 const pick=(picked:PickedSalesMaterial)=>void change(picked.id);
 return <div className={styles.card} data-testid="message-media-card">
  {copy&&<CopyThumb id={media.id}/>}
  {material?<span className={styles.title}><FileText size={17} aria-hidden="true"/><span><b>{material.title}</b>{media.matchSource&&<><br/><span className={styles.hint}>{SOURCE_LABELS[media.matchSource]}{material.archived?' · Material archivado':''}</span></>}</span></span>
   :<span className={styles.title}><span className={styles.hint}>Sin material asociado</span></span>}
  <span className={styles.actions}>
   {canOpenMaterial({media,admin})&&<a href={salesMaterialFileUrl({versionId:material!.versionId!})} target="_blank" rel="noopener noreferrer">Abrir material</a>}
   {canWrite&&<Button size="sm" variant="outline" disabled={busy} disabledReason={BUSY} onClick={()=>{setError('');setPicking(true);}}>{material?'Cambiar material':copy?'Asociar material':'Elegir material'}</Button>}
   {canWrite&&material&&<Button size="sm" variant="ghost" disabled={busy} disabledReason={BUSY} onClick={()=>void change(null)}>{busy&&removing?'Guardando…':'Quitar'}</Button>}
  </span>
  {error&&!picking&&<p role="alert" className={styles.error}>{error}</p>}
  {canWrite&&<SalesMaterialPicker opened={picking} onClose={()=>{if(!busy)setPicking(false);}} onPick={pick} busy={busy} title={material?'Cambiar el material del mensaje':'Elegir el material del mensaje'} includedIds={material?[material.id]:[]} context={{accountId}} error={picking?error:''}/>}
 </div>;
}

import {dhashFromImage} from './dhash';
import {loadImage} from './salesMaterialAutoCover';
import {isImageMime,mimeForFile} from './salesMaterialTypes';
import type {SalesMaterialDhashPending} from '../endpoints/salesMaterials.schema';
import {getSalesMaterialDhashPending,postSalesMaterialDhash} from '../endpoints/salesMaterials.schema';

/** Same ceiling as the cover generator: a stuck image must not hold the backfill forever. */
const HASH_TIMEOUT_MS=30000;
/**
 * Spec 114 §6.3: the dHash of an image file or same-origin/signed URL, drawn on a canvas. Null when the source is not an image or cannot be
 * read (decode error, cross-origin without CORS, timeout): callers then skip the hash instead of guessing. Never throws.
 */
export async function computeImageDhash({source,signal,load=loadImage,hash=dhashFromImage}:{source:Blob|string;signal?:AbortSignal;load?:typeof loadImage;hash?:typeof dhashFromImage}):Promise<string|null>{
 const controller=new AbortController(),abort=()=>controller.abort(signal?.reason),timer=setTimeout(()=>controller.abort(new Error('timeout')),HASH_TIMEOUT_MS);
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 try{const image=await load(source,controller.signal);return hash({image})?.hash??null;}
 catch{return null;}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
/** The hash to send with an upload confirmation: only for image files; null otherwise or when it cannot be computed (the upload still succeeds). */
export async function dhashForUpload({file,compute=computeImageDhash}:{file:File;compute?:typeof computeImageDhash}):Promise<string|null>{
 return isImageMime({mimeType:mimeForFile({fileName:file.name,type:file.type})})?compute({source:file}):null;
}
/** Outcome of one backfill run. `stopped` is true when the admin cancelled; `remaining` is what the server still lists after the last call. */
export type DhashBackfillResult={saved:number;failed:number;skipped:number;remaining:number;stopped:boolean};
/**
 * Spec 114 §6.3: hashes the image versions that have none, one at a time (a long list never downloads many files at once). A version the server did not save (it already had a hash, or is not an image) counts as skipped, not saved. A version that cannot
 * be read or saved counts as failed and the run goes on; it is skipped for the rest of the run so it is not retried in a loop. Dependencies are injectable for tests.
 */
export async function runDhashBackfill({signal,onProgress,list=getSalesMaterialDhashPending,compute=computeImageDhash,save=postSalesMaterialDhash}:{signal?:AbortSignal;onProgress?:(progress:{done:number;total:number})=>void;list?:typeof getSalesMaterialDhashPending;compute?:typeof computeImageDhash;save?:typeof postSalesMaterialDhash}={}):Promise<DhashBackfillResult>{
 let saved=0,failed=0,notSaved=0;const skipped=new Set<string>();
 for(;;){
  if(signal?.aborted)return {saved,failed,skipped:notSaved,remaining:0,stopped:true};
  const page=await list(),todo:SalesMaterialDhashPending[]=page.items.filter(i=>!skipped.has(i.versionId));
  // Only versions this run already gave up on are left: stop instead of asking again forever.
  if(!todo.length)return {saved,failed,skipped:notSaved,remaining:page.items.length+page.remaining,stopped:false};
  const total=saved+failed+notSaved+todo.length+page.remaining;
  for(const item of todo){
   if(signal?.aborted)return {saved,failed,skipped:notSaved,remaining:todo.length+page.remaining,stopped:true};
   onProgress?.({done:saved+failed+notSaved,total});
   const hash=await compute({source:item.viewUrl,signal});
   if(!hash){failed++;skipped.add(item.versionId);continue;}
   try{if((await save({versionId:item.versionId,dhash:hash})).saved)saved++;else{notSaved++;skipped.add(item.versionId);}}catch{failed++;skipped.add(item.versionId);}
  }
 }
}

import {z} from 'zod';import superjson from 'superjson';import {CrmApiError,apiJson,postJson} from '../helpers/apiClient';
import type {SalesMaterialVerticalMatch} from '../helpers/salesMaterialRelevance';
import {DHASH_PATTERN} from '../helpers/dhash';
import {SALES_MATERIAL_MIMES,uploadDeclarationError,externalUrlError} from '../helpers/salesMaterialTypes';
const uuid=z.string().uuid(),id=z.string().regex(/^[1-9]\d*$/),revision=z.number().int().min(1);
const title=z.string().trim().min(3).max(200),description=z.string().trim().max(4000),kind=z.enum(['deliverable','internal','social']);
/** Material kinds: `deliverable` goes to clients, `internal` is for sellers only, `social` («Para tus redes», spec 111 D18) is downloaded, never sent. */
export type SalesMaterialKind=z.infer<typeof kind>;
const categoryIds=z.array(id).max(20).transform(ids=>[...new Set(ids)]);
const categoryName=z.string().trim().min(2).max(100);
/** Spec 102 D4: catalog names (`crm_verticals.name`, compared exactly on the server); empty means «all verticals». */
const verticals=z.array(z.string().trim().min(1).max(100)).max(20).default([]).transform(names=>[...new Set(names)]);
/** Spec 101 D3/D4: «Abrir directo». Absent on `update` keeps the stored value; absent on `create` is off. */
const openDirect=z.boolean().optional();
/** Spec 114 §6.3: the 64-bit dHash (16 lowercase hex) of an image version, computed in the browser; absent or null for non-images or when it could not be read. */
export const salesMaterialDhash=z.string().regex(DHASH_PATTERN,'La huella de la imagen no es válida.').nullable().optional();
const dhash=salesMaterialDhash;
/** An external https URL without credentials. */
export const salesMaterialUrl=z.string().trim().max(2000).superRefine((value,ctx)=>{const error=externalUrlError({url:value});if(error)ctx.addIssue({code:'custom',message:error})});
/** A version source: a completed upload or an external URL. */
export const salesMaterialVersionSource=z.union([z.object({uploadId:uuid}).strict(),z.object({url:salesMaterialUrl}).strict()]);
/** Admin mutations on sales material (POST /_api/sales_materials). */
export const salesMaterialMutation=z.discriminatedUnion('action',[
  z.object({action:z.literal('create'),id:uuid,title,description,internalNote:description.optional().default(''),kind,source:z.enum(['file','url']),categoryIds,verticals,version:salesMaterialVersionSource,openDirect,dhash}),
  z.object({action:z.literal('update'),id:uuid,revision,title,description,/** Absent keeps the stored note (a tab still on the previous build must not erase it). */internalNote:description.optional(),kind,categoryIds,verticals,openDirect}),
 z.object({action:z.literal('version'),id:uuid,revision,version:salesMaterialVersionSource,dhash}),
 z.object({action:z.literal('cover'),id:uuid,revision,uploadId:uuid.nullable(),/** Spec 95: a cover generated in the browser; never replaces a cover uploaded by hand. */auto:z.boolean().optional(),/** Spec 102: with `auto`, an explicit request («Generar desde el archivo») may replace a cover removed by hand (`none`); ignored without `auto`. */replaceRemoved:z.boolean().optional()}),
 z.object({action:z.literal('archive'),id:uuid,revision}),
 z.object({action:z.literal('restore'),id:uuid,revision}),
 /** Spec 111 D18 «Eliminar»: soft delete (`deleted_at`); the material disappears for everyone and can no longer be sent. */
 z.object({action:z.literal('delete'),id:uuid,revision}),
 z.object({action:z.literal('category_create'),name:categoryName}),
 z.object({action:z.literal('category_update'),id,name:categoryName,active:z.boolean()})
]);
export type SalesMaterialMutation=z.infer<typeof salesMaterialMutation>;
/** What a caller sends: `verticals` may be left out (spec 102: defaults to «all verticals»). */
export type SalesMaterialMutationRequest=z.input<typeof salesMaterialMutation>;
/** Presigned upload request (POST /_api/sales_materials/upload_url). */
export const salesMaterialUploadInput=z.object({purpose:z.enum(['file','cover']),fileName:z.string().trim().min(1).max(150),mimeType:z.enum(SALES_MATERIAL_MIMES),byteSize:z.number().int().min(1),materialId:uuid}).superRefine((v,ctx)=>{const error=uploadDeclarationError(v);if(error)ctx.addIssue({code:'custom',message:error,path:['byteSize']})});
export type SalesMaterialUploadInput=z.infer<typeof salesMaterialUploadInput>;
/** List filters (GET /_api/sales_materials). `categoryIds` is a comma-separated list: a material matches when it has ANY of them. */
export const salesMaterialListQuery=z.object({search:z.string().max(200).default(''),categoryId:id.optional(),categoryIds:z.string().regex(/^[1-9]\d*(,[1-9]\d*){0,19}$/).transform(v=>[...new Set(v.split(','))]).optional(),kind:kind.optional(),includeArchived:z.enum(['0','1']).default('0'),/** Spec 95: `archived` lists only archived material (admins), so the 500-row limit is spent on them. */status:z.enum(['archived']).optional(),
 /** Spec 102 D5: the business the seller is picking for; its verticals order the list (ignored without read access). */forAccountId:id.optional()});
export type SalesMaterialListQuery=z.output<typeof salesMaterialListQuery>;
export type SalesMaterialCategory={id:string;name:string;active:boolean};
/** A version as the client sees it: never the object key. */
export type SalesMaterialVersion={id:string;version:number;url:string|null;fileName:string|null;mimeType:string|null;byteSize:number|null;actorEmail:string;createdAt:Date};
export type SalesMaterial={id:string;title:string;description:string;internalNote?:string;kind:SalesMaterialKind;source:'file'|'url';status:'active'|'archived';/** Spec 101 D3/D4: the public link opens the file (or redirects to the external https link) instead of the page, for people; read when the link is opened. */openDirect:boolean;archivedAt:Date|null;archivedByEmail:string|null;revision:number;createdByEmail:string;createdAt:Date;updatedAt:Date;hasCover:boolean;/** Spec 95: `manual`/`auto`: the stored cover and who set it; `none`: the admin removed it (no automatic cover either); `null` or absent: never set (a small image may still be its own cover). */coverSource?:'manual'|'auto'|'none'|null;categories:SalesMaterialCategory[];/** Spec 102 D4: catalog names; empty = all verticals. */verticals:string[];/** Spec 102 D3: only with a context vertical (`forAccountId`/`forLeadId`). */verticalMatch?:SalesMaterialVerticalMatch|null;currentVersion:SalesMaterialVersion|null;versions?:SalesMaterialVersion[]};
export type SalesMaterialLimits={maxUploadBytes:number;maxCoverBytes:number;storageConfigured:boolean;/** Sum of the files attached to one email (spec 89 §8.3). */maxEmailAttachmentBytes:number};
/** `truncated` is true when more materials matched than the listing returns: narrow the search. */
export type SalesMaterialList={materials:SalesMaterial[];truncated:boolean;categories:SalesMaterialCategory[];limits:SalesMaterialLimits;/** Spec 102: active catalog verticals in their order (form and filter options). */verticals?:string[];/** Spec 102 D5: display vertical for the userscript. */contextVertical?:string|null;/** Spec 106: every vertical used to rank business material. */contextVerticals?:string[]};
export type SalesMaterialUpload={uploadId:string;putUrl:string;headers:{'Content-Type':string};expiresAt:Date};
/** Lists sales material with optional filters. */
export async function getSalesMaterials(input:{search?:string;categoryIds?:readonly string[];kind?:SalesMaterialKind;includeArchived?:boolean;status?:'archived';forAccountId?:string}={}):Promise<SalesMaterialList>{
 const params=new URLSearchParams();if(input.search)params.set('search',input.search);if(input.categoryIds?.length)params.set('categoryIds',input.categoryIds.join(','));if(input.kind)params.set('kind',input.kind);if(input.includeArchived)params.set('includeArchived','1');if(input.status)params.set('status',input.status);
 if(input.forAccountId)params.set('forAccountId',input.forAccountId);
 return apiJson<SalesMaterialList>('/_api/sales_materials?'+params);
}
/** Runs an admin mutation. */
export async function postSalesMaterial(input:SalesMaterialMutationRequest):Promise<{id?:string;ok?:boolean;revision?:number;/** Spec 95: an automatic cover was not stored because a manual choice exists. */coverKept?:boolean}>{return postJson('/_api/sales_materials',salesMaterialMutation.parse(input));}
/** Spec 102 D1: the Open Graph image of a link material's current URL (POST /_api/sales_materials/link_preview, admin only). The URL is never sent: the server reads it. */
export const salesMaterialLinkPreviewInput=z.object({id:uuid,revision});
export type SalesMaterialLinkPreviewInput=z.infer<typeof salesMaterialLinkPreviewInput>;
/** Spec 102 D1: the preview image bytes, or a {@link CrmApiError} with the reason (422 when the page has none or the address is refused). */
export async function getSalesMaterialLinkPreview(input:SalesMaterialLinkPreviewInput,{signal}:{signal?:AbortSignal}={}):Promise<Blob>{
 const r=await fetch('/_api/sales_materials/link_preview',{method:'POST',headers:{'Content-Type':'application/json'},body:superjson.stringify(salesMaterialLinkPreviewInput.parse(input)),signal});
 if(!r.ok){
  let message='No se pudo traer la imagen del enlace.',code:string|undefined;
  try{const data=superjson.parse<{error?:string;code?:string}>(await r.text());message=data.error??message;code=data.code;}catch{/* Generic message. */}
  // 422: the page has no preview image, or the guard refused the address, the type, the size or the time.
  if(r.status===422)message=code==='no_image'?'No encontramos una imagen en ese enlace.':`No pudimos traer la imagen de ese enlace: ${message}`;
  throw new CrmApiError(message,r.status);
 }
 return r.blob();
}
/** Asks for a presigned PUT URL. */
export async function requestSalesMaterialUpload(input:SalesMaterialUploadInput):Promise<SalesMaterialUpload>{return postJson('/_api/sales_materials/upload_url',salesMaterialUploadInput.parse(input));}
/** Same-origin URL that redirects to a short-lived presigned GET of a version. */
export const salesMaterialFileUrl=({versionId,disposition='inline'}:{versionId:string;disposition?:'inline'|'attachment'})=>`/_api/sales_materials/file?${new URLSearchParams({versionId,disposition})}`;
/** Same-origin URL of a material's cover (its own cover or, for small images, the image itself). */
export const salesMaterialCoverUrl=({materialId,revision}:{materialId:string;revision:number})=>`/_api/sales_materials/cover?${new URLSearchParams({materialId,r:String(revision)})}`;
/** Revocation of one share link (POST /_api/sales_materials/share_revoke): admin, its author or whoever can write on the business (spec 89 §10). */
export const salesMaterialShareRevokeInput=z.object({shareId:uuid,reason:z.string().trim().min(3).max(500)});
export type SalesMaterialShareRevokeInput=z.infer<typeof salesMaterialShareRevokeInput>;
/**
 * A sales material tied to a message (spec 89 §8.4). The link itself is never returned: only its hash is stored, the URL lives in the message body.
 * `available` is false when the material was archived, became internal or lost its version. `attachBlockedReason` explains why «Adjuntar el archivo» is off.
 */
export type MessageMaterial={shareId:string;messageId:string;materialId:string;title:string;channel:'email'|'whatsapp'|'instagram';source:'file'|'url';fileName:string|null;byteSize:number|null;available:boolean;preparedVersion:number|null;sentVersion:number|null;attach:boolean;attachedVersion:number|null;attachBlockedReason:string|null;createdByEmail:string;createdAt:Date;revokedAt:Date|null;revokedByEmail:string|null;revokeReason:string|null;technicalAccessCount:number;lastTechnicalAccessAt:Date|null};
/** Revokes a share link: the public page answers 410 from then on. */
export async function revokeSalesMaterialShare(input:SalesMaterialShareRevokeInput):Promise<{ok:true}>{return postJson('/_api/sales_materials/share_revoke',salesMaterialShareRevokeInput.parse(input));}

/** Spec 114 §6.3 backfill: an image version without a hash (GET /_api/sales_materials/dhash_pending, admin only). `viewUrl` is a short-lived signed GET of the object. */
export type SalesMaterialDhashPending={versionId:string;materialId:string;fileName:string|null;viewUrl:string};
/** Pending image versions (at most `limit` per call) plus how many remain after them. */
export type SalesMaterialDhashPendingList={items:SalesMaterialDhashPending[];remaining:number};
/** Saves one computed hash (POST /_api/sales_materials/dhash, admin only). */
export const salesMaterialDhashInput=z.object({versionId:uuid,dhash:z.string().regex(DHASH_PATTERN,'La huella de la imagen no es válida.')}).strict();
export type SalesMaterialDhashInput=z.infer<typeof salesMaterialDhashInput>;
/** Lists the current image versions that still need a hash. */
export async function getSalesMaterialDhashPending():Promise<SalesMaterialDhashPendingList>{return apiJson<SalesMaterialDhashPendingList>('/_api/sales_materials/dhash_pending');}
/** Stores a hash; `saved` is false when the version already had one (never overwritten) or is not an image. */
export async function postSalesMaterialDhash(input:SalesMaterialDhashInput):Promise<{saved:boolean}>{return postJson('/_api/sales_materials/dhash',salesMaterialDhashInput.parse(input));}

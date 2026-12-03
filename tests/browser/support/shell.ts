import {myBusinessChips} from '../../../src/helpers/workflowCatalogs';
/**
 * Minimal valid payloads for the endpoints the spec 111 app shell reads on every screen (navigation badges, role line, «Para revisar»), plus an empty «Mis negocios».
 * Suites that mock `/_api/**` start from these so an unrelated empty `{}` does not break the shell before the screen under test renders.
 * Returns undefined for any other path.
 */
export function shellStub({pathname,user}:{pathname:string;user?:{id:number;email:string;displayName:string;role:'admin'|'user'}}):unknown {
 if(pathname.endsWith('/_api/home'))return {stats:{contactedThisWeek:0,contactedLastWeek:0,interested:0,clients:0,clientsPending:0,tasksToday:0,tasksOverdue:0},tasks:[],messages:[],notices:[],shortcuts:{replied:0,today:0,never:0,interested:0}};
 if(pathname.endsWith('/_api/profile'))return {profile:{id:user?.id??3,email:user?.email??'viewer@example.com',displayName:user?.displayName??'Viewer',fullName:null,phone:null,sex:null,senderEmail:null,role:user?.role??'user'}};
 if(pathname.endsWith('/_api/admin/review'))return {items:[],count:0};
 if(pathname.endsWith('/_api/business/timeline'))return {items:[],nextCursor:null};
 if(pathname.endsWith('/_api/my_businesses'))return {rows:[],total:0,counts:Object.fromEntries(myBusinessChips.map(chip=>[chip,0])),cities:[]};
 return undefined;
}

/** Empty `/_api/work` payload (tasks of «Mis tareas» and the Ficha). */
export const WORK_EMPTY={view:'list',tasks:[],counts:{pending:0,overdue:0,today:0,thisWeek:0,later:0,general:0,withBusiness:0},total:0,page:1,pageSize:50,types:[],assignableUsers:[]} as const;

/** Minimal `/_api/commercial?accountId=` payload so the spec 111 business record (Ficha) renders over mocked APIs. */
export function recordStub({accountId,nombre,assignedUserEmail=null,canModify=true,status='new'}:{accountId:string;nombre:string;assignedUserEmail?:string|null;canModify?:boolean;status?:string}):unknown {
 return {account:{id:accountId,nombre,code:'H'+accountId,status,classifications:[{tipo:'Alojamiento',subtipo:null}],responsibleName:null,assignedSince:null,verified:true,assignedUserEmail,ciudad:null,telefono:null,email:null,whatsapp:null,sitioWeb:null,perfilInstagram:null,doNotContact:false,archivedAt:null,deletedAt:null,mergedIntoId:null,createdAt:new Date('2026-01-01T12:00:00Z'),updatedAt:new Date('2026-01-01T12:00:00Z')},
  contacts:[],sellerGroup:null,users:[],nextTasks:[],pendingSale:null,pendingReport:null,canEditContactData:canModify,canModify,canAddNote:canModify};
}

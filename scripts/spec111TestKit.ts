import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import superjson from 'superjson';
import {db} from '../src/helpers/db';
import {setServerSession} from '../src/helpers/getSetServerSession';

/**
 * Shared setup of the spec 111 integration scripts: isolated users with sessions, businesses and handler calls with SuperJSON bodies.
 * Every script asserts it runs against a disposable database (`CRM_TEST_DATABASE=1`).
 */
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable database');
export const stamp=randomUUID().slice(0,8);
export type TestUser={id:number;email:string;cookie:string;displayName:string;role:'admin'|'user'};

/** Creates a user with a live session. */
/** A signed-in user who accepted the invitation (has a password row), or with `invited` a pending invitation (smoke N11, B-7). */
export async function makeUser({role,tag,displayName,invited=false}:{role:'admin'|'user';tag:string;displayName?:string;invited?:boolean}):Promise<TestUser> {
 const email=`${tag}-${stamp}@example.com`,name=displayName??`${tag} ${stamp}`;
 const user=await db.insertInto('users').values({email,displayName:name,role}).returningAll().executeTakeFirstOrThrow();
 if(!invited)await db.insertInto('userPasswords').values({userId:user.id,passwordHash:'test-only'}).execute();
 const id=`${stamp}-${tag}`;
 await db.insertInto('sessions').values({id,userId:user.id,expiresAt:new Date(Date.now()+3600000)}).execute();
 const response=new Response();await setServerSession(response,{id,createdAt:Date.now(),lastAccessed:Date.now()});
 return {id:user.id,email,cookie:response.headers.get('set-cookie')!.split(';')[0]!,displayName:name,role};
}

/** Inserts a business (verified by default). */
export async function makeAccount(values:{nombre?:string;assignedUserEmail?:string|null;status?:'new'|'contacted'|'in_conversation'|'interested'|'sold_pending'|'trial'|'client'|'not_interested';verified?:boolean;ciudad?:string;telefono?:string;whatsapp?:string;doNotContact?:boolean;archived?:boolean}={}):Promise<string> {
 const row=await db.insertInto('crmAccounts').values({nombre:values.nombre??`Negocio ${stamp} ${randomUUID().slice(0,4)}`,assignedUserEmail:values.assignedUserEmail??null,status:values.status??'new',
  verifiedAt:values.verified===false?null:new Date(),ciudad:values.ciudad??null,telefono:values.telefono??null,whatsapp:values.whatsapp??null,doNotContact:values.doNotContact??false,archivedAt:values.archived?new Date():null}).returning('id').executeTakeFirstOrThrow();
 return String(row.id);
}

type Handler=(request:Request)=>Promise<Response>;
/** Body of an error response. */
export type ApiError={error:string;code?:string;[key:string]:unknown};
/** Calls a handler; GET with `query`, POST with a SuperJSON `body`. Returns status and parsed data. */
export async function call<T=unknown>(handler:Handler,{user,path='/_api/x',query,body}:{user:TestUser;path?:string;query?:Record<string,string>;body?:unknown}):Promise<{status:number;data:T}> {
 const url='http://localhost'+path+(query?'?'+new URLSearchParams(query):'');
 const init:RequestInit=body===undefined?{headers:{cookie:user.cookie}}:{method:'POST',headers:{cookie:user.cookie,'Content-Type':'application/json'},body:superjson.stringify(body)};
 const response=await handler(new Request(url,init));
 const text=await response.text();
 return {status:response.status,data:(text?superjson.parse(text):null) as T};
}

/** Asserts a status and returns the data, printing the body on mismatch. */
export function expectStatus<T>(result:{status:number;data:T},status:number,label:string):T {
 assert.equal(result.status,status,`${label}: ${JSON.stringify(result.data)}`);
 return result.data;
}

/** Closes the pool at the end of a script. */
export async function finish():Promise<void> {await db.destroy();}
export {db,randomUUID};

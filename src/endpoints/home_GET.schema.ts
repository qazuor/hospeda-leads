import {apiJson} from '../helpers/apiClient';
import type {Notice} from '../helpers/notices';
import type {CrmTaskKind,CrmTaskOrigin} from '../helpers/schema';

/** A task of «Para hoy»: overdue first, then today, then tomorrow. `account` is null for a general task. */
export type HomeTask={id:string;title:string;dueDate:string;dueAt:Date|null;bucket:'overdue'|'today'|'tomorrow';kind:CrmTaskKind;origin:CrmTaskOrigin;account:{id:string;code:string;name:string;city:string|null}|null};
/** One business of «Últimos mensajes» (one row per business). */
export type InboxBusinessRow={accountId:string;code:string;name:string;unreadCount:number;lastAt:Date;lastText:string;lastOutgoing:boolean;channel:string};
/** «Tus números» of the week (Monday–Sunday, Argentina). */
export type HomeStats={contactedThisWeek:number;contactedLastWeek:number;interested:number;clients:number;clientsPending:number;tasksToday:number;tasksOverdue:number};
/** GET /_api/home (spec 111 §API, D17): no input. */
export type OutputType={stats:HomeStats;tasks:HomeTask[];messages:InboxBusinessRow[];notices:Notice[];shortcuts:{replied:number;today:number;never:number;interested:number}};

/** Loads Inicio. */
export const getHome=(init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/home',init,{fallback:'No se pudo cargar el inicio.'});

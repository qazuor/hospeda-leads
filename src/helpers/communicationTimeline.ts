import {messageLabels} from './messageLabels';
import {ECHO_STATUS,INSTAGRAM_ECHO_OWNER} from './instagramChannel';

/**
 * Status words of a sent message, shared by the Bandeja conversation and the composer (spec 90, trimmed by spec 111: the business
 * «Comunicación» tab and its merged timeline are gone; the conversation lives in the Bandeja). Nothing here infers contact, reply or delivery.
 */

/** True only for the rows the Instagram webhook stores for Hospeda's own account, never for any other social message. */
const isInstagramEcho=(msg:{channel:string;ownerEmail:string}):boolean=>msg.channel==='social'&&msg.ownerEmail===INSTAGRAM_ECHO_OWNER;
/** Status line of an Instagram attempt that Meta's echo confirmed or linked (spec 92 §2.5). */
export const INSTAGRAM_CONFIRMED_STATUS='Enviado · confirmado por Instagram';
/** Status line of an opened Instagram attempt still waiting for the echo (spec 92 §2.4). */
export const INSTAGRAM_WAITING_STATUS='Esperando que Instagram confirme el envío…';
/** Hint under that status: the echo confirms it; the outcome of the conversation is registered with «Registrar comunicación». */
export const INSTAGRAM_WAITING_HINT='Si lo enviaste desde la cuenta de Hospeda se confirma solo. Cuando termines de hablar, usá «Registrar comunicación».';
/**
 * Honest status line of a sent bubble, from the existing status labels (accepted ≠ delivered, opened WhatsApp ≠ sent).
 * An Instagram echo was sent from the Instagram app and only recorded here; an Instagram attempt carrying the echo `mid`
 * was confirmed by Instagram.
 */
export const sentStatusLabel=(msg:{channel:string;ownerEmail:string;status:string;destinationDetail?:string|null;externalId?:string|null;confirmationSource?:'userscript'|'instagram'|'manual'}):string=>isInstagramEcho(msg)&&msg.status==='manual_sent'?ECHO_STATUS:msg.confirmationSource==='instagram'&&msg.status==='manual_sent'?INSTAGRAM_CONFIRMED_STATUS:msg.channel==='whatsapp'&&msg.status==='manual_sent'&&msg.confirmationSource==='userscript'?'Enviado · confirmado por el script de WhatsApp':messageLabels[msg.status]??msg.status;

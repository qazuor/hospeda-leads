import {addDays,argentinaInstant,localDateTime} from './workDates';

/** How long an unread notice waits before its email fallback. */
export const NOTICE_EMAIL_DELAY_MS=2*60*60*1000;
/** Argentina hours that are quiet for email: from 21:00 until 07:59 the email waits for 08:00. */
const QUIET_FROM_HOUR=21,MORNING_HOUR=8;

/**
 * When the email fallback of a notice is due (spec 115 §5.3): created + 2 h, moved to 08:00 Argentina when it lands in 21:00–07:59.
 * A due time from 21:00 moves to 08:00 of the next day; one before 08:00 moves to 08:00 of the same day.
 */
export function noticeEmailDueAt({createdAt}:{createdAt:Date}):Date {
 const due=new Date(createdAt.getTime()+NOTICE_EMAIL_DELAY_MS);
 const local=localDateTime(due),day=local.slice(0,10),hour=Number(local.slice(11,13));
 if(hour>=QUIET_FROM_HOUR)return argentinaInstant(`${addDays(day,1)}T08:00`);
 if(hour<MORNING_HOUR)return argentinaInstant(`${day}T08:00`);
 return due;
}

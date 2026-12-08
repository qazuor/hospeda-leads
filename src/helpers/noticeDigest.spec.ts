import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Kysely} from 'kysely';
import type {DB} from './schema';
import {digestEmailContent,inMorningWindow,scheduleNoticeEmailSweep,type MorningResult} from './noticeDigest';
import type {EmailSweepResult,runNoticeEmailSweep} from './noticeEmail';

const at=(local:string)=>new Date(`${local}:00-03:00`);
const appUrl='https://crm.hospeda.com.ar';

describe('inMorningWindow (spec 115 §5.6)',()=>{
 it('runs from 08:00 to 11:59 Argentina only',()=>{
  expect(inMorningWindow({now:at('2026-12-08T07:59')})).toBe(false);
  expect(inMorningWindow({now:at('2026-12-08T08:00')})).toBe(true);
  expect(inMorningWindow({now:at('2026-12-08T11:59')})).toBe(true);
  expect(inMorningWindow({now:at('2026-12-08T12:00')})).toBe(false);
 });
});

describe('digestEmailContent',()=>{
 const empty={todayCount:0,today:[],overdue:[],notices:[]};
 it('is null when there is nothing to list',()=>{
  expect(digestEmailContent({appUrl,input:empty})).toBeNull();
 });
 it('counts today\'s tasks in the subject and lists the three sections',()=>{
  // Arrange
  const input={todayCount:25,today:[{title:'Llamar',accountName:'Hotel Sol'}],overdue:[{title:'Mandar propuesta',accountName:null,dueDate:'2026-12-05'}],notices:[{title:'Te respondió un negocio'}]};
  // Act
  const email=digestEmailContent({appUrl,input});
  // Assert
  expect(email?.subject).toBe('Tu día en Hospeda: 25 tareas para hoy');
  expect(email?.html).toContain('<h3');expect(email?.html).toContain('Para hoy');expect(email?.html).toContain('Vencidas');expect(email?.html).toContain('Avisos sin leer');
  expect(email?.text).toContain('- Llamar · Hotel Sol');
  expect(email?.text).toContain('- Mandar propuesta · vencía el 05/12');
  expect(email?.text).toContain('Abrir el CRM: https://crm.hospeda.com.ar/');
 });
 it('uses the singular and a plain subject without tasks for today, and leaves empty sections out',()=>{
  expect(digestEmailContent({appUrl,input:{...empty,todayCount:1,today:[{title:'Una',accountName:null}]}})?.subject).toBe('Tu día en Hospeda: 1 tarea para hoy');
  const onlyNotices=digestEmailContent({appUrl,input:{...empty,notices:[{title:'Aviso <b>'}]}});
  expect(onlyNotices?.subject).toBe('Tu día en Hospeda');
  expect(onlyNotices?.html).not.toContain('Para hoy');expect(onlyNotices?.html).not.toContain('Vencidas');
  expect(onlyNotices?.html).toContain('Aviso &lt;b&gt;');
 });
});

describe('scheduleNoticeEmailSweep',()=>{
 const db={} as Kysely<DB>;
 const on={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:appUrl,BREVO_API_KEY:'key'};
 const sweepResult:EmailSweepResult={abandoned:0,expired:0,claimed:0,sent:0,skipped:0,retried:0,failed:0};
 const morningResult:MorningResult={users:0,sent:0,failed:0,skipped:0,errors:0};
 beforeEach(()=>{vi.useFakeTimers();});
 afterEach(()=>{vi.useRealTimers();});
 const setup=(env:Record<string,string>,clock:{now:Date})=>{
  const sweep=vi.fn(async(_input:Parameters<typeof runNoticeEmailSweep>[0])=>sweepResult),morning=vi.fn(async()=>morningResult),expire=vi.fn(async()=>({abandoned:0,expired:0})),sender=vi.fn(async()=>({name:'H',email:'h@x',replyTo:'r@x'}));
  const stop=scheduleNoticeEmailSweep({db,intervalMs:1000,env,now:()=>clock.now,sweep,morning,expire,sender,log:vi.fn()});
  return {sweep,morning,expire,stop};
 };
 it('only does housekeeping where delivery is off',async()=>{
  const {sweep,morning,expire,stop}=setup({...on,NOTICE_DELIVERY_ENABLED:''},{now:at('2026-12-08T08:30')});
  await vi.advanceTimersByTimeAsync(1000);
  expect(expire).toHaveBeenCalledTimes(1);expect(sweep).not.toHaveBeenCalled();expect(morning).not.toHaveBeenCalled();
  await stop();
 });
 it('runs the morning pass once per day inside the window',async()=>{
  const clock={now:at('2026-12-08T07:58')};
  const {sweep,morning,stop}=setup(on,clock);
  await vi.advanceTimersByTimeAsync(1000);
  expect(sweep).toHaveBeenCalledTimes(1);expect(morning).not.toHaveBeenCalled();
  clock.now=at('2026-12-08T08:05');await vi.advanceTimersByTimeAsync(3000);
  expect(morning).toHaveBeenCalledTimes(1);
  clock.now=at('2026-12-09T09:00');await vi.advanceTimersByTimeAsync(1000);
  expect(morning).toHaveBeenCalledTimes(2);
  await stop();
 });
 it('retries the morning pass on the next tick when it fails half way',async()=>{
  const clock={now:at('2026-12-08T08:05')};
  const {morning,stop}=setup(on,clock);
  morning.mockRejectedValueOnce(new Error('db down'));
  await vi.advanceTimersByTimeAsync(2000);
  expect(morning).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(morning).toHaveBeenCalledTimes(2);
  await stop();
 });
 it('runs the morning pass again while a user failed, and stops once a pass is clean',async()=>{
  const {morning,stop}=setup(on,{now:at('2026-12-08T08:05')});
  morning.mockResolvedValueOnce({...morningResult,errors:1});
  await vi.advanceTimersByTimeAsync(3000);
  expect(morning).toHaveBeenCalledTimes(2);
  await stop();
 });
 it('runs the morning pass even when the email sweep fails',async()=>{
  const {sweep,morning,stop}=setup(on,{now:at('2026-12-08T08:05')});
  sweep.mockRejectedValueOnce(new Error('brevo settings unreadable'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(morning).toHaveBeenCalledTimes(1);
  await stop();
 });
 it('tells a running sweep to stop on shutdown and waits for it',async()=>{
  let seen:(()=>boolean)|undefined,release=()=>{};
  const {sweep,stop}=setup(on,{now:at('2026-12-08T14:00')});
  sweep.mockImplementationOnce(({shouldStop})=>{seen=shouldStop;return new Promise<EmailSweepResult>(resolve=>{release=()=>resolve(sweepResult);});});
  await vi.advanceTimersByTimeAsync(1000);
  expect(seen?.()).toBe(false);
  let stopped=false;const done=stop().then(()=>{stopped=true;});
  await vi.advanceTimersByTimeAsync(0);
  expect(seen?.()).toBe(true);expect(stopped).toBe(false);
  release();await done;expect(stopped).toBe(true);
 });
 it('still creates the daily notices with push when email is not configured',async()=>{
  const {sweep,morning,expire,stop}=setup({...on,BREVO_API_KEY:''},{now:at('2026-12-08T08:05')});
  await vi.advanceTimersByTimeAsync(1000);
  expect(expire).toHaveBeenCalledTimes(1);expect(sweep).not.toHaveBeenCalled();
  expect(morning).toHaveBeenCalledWith(expect.objectContaining({send:null}));
  await stop();
 });
});

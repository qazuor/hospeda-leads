import {describe,expect,it} from 'vitest';
import {EMAIL_NOTICE_KEYS,currentDailyNotices,dailyNoticeText,effectiveNoticeChannels,effectiveNoticePreferences,isChannelEnabled,isNoticeEnabled,isNoticeKind,noticeDeliveryValues,noticeKinds,parseEmailNoticePreferences,parseNoticePreferences} from './notices';
import {noticeEmailDueAt} from './noticeSchedule';

describe('notice preferences',()=>{
  it('keeps only known kinds with boolean values',()=>{
    // Arrange
    const value={business_replied:false,task_assigned:'no',unknown:true,sale_decided:true};
    // Act
    const preferences=parseNoticePreferences({value});
    // Assert
    expect(preferences).toEqual({business_replied:false,sale_decided:true});
  });
  it('treats anything that is not an object as empty',()=>{
    expect(parseNoticePreferences({value:null})).toEqual({});
    expect(parseNoticePreferences({value:[true]})).toEqual({});
    expect(parseNoticePreferences({value:'x'})).toEqual({});
  });
  it('turns every kind on unless switched off',()=>{
    expect(isNoticeEnabled({preferences:{},kind:'tasks_today'})).toBe(true);
    expect(isNoticeEnabled({preferences:{tasks_today:false},kind:'tasks_today'})).toBe(false);
    const effective=effectiveNoticePreferences({preferences:{task_overdue:false}});
    expect(Object.keys(effective)).toEqual([...noticeKinds]);
    expect(effective.task_overdue).toBe(false);
    expect(effective.business_assigned).toBe(true);
  });
  it('narrows notice kinds',()=>{
    expect(isNoticeKind('request_decided')).toBe(true);
    expect(isNoticeKind('stage_changed')).toBe(false);
  });
  it('writes singular and plural daily texts',()=>{
    expect(dailyNoticeText.tasks_today(1).title).toBe('Tenés 1 tarea para hoy');
    expect(dailyNoticeText.tasks_today(3).title).toBe('Tenés 3 tareas para hoy');
    expect(dailyNoticeText.task_overdue(2).title).toBe('Tenés 2 tareas vencidas');
  });
});

describe('currentDailyNotices (spec 111 smoke N5)',()=>{
 const base={accountId:null,body:'',link:'/tasks',createdAt:new Date(),readAt:null};
 const list=[{...base,id:'1',kind:'task_overdue' as const,title:'Tenés 1 tarea vencida'},{...base,id:'2',kind:'tasks_today' as const,title:'Tenés 3 tareas para hoy'},{...base,id:'3',kind:'sale_decided' as const,title:'Venta confirmada'}];
 it('drops the overdue notice once nothing is overdue and refreshes the count of the rest',()=>{
  expect(currentDailyNotices({notices:list,dueToday:2,overdue:0}).map(n=>n.title)).toEqual(['Tenés 2 tareas para hoy','Venta confirmada']);
  expect(currentDailyNotices({notices:list,dueToday:0,overdue:1}).map(n=>n.id)).toEqual(['1','3']);
 });
});

describe('channel preferences (spec 115)',()=>{
 it('lists the non-daily kinds plus the summary as email keys',()=>{
  expect(EMAIL_NOTICE_KEYS).toHaveLength(9);
  expect(EMAIL_NOTICE_KEYS).toContain('daily_summary');
  expect(EMAIL_NOTICE_KEYS).not.toContain('tasks_today');
  expect(EMAIL_NOTICE_KEYS).not.toContain('task_overdue');
 });
 it('keeps daily_summary and drops daily kinds and unknown keys from email preferences',()=>{
  // Arrange
  const value={daily_summary:false,tasks_today:false,sale_decided:true,unknown:false,business_replied:'no'};
  // Act
  const preferences=parseEmailNoticePreferences({value});
  // Assert
  expect(preferences).toEqual({daily_summary:false,sale_decided:true});
 });
 it('ignores daily_summary in push preferences',()=>{
  expect(parseNoticePreferences({value:{daily_summary:false,tasks_today:false}})).toEqual({tasks_today:false});
 });
 it('treats a missing key as on in every channel',()=>{
  const preferences={crm:{},push:{sale_decided:false},email:{daily_summary:false}};
  expect(isChannelEnabled({preferences,channel:'crm',key:'sale_decided'})).toBe(true);
  expect(isChannelEnabled({preferences,channel:'push',key:'sale_decided'})).toBe(false);
  expect(isChannelEnabled({preferences,channel:'push',key:'task_assigned'})).toBe(true);
  expect(isChannelEnabled({preferences,channel:'email',key:'daily_summary'})).toBe(false);
  expect(isChannelEnabled({preferences,channel:'email',key:'sale_decided'})).toBe(true);
 });
 it('returns every push kind and email key with its effective value',()=>{
  const channels=effectiveNoticeChannels({preferences:{crm:{},push:{tasks_today:false},email:{payout_recorded:false}}});
  expect(Object.keys(channels.push)).toEqual([...noticeKinds]);
  expect(Object.keys(channels.email)).toEqual([...EMAIL_NOTICE_KEYS]);
  expect(channels.push.tasks_today).toBe(false);
  expect(channels.email.payout_recorded).toBe(false);
  expect(channels.email.daily_summary).toBe(true);
 });
});

describe('noticeDeliveryValues (spec 115 §5.2)',()=>{
 const now=new Date('2026-12-08T13:15:00Z');
 it('sets an email due time for non-daily notices and leaves push pending',()=>{
  expect(noticeDeliveryValues({kind:'sale_decided',push:true,now})).toEqual({emailDueAt:noticeEmailDueAt({createdAt:now}),pushedAt:null});
 });
 it('never mails daily notices on their own',()=>{
  expect(noticeDeliveryValues({kind:'tasks_today',push:true,now}).emailDueAt).toBeNull();
  expect(noticeDeliveryValues({kind:'task_overdue',push:true,now}).emailDueAt).toBeNull();
 });
 it('marks the notice as pushed when push is off',()=>{
  expect(noticeDeliveryValues({kind:'tasks_today',push:false,now}).pushedAt).toEqual(now);
 });
});

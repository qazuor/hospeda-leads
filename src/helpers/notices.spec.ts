import {describe,expect,it} from 'vitest';
import {currentDailyNotices,dailyNoticeText,effectiveNoticePreferences,isNoticeEnabled,isNoticeKind,noticeKinds,parseNoticePreferences} from './notices';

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

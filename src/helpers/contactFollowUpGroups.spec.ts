import {describe,expect,it} from 'vitest';
import type {ContactFollowUps,PendingOutcome} from '../endpoints/communication.schema';
import {businessPendingHref,groupOutcomeFollowUps,outcomeGroupKey,pendingCount} from './contactFollowUpGroups';

const at=(minutes:number)=>new Date(Date.UTC(2026,9,30,12,0)-minutes*60_000);
const item=(id:string,over:Partial<PendingOutcome>={}):PendingOutcome=>({id,accountId:'5',accountName:'Hotel Sol',contactId:null,channel:'whatsapp',status:'manual_sent',purpose:null,recipientName:'Julia',lastInteractionAt:at(10),...over});
const list=(items:PendingOutcome[],count=items.length,groupCount=count)=>({items,count,groupCount});
const followUps=(over:Partial<ContactFollowUps>={}):ContactFollowUps=>({unconfirmed:list([]),outcomes:list([]),expired:{unconfirmed:list([]),outcomes:list([])},...over});

describe('groupOutcomeFollowUps (spec 100 §6, spec 111)',()=>{
 it('groups by business, newest group first, items newest first',()=>{
  const items=[item('a',{lastInteractionAt:at(30)}),item('b',{accountId:'7',accountName:'Posada',lastInteractionAt:at(5)}),item('c',{lastInteractionAt:at(1)}),item('e',{accountId:'6',lastInteractionAt:at(3)})];
  const groups=groupOutcomeFollowUps({items});
  expect(groups.map(g=>g.items.map(i=>i.id))).toEqual([['c','a'],['e'],['b']]);
  expect(groups[0]).toMatchObject({key:outcomeGroupKey(items[0]),accountId:'5',accountName:'Hotel Sol',total:2});
  expect(groups[0].newest.id).toBe('c');
 });
 it('breaks ties between groups and between items by id, newest id first (same order as the server)',()=>{
  const same=at(4),groups=groupOutcomeFollowUps({items:[item('a1',{accountId:'1',lastInteractionAt:same}),item('b1',{accountId:'2',lastInteractionAt:same}),item('a2',{accountId:'1',lastInteractionAt:same})]});
  expect(groups.map(g=>g.items.map(i=>i.id))).toEqual([['b1'],['a2','a1']]);
 });
 it('uses the server group total when it passes the loaded items and returns nothing for no items',()=>{
  expect(groupOutcomeFollowUps({items:[item('x',{groupTotal:12})]})[0].total).toBe(12);
  expect(groupOutcomeFollowUps({items:[]})).toEqual([]);
 });
});

describe('pendingCount (spec 100 §5.1)',()=>{
 it('adds the messages to review, the unconfirmed sends and the outcome groups, never the expired ones',()=>{
  expect(pendingCount({review:1,followUps:followUps({unconfirmed:list([],4),outcomes:list([],3,2),expired:{unconfirmed:list([],5),outcomes:list([],6,6)}})})).toBe(7);
 });
 it('counts only the messages to review without follow-ups (read-only views, older servers)',()=>{expect(pendingCount({review:2,followUps:undefined})).toBe(2);});
});

describe('businessPendingHref (spec 100 §5.4)',()=>{
 it('opens the business «Comunicación» with «Requiere acción» expanded',()=>{expect(businessPendingHref('42')).toBe('/accounts/42?section=communication&pending=open');});
});

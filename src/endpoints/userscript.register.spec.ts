// @vitest-environment node
import {describe,expect,it,vi} from 'vitest';
vi.mock('../helpers/db',()=>({db:{}}));
const {registerSchema}=await import('./userscript');

const message={externalId:'wa-1',direction:'in' as const,text:'[imagen]',sentAt:null,author:null};
const batch=(over:Record<string,unknown>={})=>({accountId:'7',chat:{title:'H7'},messages:[{...message,...over}]});
const UUID='00000000-0000-4000-8000-000000000001';

describe('register input · spec 114 mediaInfo (additive)',()=>{
 it('keeps accepting a 2.0.0 batch without mediaInfo',()=>{
  expect(registerSchema.safeParse(batch()).success).toBe(true);
  expect(registerSchema.safeParse(batch({media:'image'})).success).toBe(true);
 });
 it('accepts every mediaInfo field and trims the file name',()=>{
  const parsed=registerSchema.parse(batch({media:'document',mediaInfo:{fileName:'  Folleto.pdf ',durationSeconds:12,transcribed:true,transcriptionId:UUID,dhash:'0123456789abcdef',uploadId:UUID,materialId:UUID}}));
  expect(parsed.messages[0]!.mediaInfo).toEqual({fileName:'Folleto.pdf',durationSeconds:12,transcribed:true,transcriptionId:UUID,dhash:'0123456789abcdef',uploadId:UUID,materialId:UUID});
  expect(registerSchema.safeParse(batch({media:'audio',mediaInfo:{fileName:null,transcriptionId:null}})).success).toBe(true);
 });
 it.each([
  ['an uppercase dHash',{dhash:'0123456789ABCDEF'},'dhash'],['a short dHash',{dhash:'0123'},'dhash'],['a blank file name',{fileName:'   '},'fileName'],['a non-string file name',{fileName:42},'fileName'],
  ['a negative duration',{durationSeconds:-1},'durationSeconds'],['a duration over an hour',{durationSeconds:3601},'durationSeconds'],['a fractional duration',{durationSeconds:1.5},'durationSeconds'],
  ['a non-uuid transcriptionId',{transcriptionId:'abc'},'transcriptionId'],['a non-uuid uploadId',{uploadId:'abc'},'uploadId'],['a non-uuid materialId',{materialId:'abc'},'materialId'],['a non-boolean transcribed',{transcribed:'yes'},'transcribed'],
 ])('degrades %s to no info for that field, keeping the rest and the batch',(_label,bad,field)=>{
  const parsed=registerSchema.safeParse(batch({media:'image',mediaInfo:{uploadId:UUID,durationSeconds:5,...bad}}));
  expect(parsed.success).toBe(true);
  const info=parsed.success?parsed.data.messages[0]!.mediaInfo:undefined;
  expect(info?.[field as keyof typeof info]).toBeUndefined();
  if(field!=='uploadId')expect(info?.uploadId).toBe(UUID);
  if(field!=='durationSeconds')expect(info?.durationSeconds).toBe(5);
 });
 it('cuts a file name over 300 characters to 300 (within the DB check)',()=>{
  const info=registerSchema.parse(batch({media:'document',mediaInfo:{fileName:'a'.repeat(400)}})).messages[0]!.mediaInfo;
  expect(info?.fileName).toHaveLength(300);
 });
 it('drops a mediaInfo that is not an object, and one bad message does not reject the other 49',()=>{
  expect(registerSchema.parse(batch({media:'image',mediaInfo:'nope'})).messages[0]!.mediaInfo).toBeUndefined();
  const messages=Array.from({length:50},(_,i)=>({...message,externalId:`wa-${i}`,media:'audio',mediaInfo:i===7?{durationSeconds:99999,dhash:'x'}:{durationSeconds:3}}));
  expect(registerSchema.safeParse({accountId:'7',chat:{title:'H7'},messages}).success).toBe(true);
 });
});

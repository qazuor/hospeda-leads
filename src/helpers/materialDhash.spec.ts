import {describe,expect,it,vi} from 'vitest';
import {computeImageDhash,dhashForUpload,runDhashBackfill} from './materialDhash';

const item=(n:number)=>({versionId:`v${n}`,materialId:`m${n}`,fileName:`f${n}.jpg`,viewUrl:`https://r2.test/${n}`});
describe('computeImageDhash',()=>{
 it('returns the hash of a drawable image',async()=>{
  const hash=vi.fn(()=>({hash:'0123456789abcdef'}));
  expect(await computeImageDhash({source:'x',load:async()=>({} as never),hash})).toBe('0123456789abcdef');
 });
 it('returns null when the image cannot be loaded or drawn',async()=>{
  expect(await computeImageDhash({source:'x',load:async()=>{throw new Error('cors')},hash:()=>({hash:'0123456789abcdef'})})).toBeNull();
  expect(await computeImageDhash({source:'x',load:async()=>({} as never),hash:()=>null})).toBeNull();
 });
});
describe('dhashForUpload',()=>{
 it('skips files that are not images',async()=>{
  const compute=vi.fn(async()=>'0123456789abcdef');
  expect(await dhashForUpload({file:new File(['x'],'a.pdf',{type:'application/pdf'}),compute})).toBeNull();
  expect(compute).not.toHaveBeenCalled();
 });
 it('hashes images',async()=>{
  const compute=vi.fn(async()=>'0123456789abcdef');
  expect(await dhashForUpload({file:new File(['x'],'a.jpg',{type:'image/jpeg'}),compute})).toBe('0123456789abcdef');
 });
});
describe('runDhashBackfill',()=>{
 it('saves every hash and asks again until nothing is pending',async()=>{
  const pages=[{items:[item(1),item(2)],remaining:0},{items:[],remaining:0}];
  const save=vi.fn(async()=>({saved:true})),progress=vi.fn();
  const result=await runDhashBackfill({list:async()=>pages.shift()!,compute:async()=>'0123456789abcdef',save,onProgress:progress});
  expect(result).toEqual({saved:2,failed:0,skipped:0,remaining:0,stopped:false});
  expect(save).toHaveBeenCalledTimes(2);expect(progress).toHaveBeenLastCalledWith({done:1,total:2});
 });
 it('counts a version the server did not save as skipped, not saved nor failed, and does not list it again',async()=>{
  const list=vi.fn(async()=>({items:[item(1)],remaining:0}));
  const result=await runDhashBackfill({list,compute:async()=>'0123456789abcdef',save:async()=>({saved:false})});
  expect(result).toEqual({saved:0,failed:0,skipped:1,remaining:1,stopped:false});
  expect(list).toHaveBeenCalledTimes(2);
 });
 it('counts unreadable and unsaved versions as failed and does not retry them',async()=>{
  const list=vi.fn(async()=>({items:[item(1),item(2)],remaining:0}));
  const save=vi.fn(async({versionId}:{versionId:string})=>{if(versionId==='v2')throw new Error('boom');return {saved:true}});
  const result=await runDhashBackfill({list,compute:async({source})=>source==='https://r2.test/1'?null:'0123456789abcdef',save});
  expect(result).toEqual({saved:0,failed:2,skipped:0,remaining:2,stopped:false});
  expect(list).toHaveBeenCalledTimes(2);
 });
 it('stops when the admin cancels',async()=>{
  const controller=new AbortController();
  const result=await runDhashBackfill({signal:controller.signal,list:async()=>({items:[item(1),item(2)],remaining:5}),compute:async()=>{controller.abort();return '0123456789abcdef'},save:async()=>({saved:true})});
  expect(result.stopped).toBe(true);expect(result.saved).toBe(1);
 });
});

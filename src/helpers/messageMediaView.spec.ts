import {describe,expect,it,vi} from 'vitest';
import {messageMediaCopyUrl,MEDIA_VIEW_URL_SECONDS} from './messageMediaView';
import {CrmForbidden} from './crmPermissions';
import {WorkflowError} from './workflowHttp';
import type {R2Storage} from './r2';
import type {User} from './User';

const user={email:'s@example.test',role:'user'} as User;
const setup=(row:{accountId:string;objectKey:string}|null,forbidden=false)=>{
 const presignGet=vi.fn(async()=>'https://r2.example.test/signed?X-Amz-Signature=abc');
 const assertAccess=vi.fn(async()=>{if(forbidden)throw new CrmForbidden('No tenés acceso a este negocio.');});
 return {presignGet,assertAccess,run:()=>messageMediaCopyUrl({id:'0b4fd1c8-0a5e-4f2b-9d1e-7d4b8c6a1f20',user,load:async()=>row,assertAccess,storage:()=>({presignGet} as unknown as R2Storage)})};
};
describe('messageMediaCopyUrl',()=>{
 it('checks read access on the row business and signs a 5-minute GET of the stored key',async()=>{
  const t=setup({accountId:'7',objectKey:'message-media/7/x.jpg'});
  expect(await t.run()).toContain('signed');
  expect(t.assertAccess).toHaveBeenCalledWith('7',user);
  expect(t.presignGet).toHaveBeenCalledWith({key:'message-media/7/x.jpg',expiresIn:MEDIA_VIEW_URL_SECONDS,contentType:'image/jpeg',disposition:'inline'});
  expect(MEDIA_VIEW_URL_SECONDS).toBe(300);
 });
 it('is a 404 when there is no copy or the business is gone, without signing',async()=>{
  const t=setup(null);
  await expect(t.run()).rejects.toMatchObject({status:404});await expect(t.run()).rejects.toBeInstanceOf(WorkflowError);
  expect(t.presignGet).not.toHaveBeenCalled();
 });
 it('refuses a user without read access and never signs',async()=>{
  const t=setup({accountId:'7',objectKey:'message-media/7/x.jpg'},true);
  await expect(t.run()).rejects.toBeInstanceOf(CrmForbidden);expect(t.presignGet).not.toHaveBeenCalled();
 });
});

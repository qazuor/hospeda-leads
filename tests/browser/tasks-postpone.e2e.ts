import {randomUUID} from 'node:crypto';
import {test,expect} from '@playwright/test';
import {localDay} from '../../src/helpers/workDates';
import {ADMIN,createBusiness,login,post} from './support/spec111';

// Spec 111 «Mis tareas»: «Hecha» closes a task; «Posponer» needs a reason and moves it to another day.
test('a task can be marked done and another one postponed with a reason',async({page})=>{
 await login({page});
 const stamp=Date.now(),accountId=await createBusiness({page,nombre:'Tareas 111 '+stamp});
 for(const title of ['Hecha '+stamp,'Pospuesta '+stamp])await post({page,path:'work',body:{action:'task_save',accountId,title,dueDate:localDay(),assignees:[ADMIN.email],requestKey:randomUUID()}});
 await page.goto('/tasks');
 const done=page.locator('li,article').filter({hasText:'Hecha '+stamp}).first();
 await done.getByRole('button',{name:'Hecha',exact:true}).click();
 await expect(page.getByRole('main').getByText('Hecha '+stamp,{exact:true})).toBeHidden();
 const later=page.locator('li,article').filter({hasText:'Pospuesta '+stamp}).first();
 await later.getByRole('button',{name:'Posponer',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByRole('button',{name:'Posponer',exact:true})).toBeDisabled();
 await dialog.getByRole('button',{name:'No atendió',exact:true}).click();
 await dialog.getByRole('button',{name:/^Mañana/}).click();
 await dialog.getByRole('button',{name:'Posponer',exact:true}).click();
 await expect(dialog).toBeHidden();
});

import {describe,expect,it} from 'vitest';
import {buildMessageTemplateContext} from './messageTemplateContext';
import {defaultMessageVariableSettings,type MessageVariableDefinition} from './messageVariables';
import {renderMessageTemplate} from './renderMessageTemplate';
import {canRewordTemplate} from './templateRewording';

const conditions={verticals:[],businessType:null,dayPeriod:null,channel:null,contactName:null} as unknown as MessageVariableDefinition['alternatives'][number]['conditions'];
const variable=(key:string,texts:string[]):MessageVariableDefinition=>({key,label:key,description:'',source:{kind:'text',key:''},alternatives:texts.map((text,i)=>({id:`${key}-${i}`,text,conditions})),active:true});
const snapshot=(body:string,variables:MessageVariableDefinition[],subject:string|null=null)=>{
 const context=buildMessageTemplateContext({accountId:'5',name:'Hotel Sol',channel:'whatsapp',purpose:'first_contact'});
 renderMessageTemplate(body,context,variables);
 return {body,subject,context,variables,variantPicks:context.__chosenPicks};
};

describe('canRewordTemplate',()=>{
 it('is false when the template uses no phrase with alternatives, even though the picks cover the whole catalog',()=>{
  const plain=snapshot('Hola {{name}}',defaultMessageVariableSettings());
  expect(Object.keys(plain.variantPicks).length).toBeGreaterThan(0);
  expect(canRewordTemplate({snapshot:plain})).toBe(false);
 });
 it('is false when the phrase has a single alternative',()=>{
  expect(canRewordTemplate({snapshot:snapshot('{{cierre}}',[variable('cierre',['Saludos'])])})).toBe(false);
 });
 it('is true for a phrase with alternatives in the body, in the subject or nested',()=>{
  const cierre=variable('cierre',['Saludos','Abrazo']);
  expect(canRewordTemplate({snapshot:snapshot('{{cierre}}',[cierre])})).toBe(true);
  expect(canRewordTemplate({snapshot:snapshot('Hola',[cierre],'{{cierre}}')})).toBe(true);
  expect(canRewordTemplate({snapshot:snapshot('{{despedida}}',[variable('despedida',['Bueno, {{cierre}}']),cierre])})).toBe(true);
 });
 it('does not touch the snapshot and tolerates old or missing ones',()=>{
  const used=snapshot('{{cierre}}',[variable('cierre',['Saludos','Abrazo'])]),before=JSON.stringify(used);
  canRewordTemplate({snapshot:used});
  expect(JSON.stringify(used)).toBe(before);
  expect(canRewordTemplate({snapshot:null})).toBe(false);
  expect(canRewordTemplate({snapshot:{body:'{{cierre}}'}})).toBe(false);
 });
});

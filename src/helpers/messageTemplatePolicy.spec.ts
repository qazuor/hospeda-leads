import {describe,expect,it} from 'vitest';
import {templateCompatibility,businessComposerTemplates,composerDraftPurpose} from './messageTemplatePolicy';

describe('template vertical compatibility',()=>{
  const template={channel:'email',vertical:'Alojamiento'};
  it('matches canonical known singular, plural, accent and case variants',()=>{
    for(const vertical of ['Alojamientos','ALOJAMIENTO','Alojamíentos'])expect(templateCompatibility(template,{channel:'email',vertical})).toBeNull();
  });
  it('keeps ñ distinct from n',()=>{
    expect(templateCompatibility({...template,vertical:'Cabaña'},{channel:'email',vertical:'Cabana'})).toContain('Cabaña');
  });
  it('supports business lists, management singletons, and no known vertical',()=>{
    expect(templateCompatibility(template,{channel:'email',verticals:[]})).toBeNull();
    const management={...template,vertical:'Experiencias'};
    expect(templateCompatibility(management,{channel:'email',verticals:['Experiencias']})).toBeNull();
    expect(templateCompatibility(template,{channel:'email',verticals:['Experiencias']})).toContain('Alojamiento');
    expect(templateCompatibility(template,{channel:'email',verticals:['Experiencias','Alojamientos']})).toBeNull();
  });
});

describe('businessComposerTemplates (spec 111 smoke M5)',()=>{
 const t=(id:string,over:Record<string,unknown>={})=>({id,channel:'email',vertical:null as string|null,purpose:'resume',active:true,...over});
 const templates=[t('generic-care',{purpose:'care'}),t('generic-first',{purpose:'first_contact'}),t('generic-resume'),t('aloj',{vertical:'Alojamientos'}),t('gastro',{vertical:'Gastronomía'}),t('wa',{channel:'whatsapp'}),t('off',{active:false}),t('verify',{purpose:'verification'})];
 const allowed=['first_contact','resume','relationship','operations'];
 it('generic templates of an allowed purpose show although none has the status purpose',()=>{
  expect(businessComposerTemplates({templates,channel:'email',verticals:['Alojamiento'],purpose:'relationship',allowedPurposes:allowed}).map(x=>x.id)).toEqual(['aloj','generic-first','generic-resume']);
 });
 it('«Alojamientos» templates match an «Alojamiento» business and the status purpose goes first',()=>{
  expect(businessComposerTemplates({templates,channel:'email',verticals:[null,'Alojamiento'],purpose:'first_contact',allowedPurposes:allowed}).map(x=>x.id)).toEqual(['generic-first','aloj','generic-resume']);
 });
 it('a business without vertical sees every allowed template of the channel',()=>{
  expect(businessComposerTemplates({templates,channel:'email',verticals:[],purpose:null,allowedPurposes:allowed}).map(x=>x.id).sort()).toEqual(['aloj','gastro','generic-first','generic-resume']);
 });
 it('the draft takes the template purpose when allowed',()=>{
  expect(composerDraftPurpose({templatePurpose:'first_contact',fallback:'resume',allowedPurposes:allowed})).toBe('first_contact');
  expect(composerDraftPurpose({templatePurpose:'care',fallback:'resume',allowedPurposes:allowed})).toBe('resume');
  expect(composerDraftPurpose({templatePurpose:null,fallback:'resume',allowedPurposes:allowed})).toBe('resume');
 });
});

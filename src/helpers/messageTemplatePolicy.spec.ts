import {describe,expect,it} from 'vitest';
import {templateCompatibility,businessComposerTemplates,composerDraftPurpose,composerScopeLine,suggestedTemplateId} from './messageTemplatePolicy';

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

describe('composer scope line (smoke 2)',()=>{
  it('names the verticals and the excluded count without a contradictory profile note',()=>{
    expect(composerScopeLine({verticals:['Alojamiento','Alojamiento',null],excluded:16})).toBe('Modelos generales y de Alojamiento que corresponden al estado del negocio. 16 modelos de este canal no aparecen: son de otra vertical o para otro estado.');
    expect(composerScopeLine({verticals:['Alojamiento','Gastronomía'],excluded:1})).toBe('Modelos generales y de Alojamiento y Gastronomía que corresponden al estado del negocio. 1 modelo de este canal no aparece: es de otra vertical o para otro estado.');
    expect(composerScopeLine({verticals:[],excluded:0})).toBe('El negocio no tiene vertical: se muestran los modelos de todas las verticales que corresponden a su estado.');
    expect(composerScopeLine({verticals:['Alojamiento'],excluded:3})).not.toMatch(/Perfil/);
  });
});

describe('suggestedTemplateId',()=>{
 it('highlights the first template when it fits the purpose or has none',()=>{
  expect(suggestedTemplateId({templates:[{id:'1',purpose:'resume'},{id:'2'}],purpose:'resume'})).toBe('1');
  expect(suggestedTemplateId({templates:[{id:'2',purpose:null}],purpose:'resume'})).toBe('2');
 });
 it('highlights nothing when the first one is for another purpose or the list is empty',()=>{
  expect(suggestedTemplateId({templates:[{id:'1',purpose:'first_contact'}],purpose:'resume'})).toBeNull();
  expect(suggestedTemplateId({templates:[],purpose:'resume'})).toBeNull();
 });
});

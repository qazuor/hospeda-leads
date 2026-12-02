import {describe,it,expect} from 'vitest';
import {templateCompatibility,orderTemplatesBySpecificity} from './messageTemplatePolicy';

describe('message template segmentation',()=>{
  it.each(['email','whatsapp'])('allows Referente models through %s',channel=>{
    expect(templateCompatibility({channel,commercialProfile:'Referente'},{channel,commercialProfile:'Referente'})).toBeNull();
  });
  it('allows general models and unknown management values without relaxing known values',()=>{
    const scoped={channel:'whatsapp',vertical:'Gastronomía',commercialProfile:'Referente'};
    expect(templateCompatibility(scoped,{channel:'whatsapp'})).toBeNull();
    expect(templateCompatibility(scoped,{channel:'whatsapp',vertical:'Gastronomía'})).toBeNull();
    expect(templateCompatibility(scoped,{channel:'whatsapp',vertical:'Alojamientos'})).toContain('vertical');
    expect(templateCompatibility(scoped,{channel:'whatsapp',commercialProfile:'Consolidado'})).toContain('perfil');
    expect(templateCompatibility(scoped,{channel:'email'})).toContain('canal');
    expect(templateCompatibility({channel:'email'},{channel:'email',vertical:'Gastronomía',commercialProfile:'Referente'})).toBeNull();
  });
  it('treats blank scopes as unset and matches canonical vertical aliases',()=>{
    expect(templateCompatibility({channel:'email',vertical:' ',commercialProfile:' '},{channel:'email',vertical:'Alojamientos',commercialProfile:'Referente'})).toBeNull();
    expect(templateCompatibility({channel:'email',vertical:'Alojamiento'},{channel:'email',vertical:'Alojamientos'})).toBeNull();
  });
  it('ignores a legacy management type (spec 111) and lists specialized models first',()=>{
    // Arrange: a catalog row still carries the pre-111 scope; the business has no management.
    const legacy={channel:'email',managementType:'partner'};
    // Act + Assert
    expect(templateCompatibility(legacy,{channel:'email'})).toBeNull();
    expect(orderTemplatesBySpecificity([{vertical:null,commercialProfile:null,purpose:null},{vertical:null,commercialProfile:null,purpose:'resume'},{vertical:'Gastronomía',commercialProfile:'Referente',purpose:null}]).map(t=>t.vertical??t.purpose??'general')).toEqual(['Gastronomía','resume','general']);
  });
  it('filters templates when both selected and template purposes are set',()=>{
    expect(templateCompatibility({channel:'email',purpose:'first_contact'},{channel:'email',purpose:'resume'})).toContain('propósito');
    expect(templateCompatibility({channel:'email',purpose:'first_contact'},{channel:'email'})).toBeNull();
  });
});

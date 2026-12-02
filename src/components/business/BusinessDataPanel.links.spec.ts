import {describe,expect,it} from 'vitest';
import {businessLinks} from './BusinessDataPanel';

describe('businessLinks (spec 111 smoke B1, Instagram cosmetic)',()=>{
 it('lists only the links the business has, Instagram as @usuario, Mercado Libre and every «Otro link»',()=>{
  const links=businessLinks({account:{perfilInstagram:'https://www.instagram.com/hotelsol/',perfilMercadoLibre:'https://listado.mercadolibre.com.ar/x',sitioWeb:'hotelsol.com.ar',perfilFacebook:null,verificationUrls:'https://a.example\nhttps://b.example'}});
  expect(links.map(l=>[l.label,l.text])).toEqual([['Instagram','@hotelsol'],['Mercado Libre','https://listado.mercadolibre.com.ar/x'],['Sitio web','hotelsol.com.ar'],['Otro link','https://a.example'],['Otro link','https://b.example']]);
  expect(links.find(l=>l.label==='Sitio web')?.href).toBe('https://hotelsol.com.ar');
 });
});

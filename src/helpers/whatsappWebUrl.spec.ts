import {whatsappWebUrl} from './whatsappWebUrl';

describe('whatsappWebUrl',()=>{
 it('opens WhatsApp Web with the phone and text when the script is installed',()=>{
  // Arrange
  const url='https://wa.me/5493447400100?text=Hola%20%C3%B1and%C3%BA';
  // Act
  const result=whatsappWebUrl({url,scriptInstalled:true});
  // Assert
  const parsed=new URL(result);
  expect(parsed.origin+parsed.pathname).toBe('https://web.whatsapp.com/send');
  expect(parsed.searchParams.get('phone')).toBe('5493447400100');
  expect(parsed.searchParams.get('text')).toBe('Hola ñandú');
 });
 it('keeps wa.me without the script, so a phone opens the app',()=>{
  expect(whatsappWebUrl({url:'https://wa.me/5493447400100?text=Hola',scriptInstalled:false})).toBe('https://wa.me/5493447400100?text=Hola');
 });
 it('leaves other links and malformed values alone',()=>{
  expect(whatsappWebUrl({url:'https://www.instagram.com/direct/t/1',scriptInstalled:true})).toBe('https://www.instagram.com/direct/t/1');
  expect(whatsappWebUrl({url:'not a url',scriptInstalled:true})).toBe('not a url');
  expect(whatsappWebUrl({url:'https://wa.me/?text=Hola',scriptInstalled:true})).toBe('https://wa.me/?text=Hola');
 });
});

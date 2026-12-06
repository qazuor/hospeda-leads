import {describe,expect,it} from 'vitest';
import {historyActionLabel} from './history';

describe('historyActionLabel (spec 111 smoke N8)',()=>{
 it('names the journal actions the smoke found raw and never shows an unknown key',()=>{
  expect(historyActionLabel('account_classifications_changed')).toBe('Rubro o verticales actualizados');
  expect(historyActionLabel('draft_prepared')).toBe('Borrador de mensaje preparado');
  expect(historyActionLabel('whatsapp_opened_unconfirmed')).toBe('WhatsApp abierto (envío sin confirmar)');
  expect(historyActionLabel('hospeda_link_decided')).toBe('Vínculo con Hospeda decidido');
  expect(historyActionLabel('message_media_material')).toBe('Material de un mensaje');
  expect(historyActionLabel('some_retired_key')).toBe('Otro movimiento');
 });
});

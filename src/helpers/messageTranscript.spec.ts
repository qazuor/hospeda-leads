import {describe,expect,it} from 'vitest';
import {AUDIO_PLACEHOLDER} from './messageTranscript';

describe('AUDIO_PLACEHOLDER',()=>{
 it('matches only the fixed text of an untranscribed voice note',()=>{
  for(const text of ['[audio]','[audio 0:12]','[audio 12:05]','[audio 1:00:00]',' [audio 0:12] '])expect(AUDIO_PLACEHOLDER.test(text),text).toBe(true);
  for(const text of ['','[imagen]','Te mandé un [audio 0:12]','[audio 0:12] hola','[audio de Ana]'])expect(AUDIO_PLACEHOLDER.test(text),text).toBe(false);
 });
});

import {describe,expect,it} from 'vitest';
import {activityChannelForHow} from './registerCommunication';
import {communicationHows} from './businessStatus';

describe('activityChannelForHow (review: one channel value for Instagram)',()=>{
 it('stores Instagram on the social channel like every other Instagram activity and keeps the rest as they are',()=>{
  expect(communicationHows.map(how=>activityChannelForHow(how))).toEqual(['in_person','call','whatsapp','social','other']);
 });
});

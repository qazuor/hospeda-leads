import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {MessageMediaCard} from './MessageMediaCard';
import type {MessageMediaView} from '../endpoints/messageMediaMaterial.schema';

const media=(over:Partial<MessageMediaView>={}):MessageMediaView=>({id:'a',kind:'image',fileName:null,durationSeconds:null,transcribed:false,hasCopy:false,matchSource:'dhash',revision:'r1',material:{id:'m',title:'Flyer 2027',kind:'deliverable',archived:false,versionId:'v-1'},...over});
afterEach(cleanup);
describe('MessageMediaCard',()=>{
 it('shows the material title and an «Abrir material» link to the existing file route',()=>{
  render(<MessageMediaCard media={media()} admin={false}/>);
  expect(screen.getByText('Flyer 2027')).toBeTruthy();
  expect(screen.getByRole('link',{name:'Abrir material'}).getAttribute('href')).toBe('/_api/sales_materials/file?versionId=v-1&disposition=inline');
 });
 it('adds nothing without a material (the placeholder text stays) unless the host gives an action',()=>{
  const {container,rerender}=render(<MessageMediaCard media={media({material:null,matchSource:null})} admin/>);
  expect(container.innerHTML).toBe('');
  rerender(<MessageMediaCard media={media({material:null,matchSource:null})} admin><button>Elegir material</button></MessageMediaCard>);
  expect(screen.getByText('Sin material asociado')).toBeTruthy();expect(screen.getByRole('button',{name:'Elegir material'})).toBeTruthy();
 });
 it('never renders for audio or for no media',()=>{
  const {container,rerender}=render(<MessageMediaCard media={media({kind:'audio'})} admin/>);
  expect(container.innerHTML).toBe('');
  rerender(<MessageMediaCard media={null} admin/>);expect(container.innerHTML).toBe('');
 });
 it('says an archived material is archived and hides «Abrir» from sellers only',()=>{
  const archived=media({material:{id:'m',title:'Viejo',kind:'deliverable',archived:true,versionId:'v-1'}});
  const {rerender}=render(<MessageMediaCard media={archived} admin={false}/>);
  expect(screen.getByText(/Material archivado/)).toBeTruthy();expect(screen.queryByRole('link',{name:'Abrir material'})).toBeNull();
  rerender(<MessageMediaCard media={archived} admin/>);expect(screen.getByRole('link',{name:'Abrir material'})).toBeTruthy();
 });
});

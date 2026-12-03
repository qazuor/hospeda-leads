import {describe,expect,it} from 'vitest';
import {render,screen} from '@testing-library/react';
import {BusinessLastContactCell} from './BusinessLastContactCell';

describe('BusinessLastContactCell',()=>{
 it('shows the date and accessible age tone bar',()=>{
  const {container}=render(<BusinessLastContactCell value="2026-10-24"/>);
  expect(screen.getByText('24 de oct de 2026',{exact:true})).toBeTruthy();
  expect(container.querySelector('[aria-hidden="true"] [data-tone]')).toBeTruthy();
 });
 it('labels a late-evening contact with its Argentina day (smoke 3 M1)',()=>{
  // 2 Dec 23:10 ART is 3 Dec 02:10 UTC.
  render(<BusinessLastContactCell value={new Date('2026-12-03T02:10:00Z')} now={new Date('2026-12-03T02:30:00Z')}/>);
  expect(screen.getByText('2 de dic de 2026',{exact:true})).toBeTruthy();
 });
 it('keeps a 00:30 Argentina contact on that day (smoke 3 M1)',()=>{
  render(<BusinessLastContactCell value={new Date('2026-12-03T03:30:00Z')} now={new Date('2026-12-03T04:00:00Z')}/>);
  expect(screen.getByText('3 de dic de 2026',{exact:true})).toBeTruthy();
 });
});

import {render,screen} from '@testing-library/react';
import {vi} from 'vitest';
vi.mock('./Popover',()=>({Popover:({children}: {children:React.ReactNode})=><>{children}</>,PopoverTrigger:({children}: {children:React.ReactNode})=><>{children}</>,PopoverContent:({children}: {children:React.ReactNode})=><div>{children}</div>}));
import {MemoryRouter} from 'react-router-dom';
import {HelpLink} from './HelpLink';
import {HELP_HINTS} from '../content/helpHints';
import {MantineProvider} from '@mantine/core';

const wrap=(ui:React.ReactNode)=>render(<MantineProvider><MemoryRouter>{ui}</MemoryRouter></MantineProvider>);
describe('HelpLink',()=>{
 beforeEach(()=>{window.matchMedia=vi.fn().mockReturnValue({matches:false,media:'',onchange:null,addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:vi.fn()});});
 it('routes each contextual topic to its guide article anchor',()=>{
  wrap(<HelpLink topic="inbox"/>);
  expect(screen.getByRole('link',{name:'Cómo funciona'}).getAttribute('href')).toBe('/guide#inbox-overview');
 });
 it('falls back to the topic text when no placement hint is given',()=>{
  wrap(<HelpLink topic="businesses"/>);
  expect(screen.getByText(HELP_HINTS.businesses)).toBeTruthy();
 });
 it('shows different text per placement while keeping the same guide link',()=>{
  wrap(<><HelpLink topic="salesMaterial" hint="messageMaterial"/><HelpLink topic="filters" hint="pinnedViews"/></>);
  expect(screen.getByText(HELP_HINTS.messageMaterial)).toBeTruthy();
  expect(screen.getByText(HELP_HINTS.pinnedViews)).toBeTruthy();
  expect(HELP_HINTS.messageMaterial).not.toBe(HELP_HINTS.pinnedViews);
  expect(screen.getAllByRole('link',{name:'Ver en la guía'}).map(a=>a.getAttribute('href'))).toEqual(['/guide#sales-material','/guide#advanced-list']);
 });
 it('points every topic at an article of the guide (spec 111)',async()=>{
  const guide=(await import('../content/user-guide.json')).default;
  const ids=new Set(guide.flatMap(topic=>topic.articles.map(article=>article.id)));
  for(const topic of ['businesses','filters','tasks','inbox','myStats','analytics','history','archived','trash','templates','salesMaterial','settings','guide','inbound','userscript'] as const){wrap(<HelpLink topic={topic}/>);}
  expect(screen.getAllByRole('link',{name:'Cómo funciona'}).map(a=>a.getAttribute('href')!.replace('/guide#','')).filter(id=>!ids.has(id))).toEqual([]);
 });
 it('keeps one distinct, non-empty text per hint key',()=>{
  const texts=Object.values(HELP_HINTS);
  expect(texts.every(text=>text.trim().length>20)).toBe(true);
  expect(new Set(texts).size).toBe(texts.length);
 });
});

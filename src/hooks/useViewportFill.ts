import {useLayoutEffect} from 'react';
import {viewportFillHeight} from '../helpers/viewportFill';

/**
 * Document space that follows `element` up to the body: later siblings (with the parent's gap) plus each ancestor's bottom padding and border.
 * Measured from the content, not from the document height, so a short page never feeds back into the result.
 */
function trailingSpace(element:HTMLElement):number{
 let total=0;
 for(let node:HTMLElement|null=element;node&&node!==document.body;node=node.parentElement){
  const parent=node.parentElement;if(!parent)break;
  const style=getComputedStyle(parent),gap=parseFloat(style.rowGap)||0;
  for(let sibling=node.nextElementSibling;sibling;sibling=sibling.nextElementSibling){
   if(!(sibling instanceof HTMLElement))continue;
   const position=getComputedStyle(sibling).position;
   if(position==='fixed'||position==='absolute'||sibling.offsetHeight===0)continue;
   total+=sibling.offsetHeight+gap;
  }
  total+=(parseFloat(style.paddingBottom)||0)+(parseFloat(style.borderBottomWidth)||0);
 }
 return total;
}

/**
 * Smoke 2: keeps `--viewport-fill-height` on the element so it ends exactly at the viewport bottom, measured from its document offset
 * and the content that follows it. Re-measures on window resize and on any layout change of the page (header, filters, banners).
 * The window must be the scrolling element; the variable is removed when disabled.
 */
export function useViewportFill({element,enabled}:{element:HTMLElement|null;enabled:boolean}):void{
 useLayoutEffect(()=>{
  if(!element)return;
  if(!enabled){element.style.removeProperty('--viewport-fill-height');return;}
  let frame=0;
  const measure=()=>{
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    const top=element.getBoundingClientRect().top+window.scrollY;
    const height=viewportFillHeight({viewportHeight:window.innerHeight,top,after:trailingSpace(element)});
    if(element.style.getPropertyValue('--viewport-fill-height')!==height+'px')element.style.setProperty('--viewport-fill-height',height+'px');
   });
  };
  measure();
  // Anything above or below the element (header, filters, banners, bulk bar) moves it; the body alone misses changes while the page is shorter than the window.
  const observer=new ResizeObserver(measure);observer.observe(document.body);
  for(let node:Element|null=element;node&&node!==document.body;node=node.parentElement){
   for(const sibling of Array.from(node.parentElement?.children??[]))if(sibling!==node)observer.observe(sibling);
  }
  window.addEventListener('resize',measure);
  return()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',measure);element.style.removeProperty('--viewport-fill-height');};
 },[element,enabled]);
}

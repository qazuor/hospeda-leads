import type {Page} from '@playwright/test';

/**
 * Spec 111: «Mis negocios» opens in «Básico» and remembers «Avanzado» per user in localStorage. The legacy list suites cover the advanced
 * list (filters, views, columns), so they start there. Only an absent choice is filled in: a test that switches the mode keeps it.
 * Phones (< 768px) always get the basic list, whatever is stored.
 */
export async function useAdvancedList({page,userIds=Array.from({length:30},(_,i)=>i+1)}:{page:Page;userIds?:readonly number[]}):Promise<void> {
 await page.addInitScript(ids=>{try{for(const id of ids){const key='hospeda-business-list-mode:'+id;if(localStorage.getItem(key)===null)localStorage.setItem(key,'advanced');}}catch{/* Storage may be unavailable. */}},userIds);
}

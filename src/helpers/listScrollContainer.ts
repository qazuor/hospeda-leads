/**
 * Review of ac1001ca: from 768px the table scrolls inside its own container (`.resultsFrame .scroll`, height to the viewport bottom).
 * Below that, or before the height applies, the window scrolls. These helpers decide which one is the scroller, for the
 * «Cargar más» observer root and for saving and restoring the list position.
 */

/** Same breakpoint as the CSS that limits the table height (`business-list.module.css`). */
export const TABLE_SCROLL_MEDIA='(min-width: 768px)';

/** Whether the element scrolls by itself: its content overflows, or the ≥768px rule limits its height. */
export function isHeightLimited({element,wide}:{element:Pick<HTMLElement,'scrollHeight'|'clientHeight'>|null|undefined;wide:boolean}):boolean {
 if(!element)return false;
 return element.scrollHeight>element.clientHeight||wide;
}

/** The IntersectionObserver root: the container only when it is the scroller, otherwise null (the viewport). */
export function observerRoot<T extends Pick<HTMLElement,'scrollHeight'|'clientHeight'>>({element,wide}:{element:T|null|undefined;wide:boolean}):T|null {
 return element&&isHeightLimited({element,wide})?element:null;
}

/** Minimal rect for anchor picking. */
type Edges={top:number;bottom:number};

/**
 * The first row still visible in the scroller and its offset from the scroller's top edge (the viewport top, 0, for the window).
 * Undefined when no row is visible.
 */
export function pickAnchor<T>({anchors,rect,top}:{anchors:readonly T[];rect:(anchor:T)=>Edges;top:number}):{anchor:T;offset:number}|undefined {
 const anchor=anchors.find(item=>rect(item).bottom>top);
 return anchor===undefined?undefined:{anchor,offset:rect(anchor).top-top};
}

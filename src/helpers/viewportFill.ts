/** Smallest height the advanced-list table keeps on short viewports; below it the page scrolls instead. */
export const VIEWPORT_FILL_MIN_HEIGHT=240;

/**
 * Height that makes an element end exactly at the bottom of the viewport (smoke 2, advanced table).
 * `top` is the element's document offset and `after` the document height that follows it (page padding, controls, bulk bar).
 * Never returns less than `min`, so a short window falls back to page scrolling instead of a useless sliver.
 */
export function viewportFillHeight({viewportHeight,top,after,min=VIEWPORT_FILL_MIN_HEIGHT}:{viewportHeight:number;top:number;after:number;min?:number}):number{
 return Math.max(min,Math.floor(viewportHeight-top-Math.max(0,after)));
}

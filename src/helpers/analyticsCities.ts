/**
 * Options of the «Ciudad» filter of Estadísticas del equipo (smoke N18): the catalog cities plus every city the «Por ciudad» chart shows
 * (businesses can hold a city that is not in the catalog) and the selected one, without repeats, in Spanish order.
 */
export function analyticsCityOptions({catalog,chart,selected}:{catalog:readonly string[];chart:readonly string[];selected:string}):string[] {
 return [...new Set([...catalog,...chart,...(selected?[selected]:[])].map(name=>name.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
}

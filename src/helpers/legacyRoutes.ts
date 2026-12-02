/**
 * Spec 111 §Rutas del cliente (HU-17): where old bookmarks land now that managements, Hoy and Reactivación are gone.
 * Each function receives the old location and returns the new URL, or null when the location is not a legacy one.
 */

/** `/my-day`: Mis tareas; `view=calendar` is kept and `view=retomar` goes to the «Para retomar» chip of Mis negocios. */
export function myDayRedirect({ search }: { search: string }): string {
  const view = new URLSearchParams(search).get('view');
  if (view === 'retomar') return '/accounts?chip=retake';
  return view === 'calendar' ? '/tasks?view=calendar' : '/tasks';
}

/** `/?leadId=…` (old management deep link) goes to Mis negocios; any other query on `/` is not legacy. */
export function homeLegacyRedirect({ search }: { search: string }): string | null {
  return new URLSearchParams(search).has('leadId') ? '/accounts' : null;
}

/** Fixed legacy paths and their new destination. `/sales/:leadId` is matched by prefix. */
export const LEGACY_REDIRECTS: Readonly<Record<string, string>> = {
  '/opportunities': '/accounts',
  '/agenda': '/tasks?view=calendar',
  '/reactivation': '/accounts?chip=retake',
  '/library': '/sales-material',
  '/earnings': '/earnings/simulator',
};

/** Resolves any legacy location (used by the router and its tests); null for current routes. */
export function legacyRedirect({ pathname, search }: { pathname: string; search: string }): string | null {
  if (pathname === '/my-day') return myDayRedirect({ search });
  if (pathname === '/') return homeLegacyRedirect({ search });
  if (/^\/sales\/[^/]+$/.test(pathname)) return '/accounts';
  return LEGACY_REDIRECTS[pathname] ?? null;
}

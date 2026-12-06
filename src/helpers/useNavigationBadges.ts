import { useQuery } from '@tanstack/react-query';
import { getHome, type OutputType as HomeOutput } from '../endpoints/home_GET.schema';
import { getAdminReview } from '../endpoints/admin_review.schema';
import { getProfile } from '../endpoints/profile_GET.schema';
import { HOSPEDA_PENDING_QUERY_KEY, getHospedaPending } from '../endpoints/admin_hospeda_links.schema';
import type { NavigationBadge } from './appNavigation';
import { normalizeUserSex } from './userSex';

/** Query key of Inicio; the shell badges read the same cache entry. */
export const HOME_QUERY_KEY = ['home'] as const;
/** Query key of «Para revisar» (admin). */
export const ADMIN_REVIEW_QUERY_KEY = ['admin-review'] as const;

/**
 * Badge counts of the navigation (spec 111 §Navegación): Mis tareas = overdue + due today, Bandeja = businesses with unread replies,
 * Administración = pending «Para revisar» items plus Hospeda clients «Por vincular» (spec 113), Clientes de Hospeda = those clients.
 * Missing data counts as 0 (no badge).
 */
export function navigationBadgeCounts({ home, reviewCount, hospedaPending }: { home?: Pick<HomeOutput, 'stats' | 'shortcuts'> | null; reviewCount?: number | null; hospedaPending?: number | null }): Record<NavigationBadge, number> {
  return { tasks: (home?.stats.tasksToday ?? 0) + (home?.stats.tasksOverdue ?? 0), inbox: home?.shortcuts.replied ?? 0, review: (reviewCount ?? 0) + (hospedaPending ?? 0), hospeda: hospedaPending ?? 0 };
}

/** Text of a badge: nothing for 0, «99+» above 99. */
export const badgeText = ({ count }: { count: number }): string | null => count <= 0 ? null : count > 99 ? '99+' : String(count);

/** Role line of the sidebar footer and «Más»: «Admin», or «Vendedora»/«Vendedor» from `users.sex` (unknown → «Vendedor»). */
export const roleLabel = ({ role, sex }: { role: 'admin' | 'user'; sex?: string | null }): string => role === 'admin' ? 'Admin' : normalizeUserSex(sex) === 'femenino' ? 'Vendedora' : 'Vendedor';

/** Live badge counts for the shell; refreshes every two minutes and on focus. */
export function useNavigationBadges({ enabled, isAdmin }: { enabled: boolean; isAdmin: boolean }): Record<NavigationBadge, number> {
  const home = useQuery({ queryKey: HOME_QUERY_KEY, queryFn: ({ signal }) => getHome({ signal }), enabled, staleTime: 60_000, refetchInterval: 120_000 });
  const review = useQuery({ queryKey: ADMIN_REVIEW_QUERY_KEY, queryFn: ({ signal }) => getAdminReview({ signal }), enabled: enabled && isAdmin, staleTime: 60_000, refetchInterval: 120_000 });
  const hospeda = useQuery({ queryKey: HOSPEDA_PENDING_QUERY_KEY, queryFn: ({ signal }) => getHospedaPending({ signal }), enabled: enabled && isAdmin, staleTime: 60_000, refetchInterval: 120_000 });
  return navigationBadgeCounts({ home: home.data, reviewCount: review.data?.count, hospedaPending: hospeda.data?.count });
}

/** The signed-in user's `sex`, for {@link roleLabel}; shares the profile cache with the profile dialog. */
export function useProfileSex({ enabled }: { enabled: boolean }): string | null {
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile, enabled, staleTime: 300_000 });
  return profile.data?.profile.sex ?? null;
}

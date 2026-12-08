import React from 'react';
import { LIST_RETURN_STATE, listReturnPath } from '../helpers/listReturn';
import { Tooltip } from '@mantine/core';
import { ChevronUp, Code, Ellipsis, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, SunMoon, UserCircle } from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { APP_TITLE, adminEntry, adminNavigation, breadcrumbTrail, documentTitle, footerNavigation, isMorePath, isNavigationActive, mobileNavigation, sectionTitle, toolNavigation, workNavigation } from '../helpers/appNavigation';
import type { Breadcrumb, NavigationBadge } from '../helpers/appNavigation';
import { openCommandPalette } from '../helpers/commandPalette';
import { useAuth } from '../helpers/useAuth';
import { useThemeMode } from '../helpers/themeMode';
import { badgeText, roleLabel, useNavigationBadges, useProfileSex } from '../helpers/useNavigationBadges';
import { LiveModeSwitch } from './LiveModeSwitch';
import { ProfileDialog } from './ProfileDialog';
import { RouteLoading } from './RouteLoading';
import { UserscriptRequirement } from './UserscriptRequirement';
import { OnlineUsersIndicator } from './OnlineUsersIndicator';
import { useNoticeOpenMessages, usePushResync } from '../helpers/pushClient';
import { usePresenceHeartbeat } from '../helpers/usePresenceHeartbeat';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './DropdownMenu';
import styles from './AppLayout.module.css';

const PageCrumbContext = React.createContext<(label: string | null | undefined) => void>(() => undefined);
/** Sets or clears the optional trailing shell breadcrumb. */
export const usePageCrumb = (label: string | null | undefined): void => {
  const setLabel = React.useContext(PageCrumbContext);
  React.useEffect(() => { setLabel(label); return () => setLabel(undefined); }, [label, setLabel]);
};
const readPreference = (key: string, fallback: boolean) => { try { const value = localStorage.getItem(key); return value === null ? fallback : value === 'true'; } catch { return fallback; } };
const writePreference = (key: string, value: boolean) => { try { localStorage.setItem(key, String(value)); } catch { /* Storage may be unavailable. */ } };
type NavItem = { url: string; label: string; icon: typeof Search; badge?: NavigationBadge };

/** Shared authenticated application shell (spec 111 §Navegación): desktop sidebar, top bar with Ctrl+K, mobile bottom bar with «Más». */
export function AppLayout() {
  const location = useLocation();
  const { authState, logout, sessionExpired } = useAuth();
  const { mode, switchToLightMode, switchToDarkMode, switchToAutoMode } = useThemeMode();
  const authenticated = authState.type === 'authenticated';
  const isAdmin = authenticated && authState.user.role === 'admin';
  usePresenceHeartbeat(authenticated && !sessionExpired);
  usePushResync({ enabled: authenticated && !sessionExpired, userEmail: authenticated ? authState.user.email : null });
  useNoticeOpenMessages({ navigate: useNavigate() });
  const badges = useNavigationBadges({ enabled: authenticated && !sessionExpired, isAdmin });
  const sex = useProfileSex({ enabled: authenticated && !sessionExpired });
  const displayName = authenticated ? authState.user.displayName : '';
  const role = roleLabel({ role: isAdmin ? 'admin' : 'user', sex });
  const [collapsed, setCollapsed] = React.useState(() => readPreference('hospeda-sidebar-collapsed', false));
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [pageLabel, setPageLabel] = React.useState<string | null>();
  const adminLabel = isAdmin ? adminNavigation.find(item => isNavigationActive({ url: item.url, pathname: location.pathname, search: location.search }))?.label : undefined;
  // Smoke N19: a page crumb (business name, «Agregar negocio») is the most specific title.
  React.useEffect(() => { document.title = documentTitle({ section: pageLabel || adminLabel || sectionTitle({ pathname: location.pathname }) }); return () => { document.title = APP_TITLE; }; }, [location.pathname, adminLabel, pageLabel]);
  const toggleCollapsed = () => setCollapsed(value => { writePreference('hospeda-sidebar-collapsed', !value); return !value; });
  const isActive = (url: string) => isNavigationActive({ url, pathname: location.pathname, search: location.search });
  const trail = breadcrumbTrail({ pathname: location.pathname, search: location.search, isAdmin, pageLabel });
  const navLink = (item: NavItem) => {
    const Icon = item.icon, active = isActive(item.url), count = item.badge ? badgeText({ count: badges[item.badge] }) : null;
    const link = <Link key={item.url} to={item.url} className={`${styles.navItem} ${active ? styles.active : ''}`} aria-label={count ? `${item.label} (${count})` : item.label} aria-current={active ? 'page' : undefined}><Icon size={19} aria-hidden="true"/><span className={styles.itemText}>{item.label}</span>{count && <span className={styles.count} aria-hidden="true">{count}</span>}</Link>;
    return collapsed ? <Tooltip key={item.url} label={item.label} position="right">{link}</Tooltip> : link;
  };
  const userMenu = <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className={styles.me} aria-label={displayName ? `${displayName} · ${role}` : 'Mi perfil'}><span className={styles.avatar} aria-hidden="true">{(displayName || '?').slice(0, 1).toUpperCase()}</span><span className={styles.meText}><b>{displayName}</b><small>{role}</small></span><ChevronUp size={15} className={styles.meChevron} aria-hidden="true"/></button></DropdownMenuTrigger><DropdownMenuContent align="start"><DropdownMenuLabel>{displayName || 'Usuario'}</DropdownMenuLabel><DropdownMenuSeparator/><DropdownMenuItem onClick={() => setProfileOpen(true)}><UserCircle size={16}/>Mi perfil</DropdownMenuItem><DropdownMenuItem asChild><Link to="/userscript"><Code size={16}/>Script de WhatsApp</Link></DropdownMenuItem><DropdownMenuSeparator/><DropdownMenuItem onClick={switchToLightMode}><Sun size={16}/>Tema claro{mode === 'light' && <b>✓</b>}</DropdownMenuItem><DropdownMenuItem onClick={switchToDarkMode}><Moon size={16}/>Tema oscuro{mode === 'dark' && <b>✓</b>}</DropdownMenuItem><DropdownMenuItem onClick={switchToAutoMode}><SunMoon size={16}/>Usar tema del sistema{mode === 'auto' && <b>✓</b>}</DropdownMenuItem><DropdownMenuSeparator/><DropdownMenuItem onClick={() => logout()}><LogOut size={16}/>Cerrar sesión</DropdownMenuItem></DropdownMenuContent></DropdownMenu>;
  const searchButton = (mobile = false) => <button type="button" className={`${styles.searchButton} ${mobile ? styles.mobileSearch : ''}`} data-command-trigger aria-label="Abrir accesos rápidos" aria-keyshortcuts="Control+K Meta+K" onClick={() => openCommandPalette()}><Search size={18}/><span className={styles.searchText}>Buscar un negocio…</span><kbd className={styles.searchText}>{typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd></button>;
  const breadcrumbs = (items: Breadcrumb[]) => <nav className={styles.crumbs} aria-label="Ruta">{items.map((crumb, index) => <React.Fragment key={`${crumb.label}-${index}`}>{index > 0 && <span aria-hidden="true">›</span>}{index < items.length - 1 && crumb.url ? crumb.url === '/accounts' ? <Link to={listReturnPath()} state={LIST_RETURN_STATE}>{crumb.label}</Link> : <Link to={crumb.url}>{crumb.label}</Link> : <span aria-current={index === items.length - 1 ? 'page' : undefined}>{crumb.label}</span>}</React.Fragment>)}</nav>;
  const onlineIndicator = <OnlineUsersIndicator role={authenticated ? authState.user.role : null}/>;
  const moreActive = isMorePath({ pathname: location.pathname });
  return <PageCrumbContext.Provider value={setPageLabel}><div className={`${styles.app} ${collapsed ? styles.collapsed : ''}`}>
    <aside className={styles.sidebar}>
      <div className={styles.brandRow}><Link to="/" className={styles.brand}><img src="/hospeda-logo.jpg" alt="Hospeda"/><span className={styles.brandText}><strong>Hospeda CRM</strong></span></Link><button className={styles.collapseButton} type="button" aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'} aria-expanded={!collapsed} onClick={toggleCollapsed}>{collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}</button></div>
      <nav aria-label="Navegación principal" className={styles.sideNav}>
        {workNavigation.map(item => navLink(item))}{toolNavigation.map(item => navLink(item))}
        <div className={styles.spacer}/>
        {isAdmin && navLink(adminEntry)}{footerNavigation.map(item => navLink(item))}
      </nav>
      <div className={styles.sideFooter}>{userMenu}</div>
    </aside>
    <div className={styles.main}>
      <header className={styles.topbar}>{breadcrumbs(trail)}<div className={styles.topbarActions}>{searchButton()}<LiveModeSwitch/>{onlineIndicator}</div></header>
      <header className={styles.mobileTop}><Link to="/" className={styles.mobileBrand}><img src="/hospeda-logo.jpg" alt="Hospeda"/><strong>{adminLabel ?? sectionTitle({ pathname: location.pathname }) ?? trail.at(-1)?.label ?? APP_TITLE}</strong></Link>{searchButton(true)}<div className={styles.mobileActions}><LiveModeSwitch/>{onlineIndicator}</div></header>
      <div className={styles.page}><React.Suspense fallback={<RouteLoading/>}><Outlet/></React.Suspense></div><UserscriptRequirement/>
    </div>
    <nav className={styles.bottomNav} aria-label="Navegación inferior">
      {mobileNavigation.map(item => { const count = 'badge' in item ? badgeText({ count: badges[item.badge] }) : null; return <Link key={item.url} to={item.url} className={styles.bottomItem} aria-label={count ? `${item.label} (${count})` : item.label} aria-current={isActive(item.url) ? 'page' : undefined}><span className={styles.bottomIcon}><item.icon size={20} aria-hidden="true"/>{count && <span className={styles.bottomBadge} aria-hidden="true">{count}</span>}</span><span>{item.label}</span></Link>; })}
      <Link to="/more" className={styles.bottomItem} aria-label="Más" aria-current={moreActive ? 'page' : undefined}><span className={styles.bottomIcon}><Ellipsis size={20} aria-hidden="true"/></span><span>Más</span></Link>
    </nav>
    <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen}/>
  </div></PageCrumbContext.Provider>;
}

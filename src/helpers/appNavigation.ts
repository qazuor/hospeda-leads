import { Archive, BarChart3, CalendarDays, ChartNoAxesCombined, CircleDollarSign, CircleHelp, Copy, FolderOpen, History, House, Inbox, Link2, ListChecks, Mail, MessageSquareText, Settings, ShieldCheck, SlidersHorizontal, Store, Trash2, Upload } from 'lucide-react';
import { VOCAB } from '../content/vocabulary';

/**
 * Spec 111 (D22, §Navegación, §Rutas del cliente): one navigation model for the desktop sidebar, the mobile bottom bar, «Más», the
 * command palette and the breadcrumbs. Labels are the mockup's; managements no longer exist.
 */

/** Badge a destination can show in the sidebar and the bottom bar. */
export type NavigationBadge = 'tasks' | 'inbox' | 'review' | 'hospeda';

/** Daily work: the first four destinations of the sidebar. */
export const workNavigation = [
  { url: '/', label: 'Inicio', description: 'Tus números y lo que tenés para hoy', keywords: 'hoy home', icon: House },
  { url: '/accounts', label: VOCAB.myBusinesses, description: 'Los negocios a tu nombre', keywords: 'negocios cuentas clientes', icon: Store },
  { url: '/tasks', label: VOCAB.myTasks, description: 'Vencidas, de hoy y próximas', keywords: 'tareas agenda calendario pendientes', icon: ListChecks, badge: 'tasks' as NavigationBadge },
  { url: '/inbox', label: VOCAB.inbox, description: 'Conversaciones por negocio', keywords: 'mensajes conversaciones email whatsapp instagram', icon: Inbox, badge: 'inbox' as NavigationBadge },
] as const;
/** Team tools for every user: Material, Ganancias and Mis estadísticas. */
export const toolNavigation = [
  { url: '/sales-material', label: 'Material', description: 'Presentaciones, precios, videos y ejemplos para mandar', keywords: 'material de venta biblioteca documentos folletos', icon: FolderOpen },
  { url: '/earnings/simulator', label: 'Ganancias', description: 'Tus ganancias reales, el simulador y cómo funcionan', keywords: 'comisiones cobros ingresos simulador bono mis ganancias', icon: CircleDollarSign },
  { url: '/my-stats', label: 'Mis estadísticas', description: 'Tus contactos, ventas y tareas', keywords: 'mis números resultados actividad', icon: ChartNoAxesCombined },
] as const;
/** Bottom of the sidebar (and of «Más»): Ayuda and the user's Configuración. */
export const footerNavigation = [
  { url: '/guide', label: 'Ayuda', description: 'Guía de uso paso a paso', keywords: 'manual ayuda guía', icon: CircleHelp },
  { url: '/settings', label: 'Configuración', description: 'Tus datos, WhatsApp, avisos y tema', keywords: 'perfil mis datos avisos tema contraseña', icon: Settings },
] as const;
/** Admin entry point shown between Mis estadísticas and Ayuda. */
export const adminEntry = { url: '/admin', label: 'Administración', description: 'Para revisar y herramientas del equipo', keywords: 'admin revisar ventas pedidos', icon: ShieldCheck, badge: 'review' as NavigationBadge } as const;
/** Admin tools reached from Administración (also searchable in the palette and named in the breadcrumbs). */
export const adminNavigation = [
  adminEntry,
  { url: '/admin/settings', label: 'Ajustes del CRM', description: 'Usuarios y catálogos del CRM', keywords: 'usuarios ciudades rubros tipos catálogos', icon: SlidersHorizontal },
  { url: '/archived', label: 'Negocios archivados', description: 'Negocios fuera del listado activo', keywords: 'archivo', icon: Archive },
  { url: '/accounts?adminTool=import', label: 'Importar negocios', description: 'Cargar negocios desde un CSV', keywords: 'csv importar', icon: Upload },
  { url: '/accounts?adminTool=duplicates', label: 'Duplicados', description: 'Buscar negocios repetidos', keywords: 'duplicados fusionar', icon: Copy },
  { url: '/analytics', label: 'Estadísticas del equipo', description: 'Resultados por vendedor', keywords: 'estadísticas equipo', icon: BarChart3 },
  { url: '/history', label: 'Historial del equipo', description: 'Cambios registrados por el equipo', keywords: 'historial cambios', icon: History },
  { url: '/templates', label: 'Plantillas de mensajes', description: 'Plantillas de WhatsApp, email e Instagram', keywords: 'plantillas mensajes modelo', icon: MessageSquareText },
  { url: '/trash', label: 'Papelera', description: 'Negocios borrados y recuperación', keywords: 'papelera borrados', icon: Trash2 },
  { url: '/inbound', label: 'Mensajes sin asociar', description: 'Asociar mensajes recibidos a un negocio', keywords: 'entrantes sin asociar', icon: Mail },
  { url: '/admin/hospeda', label: 'Clientes de Hospeda', description: 'Vincular clientes de Hospeda con negocios y atribuir ventas', keywords: 'hospeda vincular prueba suscripción atribución', icon: Link2, badge: 'hospeda' as NavigationBadge },
] as const;
/** Main destinations shared with the command palette. */
export const mainNavigation = [...workNavigation, ...toolNavigation, ...footerNavigation] as const;
/** Mobile bottom bar (M1–M12): Inicio, Negocios, Tareas, Bandeja; «Más» is added by the shell. */
export const mobileNavigation = [
  { url: '/', label: 'Inicio', icon: House },
  { url: '/accounts', label: VOCAB.businesses, icon: Store },
  { url: '/tasks', label: 'Tareas', icon: ListChecks, badge: 'tasks' as NavigationBadge },
  { url: '/inbox', label: VOCAB.inbox, icon: Inbox, badge: 'inbox' as NavigationBadge },
] as const;
/** One destination of «Más». */
export type MoreItem = { url: string; label: string; icon: typeof House; badge?: NavigationBadge };
/** «Más» (M12): Material, Ganancias, Mis estadísticas, Ayuda, Configuración and, for admins, Administración. */
export const moreNavigation = ({ isAdmin }: { isAdmin: boolean }): MoreItem[] => [...toolNavigation, ...footerNavigation, ...(isAdmin ? [adminEntry] : [])];
/** Paths that live behind «Más» on mobile: the tab stays highlighted while one is open. */
export const isMorePath = ({ pathname }: { pathname: string }): boolean => pathname === '/more' || pathname === '/userscript' || pathname.startsWith('/earnings/') || pathname.startsWith('/admin') || ['/sales-material', '/my-stats', '/guide', '/settings', '/archived', '/analytics', '/history', '/templates', '/trash', '/inbound'].includes(pathname);

/** Views of Mis tareas. */
export const taskViews = [
  { view: 'list', label: 'Lista', url: '/tasks', description: 'Vencidas, de hoy, de esta semana y más adelante', keywords: 'tareas pendientes', icon: ListChecks },
  { view: 'calendar', label: 'Calendario', url: '/tasks?view=calendar', description: 'Tus tareas del mes', keywords: 'agenda calendario', icon: CalendarDays },
] as const;
/** A Mis tareas view. */
export type TaskView = typeof taskViews[number]['view'];
/** Reads ?view= of Mis tareas; unknown values fall back to Lista. */
export const parseTaskView = ({ value }: { value: string | null }): TaskView => taskViews.find(item => item.view === value)?.view ?? 'list';

/** True when `url` is the current location (a query URL matches exactly; `/` only matches itself; other paths match their subpaths). */
export function isNavigationActive({ url, pathname, search }: { url: string; pathname: string; search: string }): boolean {
  if (url.includes('?')) return pathname + search === url;
  if (url === '/') return pathname === '/';
  if (url === '/earnings/simulator') return pathname.startsWith('/earnings/');
  if (url === '/accounts' && new URLSearchParams(search).has('adminTool')) return false;
  if (url === '/admin') return pathname === '/admin';
  return pathname === url || pathname.startsWith(url + '/');
}

/** Header label for a primary section, or null outside them. */
export const sectionTitle = ({ pathname }: { pathname: string }): string | null => pathname === '/more' ? 'Más' : [...mainNavigation, adminEntry].find(item => isNavigationActive({ url: item.url, pathname, search: '' }))?.label ?? null;
/** Product name used as the browser tab title outside a section. */
export const APP_TITLE = 'Hospeda CRM';
/** Browser tab title for a section. */
export const documentTitle = ({ section }: { section: string | null | undefined }): string => section ? `${section} · ${APP_TITLE}` : APP_TITLE;
/** Breadcrumb entry. */
export type Breadcrumb = { label: string; url?: string };
/** Builds the shell breadcrumb trail from the current route and optional loaded page label. */
export function breadcrumbTrail({ pathname, search, isAdmin, pageLabel }: { pathname: string; search: string; isAdmin: boolean; pageLabel?: string | null }): Breadcrumb[] {
  const adminTool = isAdmin ? adminNavigation.find(item => item.url !== '/admin' && isNavigationActive({ url: item.url, pathname, search })) : undefined;
  if (adminTool) return [{ label: adminEntry.label, url: adminEntry.url }, { label: adminTool.label }];
  if (pathname === '/userscript') return [{ label: 'Configuración', url: '/settings' }, { label: 'Script de WhatsApp' }];
  if (pathname === '/accounts/new') return [{ label: VOCAB.myBusinesses, url: '/accounts' }, { label: VOCAB.addBusiness }];
  // Smoke 2: an admin opens other people's businesses, so her crumb says «Negocios», not «Mis negocios».
  if (pathname.startsWith('/accounts/')) return [{ label: isAdmin ? VOCAB.businesses : VOCAB.myBusinesses, url: '/accounts' }, { label: pageLabel || 'Ficha' }];
  const section = sectionTitle({ pathname });
  return section ? [{ label: section }] : [{ label: pageLabel || APP_TITLE }];
}

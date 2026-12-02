import {useQuery} from '@tanstack/react-query';
import {useDebounce} from '../helpers/useDebounce';
import {searchCrm} from '../endpoints/search.schema';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Spotlight, useSpotlight } from '@mantine/spotlight';
import { Building2, BookOpen, CalendarPlus, Copy, MessageCircle, Moon, Plus, Search, Sun, SunMoon, Upload, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useThemeMode } from '../helpers/themeMode';
import { fuzzySearchScore, normalizeSearchText } from '../helpers/searchText';
import { adminNavigation, mainNavigation, taskViews } from '../helpers/appNavigation';
import { commandPalette, commandStore, openCommandPalette, restoreCommandFocus } from '../helpers/commandPalette';
import { CrmButton } from './ui/CrmButton';
import { BusinessStatusChip } from './BusinessStatusChip';
import { businessCommandItem, businessGroupLabel, orderCommandGroups, type BusinessCommandItem } from '../helpers/commandPaletteItems';
import styles from './AppCommandPalette.module.css';
import {LAYERS} from '../helpers/layers';
type GuideTopics=typeof import('../content/user-guide.json');

type CommandAction={id:string;label:string;description:string;icon:LucideIcon;run:()=>void;business?:BusinessCommandItem};

export function AppCommandPalette() {
  const { authState } = useAuth();
  const authenticated = authState.type === 'authenticated';
  const isAdmin = authenticated && authState.user.role === 'admin';
  const navigate = useNavigate();
  const { switchToLightMode, switchToDarkMode, switchToAutoMode } = useThemeMode();
  const { opened, selected } = useSpotlight(commandStore);
  const [query, setQuery] = useState('');
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);

  useEffect(() => {
    if (!authenticated) { commandPalette.close(); return; }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey
        || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (commandStore.getState().opened) { event.preventDefault(); return; }
      if (event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'))) return;
      event.preventDefault();
      openCommandPalette();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [authenticated]);

  useEffect(() => {
    if (!opened) return;
    // Mobile keyboards may resize the visual viewport without changing 100dvh.
    const update = () => setViewportHeight(window.visualViewport?.height ?? window.innerHeight);
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) return;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector('[data-command-option][data-selected]')?.scrollIntoView({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [opened, selected, query, viewportHeight]);

  const debounced=useDebounce(query.trim(),250);
  const content=useQuery({queryKey:['crm-search',authenticated?authState.user.id:null,authenticated?authState.user.role:null,debounced],queryFn:({signal})=>searchCrm(debounced,signal),enabled:authenticated&&opened&&debounced.length>=2&&debounced.length<=200,staleTime:0,gcTime:0});
  const guideTopics=useQuery<GuideTopics>({queryKey:['user-guide-topics'],queryFn:()=>import('../content/user-guide.json').then(m=>m.default),enabled:opened&&query.trim().length>=2,staleTime:Infinity});
  const contentCurrent=debounced===query.trim()&&query.trim().length>=2;
  const contentIdentity=contentCurrent?(content.data?.businesses??[]).map(result=>result.id).join(','):'';
  useEffect(()=>{if(opened)commandStore.updateState(state=>({...state,selected:-1}));},[contentIdentity,opened]);
  if (!authenticated) return null;
  const destinations = [
    ...mainNavigation,
    ...taskViews.filter(item => item.view !== 'list').map(({ url, label, description, keywords, icon }) => ({ url, label: 'Mis tareas · ' + label, description, keywords, icon })),
    ...(isAdmin ? adminNavigation : []),
  ];
  const go = (url: string) => {
    // Recheck at execution time as well as opening time.
    if (!document.querySelector('[data-unsaved="true"]')) navigate(url);
  };
  const matches = (action: { label: string; description: string; keywords?: string }) =>
    normalizeSearchText(`${action.label} ${action.description} ${action.keywords ?? ''}`).includes(normalizeSearchText(query));
  const navigationGroups: { label: string; actions: (CommandAction & { keywords?: string })[] }[] = [
    { label: 'Secciones y acciones', actions: [
      ...destinations.map(item => ({ ...item, id: item.url, run: () => go(item.url) })),
      { id: 'new-task', label: 'Nueva tarea', description: 'Anotá algo para hacer en un día', keywords: 'crear tarea agendar', icon: CalendarPlus, run: () => go('/tasks?new=1') },
      { id: 'new-business', label: 'Agregar negocio', description: 'Primero buscamos si ya está cargado', keywords: 'crear nuevo negocio alta', icon: Plus, run: () => go('/accounts/new') },
      { id: 'light', label: 'Tema claro', description: 'Usar colores claros', icon: Sun, run: switchToLightMode },
      { id: 'dark', label: 'Tema oscuro', description: 'Usar colores oscuros', icon: Moon, run: switchToDarkMode },
      { id: 'auto', label: 'Usar tema del sistema', description: 'Seguir la preferencia del dispositivo', icon: SunMoon, run: switchToAutoMode },
      { id: 'userscript', label: 'User script de WhatsApp', description: 'Instalar el script y crear tu token', icon: MessageCircle, run: () => go('/userscript') },
      ...(isAdmin ? [
        { id: 'import', label: 'Importar CSV', description: 'Abrir revisión de importación de negocios', icon: Upload, run: () => go('/accounts?adminTool=import') },
        { id: 'duplicates', label: 'Buscar duplicados', description: 'Abrir revisión de coincidencias', icon: Copy, run: () => go('/accounts?adminTool=duplicates') },
      ] : []),
    ] },
  ].map(group => ({ ...group, actions: group.actions.filter(matches) }));
  // Hidden keywords never suppress guide results: only a visible label/description match counts.
  const navigationMatch=navigationGroups.some(group=>group.actions.some(action=>normalizeSearchText(`${action.label} ${action.description}`).includes(normalizeSearchText(query))));
  const helpActions=query.trim().length>=2&&!navigationMatch?(guideTopics.data??[]).flatMap(topic=>topic.articles.flatMap(article=>{
    const text=[topic.title,article.title,article.when,...article.steps,article.result,...article.example,...article.notes].join(' ');
    const score=fuzzySearchScore(query,text);
    return score===null?[]:[{id:`help:${topic.id}:${article.id}`,label:article.title,description:`${topic.title} · ${article.when}`,icon:BookOpen,score,run:()=>go(`/guide?topic=${topic.id}&article=${article.id}`)}];
  })).sort((a,b)=>a.score-b.score):[];
  const businessActions:CommandAction[]=contentCurrent?(content.data?.businesses??[]).map(result=>{const business=businessCommandItem({business:result});
    return {id:business.id,label:`${business.label} ${business.code}`,description:[business.place,business.taskSummary].filter(Boolean).join(' · '),icon:Building2,business,run:()=>go(business.url)};}):[];
  const groups=orderCommandGroups<{label:string;actions:CommandAction[]}>({businesses:{label:businessGroupLabel({admin:isAdmin}),actions:businessActions},sections:navigationGroups[0]!,help:{label:'Ayuda',actions:helpActions}});
  const hasResults = groups.some(group => group.actions.length > 0);
  const selectedAction = groups.flatMap(group => group.actions)[selected];

  return <Spotlight.Root store={commandStore} shortcut={null} query={query} onQueryChange={setQuery}
    title="Accesos rápidos" zIndex={LAYERS.commandPalette} size={640} yOffset={16} scrollable withOverlay
    overlayProps={{ backgroundOpacity: 0.62, blur: 2, className: 'crm-dialog-overlay' }}
    maxHeight={Math.max(100, Math.min(420, viewportHeight - 210))} trapFocus returnFocus
    styles={{ content: { maxHeight: viewportHeight - 32 } }}
    onSpotlightClose={restoreCommandFocus}
    classNames={{ content: styles.content, header: styles.header, title: styles.title, body: styles.body, search: styles.search,
      action: styles.action, actionDescription: styles.description, actionsList: styles.list }}>
    <CrmButton className={styles.close} variant="subtle" aria-label="Cerrar accesos rápidos" onClick={commandPalette.close}><X size={20} aria-hidden="true" /></CrmButton>
    <Spotlight.Search maxLength={200} aria-label="Buscar opciones" placeholder="Buscá un negocio, una sección o una ayuda…" data-autofocus
      leftSection={<Search size={20} aria-hidden="true" />} />
    {query.trim().length>=2&&(!contentCurrent||content.isFetching)&&<p className={styles.feedback} role="status">Buscando en el CRM…</p>}
    {contentCurrent&&content.error&&<p className={styles.feedback} role="alert">No pude buscar en el CRM. <CrmButton variant="subtle" onClick={()=>content.refetch()}>Reintentar</CrmButton></p>}
    {hasResults ? <Spotlight.ActionsList h={Math.max(60, Math.min(420, viewportHeight - 230))}>{groups.map(group => group.actions.length > 0 &&
      <Spotlight.ActionsGroup key={group.label} role="group" aria-label={group.label} label={group.label}>{group.actions.map(action =>
        action.business
          ? <Spotlight.Action key={action.id} id={action.id} aria-label={`${action.label}. ${action.description}`}
            data-command-option data-selected={selectedAction?.id === action.id || undefined} onClick={action.run}>
            <span className={styles.business}><Building2 size={20} aria-hidden="true" className={styles.businessIcon} />
              <span className={styles.businessMain}><span><b>{action.business.label}</b> <span className={styles.businessCode}>{action.business.code}</span></span>
                <span className={styles.description}>{action.description}</span></span>
              <BusinessStatusChip status={action.business.status} /></span>
          </Spotlight.Action>
          : <Spotlight.Action key={action.id} id={action.id} label={action.label} description={action.description}
          data-command-option data-selected={selectedAction?.id === action.id || undefined}
          leftSection={<action.icon size={20} aria-hidden="true" />} onClick={action.run} />
      )}</Spotlight.ActionsGroup>)}</Spotlight.ActionsList> : <Spotlight.Empty>{query.trim().length<2?'Primero tus negocios, después secciones y ayuda. Escribí al menos 2 letras.':content.isFetching?'Buscando…':'No encontramos nada con eso. Probá con el nombre, el código (H…) o el teléfono.'}</Spotlight.Empty>}
    <Spotlight.Footer>↑↓ moverse · Enter abrir · Esc cerrar</Spotlight.Footer>
    <span className={styles.announcement} role="status" aria-label="Opción seleccionada" aria-live="polite">{selectedAction ? `Opción seleccionada: ${selectedAction.label}` : ''}</span>
  </Spotlight.Root>;
}

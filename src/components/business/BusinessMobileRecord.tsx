import React from 'react';
import { LIST_RETURN_STATE, listReturnPath } from '../../helpers/listReturn';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { VOCAB } from '../../content/vocabulary';
import { BusinessStatusMenu } from './BusinessStatusMenu';
import { BusinessTimeline } from './BusinessTimeline';
import { BusinessDataPanel, ResponsibleCard } from './BusinessDataPanel';
import { BusinessTasksPanel } from './BusinessTasksPanel';
import { ChannelButtons, NextTask, RecordActionsMenu, RecordBanners, RecordFlags, RecordPrimaryActions } from './BusinessRecordParts';
import type { RecordModel } from './BusinessRecord';
import styles from './BusinessMobile.module.css';

/** Pixels the content scrolls before the header collapses (spec 111 §Ficha, Celular M4 → M4b). */
export const COLLAPSE_AFTER_PX = 48;
type Tab = 'historia' | 'datos' | 'tareas';

/**
 * Watches `sentinel` (placed `COLLAPSE_AFTER_PX` below the top of the full header) against the line where the fixed compact header starts:
 * once it passes above that line the header is collapsed. IntersectionObserver only; without it (old browsers, tests) the record stays in
 * its full version, which is fully usable.
 */
export function useCollapsedHeader({ sentinel, compact }: { sentinel: React.RefObject<HTMLElement | null>; compact: React.RefObject<HTMLElement | null> }): boolean {
  const [collapsed, setCollapsed] = React.useState(false);
  React.useEffect(() => {
    const target = sentinel.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver | null = null;
    const observe = () => {
      observer?.disconnect();
      const top = Math.max(0, Math.round(compact.current?.getBoundingClientRect().top ?? 0));
      observer = new IntersectionObserver(([entry]) => { if (entry) setCollapsed(!entry.isIntersecting && entry.boundingClientRect.top < top + 1); }, { rootMargin: `-${top}px 0px 0px 0px`, threshold: 0 });
      observer.observe(target);
    };
    observe();
    window.addEventListener('resize', observe);
    return () => { observer?.disconnect(); window.removeEventListener('resize', observe); };
  }, [sentinel, compact]);
  return collapsed;
}

/**
 * Phone record (M4 → M4b, owner decision). It opens like M4: big header, status chip, labelled channel buttons, «Registrar comunicación» +
 * «Nota», the next-task card and the tabs. After 48 px of scroll a compact header (name, code and status in one row, icon-only channels,
 * thin «Hoy: …» strip) is shown fixed under the app bar and the tabs stick right below it, so only the tab content scrolls; «Registrar
 * comunicación» + «Nota» move to a bar fixed above the bottom navigation. Both fixed layers are always rendered (hidden while not collapsed)
 * and the bottom space is always reserved, so nothing jumps; the fade respects prefers-reduced-motion. Scrolling back up restores M4.
 */
export function BusinessMobileRecord({ model }: { model: RecordModel }) {
  const { detail, admin, today } = model;
  const { account } = detail;
  const [tab, setTab] = React.useState<Tab>('historia');
  const sentinel = React.useRef<HTMLSpanElement>(null), compact = React.useRef<HTMLDivElement>(null), tabs = React.useRef<HTMLDivElement>(null);
  const collapsed = useCollapsedHeader({ sentinel, compact });
  const [compactHeight, setCompactHeight] = React.useState(0);
  React.useLayoutEffect(() => {
    const node = compact.current; if (!node) return;
    const measure = () => setCompactHeight(node.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure); observer.observe(node); return () => observer.disconnect();
  }, []);
  const id = String(account.id), business = { id, code: account.code, name: account.nombre };
  const own = detail.canModify;
  const pendingCount = detail.nextTasks.length;
  const showTab = (next: Tab) => setTab(next);
  const line = [account.ciudad, model.person].filter(Boolean).join(' · ');
  const status = <BusinessStatusMenu target={{ ...business, status: account.status }} admin={admin} readOnly={!own} users={detail.users} responsibleEmail={account.assignedUserEmail}/>;
  return <div className={styles.root} data-collapsed={collapsed || undefined} style={{ ['--compact-h' as string]: `${compactHeight}px` }}>
    <header className={styles.full}>
      <span ref={sentinel} className={styles.sentinel} style={{ top: 48 }} aria-hidden="true"/>
      <div className={styles.top}>
        <Link to={listReturnPath()} state={LIST_RETURN_STATE} className={styles.back} aria-label={`Volver a ${admin ? VOCAB.businesses : VOCAB.myBusinesses}`}><ChevronLeft size={22} aria-hidden="true"/></Link>
        <div className={styles.titleBox}><h1>{account.nombre} <span className={styles.code}>{account.code}</span></h1>{line && <p>{line}</p>}</div>
        <RecordActionsMenu actions={model.menu} archived={!!account.archivedAt}/>
      </div>
      <div className={styles.flags}>{status}<RecordFlags account={account}/></div>
      {!model.archivedReadOnly && !model.foreign && <><div className={styles.channels}><ChannelButtons state={model.channelState} add={model.channelAdd} onAdd={model.addChannel} onChannel={model.openChannel}/></div>
      <div className={styles.primary}><RecordPrimaryActions shortNote registerReason={model.registerReason} noteReason={model.noteReason} onRegister={model.openRegister} onNote={model.openNote}/></div></>}
      <RecordBanners detail={detail} dncSince={model.dncSince} mergedFromCode={model.mergedFromCode}/>
      <NextTask variant="card" tasks={detail.nextTasks} today={today} onDone={model.completeTask} onMore={() => showTab('tareas')} doneBusy={model.completing} doneReason={own ? '' : model.registerReason}/>
    </header>
    <div ref={compact} className={styles.compact} aria-hidden={!collapsed} inert={!collapsed || undefined}>
      <div className={styles.compactTop}>
        <Link to={listReturnPath()} state={LIST_RETURN_STATE} className={styles.back} aria-label={`Volver a ${admin ? VOCAB.businesses : VOCAB.myBusinesses}`}><ChevronLeft size={20} aria-hidden="true"/></Link>
        <div className={styles.titleBox}><b>{account.nombre}</b> <span className={styles.code}>{account.code}</span>{line && <p>{line}</p>}</div>
        {status}
      </div>
      {!model.archivedReadOnly && !model.foreign && <div className={styles.iconRow}><ChannelButtons variant="icon" state={model.channelState} add={model.channelAdd} onAdd={model.addChannel} onChannel={model.openChannel}/></div>}
      <NextTask variant="strip" tasks={detail.nextTasks} today={today} onDone={model.completeTask} onMore={() => showTab('tareas')} doneBusy={model.completing} doneReason={own ? '' : model.registerReason}/>
    </div>
    <div ref={tabs} className={styles.tabs} role="tablist" aria-label="Secciones del negocio">
      {([['historia', 'Historia'], ['datos', 'Datos'], ['tareas', pendingCount ? `Tareas (${pendingCount})` : 'Tareas']] as const).map(([value, label]) =>
        <button key={value} type="button" role="tab" aria-selected={tab === value} className={styles.tab} onClick={() => showTab(value)}>{label}</button>)}
    </div>
    <div className={styles.content} role="tabpanel">
      {tab === 'historia' && <BusinessTimeline compact accountId={id} onLoaded={model.onTimelineLoaded} canWrite={own && (admin || (!account.doNotContact && !account.archivedAt))}/>}
      {tab === 'datos' && <><BusinessDataPanel compact detail={detail} actions={{ onEditAccount: model.editAccount, onEditContact: model.editContact, onVerify: model.verify, verifying: model.verifying }}/><ResponsibleCard compact detail={detail} onChange={model.menu.onChangeResponsible}/></>}
      {tab === 'tareas' && <BusinessTasksPanel compact accountId={id} admin={admin} canCreate={own} onNewTask={model.openNewTask} onPostpone={model.openPostponeWork}/>}
    </div>
    <div className={styles.bar} aria-hidden={!collapsed} inert={!collapsed || undefined}>
      <RecordPrimaryActions shortNote registerReason={model.registerReason} noteReason={model.noteReason} onRegister={model.openRegister} onNote={model.openNote}/>
    </div>
  </div>;
}

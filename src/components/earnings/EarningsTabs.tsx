import { NavLink } from 'react-router-dom';
import layout from '../ui/CrmLayout.module.css';
import styles from './EarningsTabs.module.css';

/** The tabs of Ganancias (spec 111 D19): the simulator and the guide of spec 110, and «Mis ganancias» (spec 113, real earnings). */
export const EARNINGS_TABS = [{ to: '/earnings/simulator', label: 'Simulador' }, { to: '/earnings/guide', label: 'Cómo funciona' }, { to: '/earnings/mine', label: 'Mis ganancias' }] as const;

/** Header of Ganancias with its tabs; each page keeps its own explanation below. */
export function EarningsTabs({ description }: { description: string }) {
  return <header className={`${layout.pageHeading} ${styles.head}`}>
    <div><h1>Ganancias</h1><p>Lo que cobrás vos por tus ventas</p></div>
    <nav className={styles.tabs} aria-label="Ganancias">{EARNINGS_TABS.map(tab => <NavLink key={tab.to} to={tab.to} className={({ isActive }) => isActive ? `${styles.tab} ${styles.tabOn}` : styles.tab}>{tab.label}</NavLink>)}</nav>
    <p className={styles.description}>{description}</p>
  </header>;
}

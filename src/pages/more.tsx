import { ChevronRight, LogOut } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { moreNavigation } from '../helpers/appNavigation';
import { useAuth } from '../helpers/useAuth';
import { badgeText, roleLabel, useNavigationBadges, useProfileSex } from '../helpers/useNavigationBadges';
import styles from './more.module.css';

/** «Más» (spec 111 M12, T-401): the destinations that do not fit the mobile bottom bar, plus «Cerrar sesión». */
export default function MorePage() {
  const { authState, logout } = useAuth();
  const authenticated = authState.type === 'authenticated', isAdmin = authenticated && authState.user.role === 'admin';
  const sex = useProfileSex({ enabled: authenticated });
  const badges = useNavigationBadges({ enabled: authenticated, isAdmin });
  const name = authenticated ? authState.user.displayName : '';
  return <main className={styles.page}>
    <section className={styles.card} aria-label="Tu cuenta"><span className={styles.avatar} aria-hidden="true">{(name || '?').slice(0, 1).toUpperCase()}</span><div><b>{name}</b><small>{roleLabel({ role: isAdmin ? 'admin' : 'user', sex })}</small></div></section>
    <nav className={`${styles.card} ${styles.list}`} aria-label="Más secciones">
      {moreNavigation({ isAdmin }).map(item => { const count = item.badge ? badgeText({ count: badges[item.badge] }) : null; return <Link key={item.url} to={item.url} className={styles.item}><span className={styles.icon}><item.icon size={20} aria-hidden="true"/></span><span className={styles.label}>{item.label}</span>{count && <span className={styles.count}>{count}</span>}<ChevronRight size={16} aria-hidden="true"/></Link>; })}
    </nav>
    <Button variant="outline" size="lg" className={styles.logout} onClick={() => logout()}><LogOut size={18} aria-hidden="true"/>Cerrar sesión</Button>
  </main>;
}

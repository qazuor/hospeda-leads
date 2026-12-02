import { Link } from 'react-router-dom';
import { CrmEmptyState } from '../components/ui/CrmEmptyState';
import layout from '../components/ui/CrmLayout.module.css';

/**
 * Temporary screen for routes of spec 111 whose page is rebuilt in a later phase (Mis tareas, Agregar negocio, Configuración,
 * Administración). It keeps the route and the navigation working meanwhile.
 */
export default function PendingScreen({ title, description }: { title: string; description: string }) {
  return <main style={{ padding: '24px', display: 'grid', gap: 16 }}>
    <header className={layout.pageHeading}><div><h1>{title}</h1><p>{description}</p></div></header>
    <CrmEmptyState><h2>Estamos terminando esta pantalla</h2><p>Mientras tanto podés seguir trabajando desde <Link to="/">Inicio</Link> o <Link to="/accounts">Mis negocios</Link>.</p></CrmEmptyState>
  </main>;
}

import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Archive, BarChart3, Building2, Copy, History, Link2, Mail, MessageSquareText, Presentation, SlidersHorizontal, Tags, Trash2, Upload, Users, type LucideIcon } from 'lucide-react';
import { AdminReviewQueue } from '../components/admin/AdminReviewQueue';
import { getAdminReview } from '../endpoints/admin_review.schema';
import { HOSPEDA_PENDING_QUERY_KEY, getHospedaPending } from '../endpoints/admin_hospeda_links.schema';
import { ADMIN_REVIEW_QUERY_KEY } from '../helpers/useNavigationBadges';
import styles from '../components/admin/Admin.module.css';

/** Tools of Administración (spec 111 tablero 17), each one an existing admin route. */
export const ADMIN_TOOLS: readonly { url: string; label: string; description: string; icon: LucideIcon; /** Shows the pending Hospeda suggestions and «Para decidir» items. */ counter?: 'hospeda' }[] = [
  { url: '/admin/hospeda', label: 'Clientes de Hospeda', description: 'Vincular clientes, atribuir ventas y ver ganancias', icon: Link2, counter: 'hospeda' },
  { url: '/admin/settings?section=users', label: 'Usuarios', description: 'Invitar, roles, activos e inactivos', icon: Users },
  { url: '/accounts', label: 'Todos los negocios', description: 'Ver y repartir', icon: Building2 },
  { url: '/accounts?adminTool=import', label: 'Importar negocios', description: 'Desde un archivo CSV', icon: Upload },
  { url: '/accounts?adminTool=duplicates', label: 'Duplicados', description: 'Negocios cargados dos veces', icon: Copy },
  { url: '/templates', label: 'Plantillas de mensajes', description: 'WhatsApp, Instagram y email', icon: MessageSquareText },
  { url: '/sales-material', label: 'Material de venta', description: 'Subir y ordenar', icon: Presentation },
  { url: '/analytics', label: 'Estadísticas del equipo', description: 'Contactos, ventas y tareas por vendedor', icon: BarChart3 },
  { url: '/history', label: 'Historial del equipo', description: 'Todo lo que se hizo, por quién', icon: History },
  { url: '/trash', label: 'Papelera', description: 'Recuperar negocios borrados', icon: Trash2 },
  { url: '/archived', label: 'Archivados', description: 'Negocios fuera del listado activo', icon: Archive },
  { url: '/admin/settings?section=classifications', label: 'Ciudades, rubros y tipos', description: 'Listas para cargar negocios', icon: Tags },
  { url: '/inbound', label: 'Mensajes sin asociar', description: 'Que no se sabe de qué negocio son', icon: Mail },
  { url: '/admin/settings', label: 'Ajustes del CRM', description: 'Email de envío, tareas, sistema', icon: SlidersHorizontal },
];

/** Administración (spec 111 §Administración) at `/admin`: «Para revisar» first, then the admin tools. Admins only. */
export default function AdminPage() {
  const count = useQuery({ queryKey: ADMIN_REVIEW_QUERY_KEY, queryFn: ({ signal }) => getAdminReview({ signal }) }).data?.count ?? 0;
  const hospeda = useQuery({ queryKey: HOSPEDA_PENDING_QUERY_KEY, queryFn: ({ signal }) => getHospedaPending({ signal }), staleTime: 60_000 }).data?.count ?? 0;
  return <main className={styles.page}>
    <header className={styles.head}><h1>Administración</h1><p>Solo la ven los admins</p></header>
    <section className={styles.section} aria-labelledby="a-review"><h2 id="a-review">Para revisar {count > 0 && <span className={styles.count}>{count}</span>}</h2><AdminReviewQueue/></section>
    <section className={styles.section} aria-labelledby="a-tools"><h2 id="a-tools">Herramientas</h2>
      <div className={styles.tools}>{ADMIN_TOOLS.map(tool => { const Icon = tool.icon; return <Link key={tool.url} to={tool.url} className={styles.tool}><span className={styles.toolIcon}><Icon size={18} aria-hidden="true"/></span><div><b>{tool.label}{tool.counter === 'hospeda' && hospeda > 0 && <> <span className={styles.count} aria-label={`${hospeda} por vincular o decidir`}>{hospeda > 99 ? '99+' : hospeda}</span></>}</b><span>{tool.description}</span></div></Link>; })}</div>
    </section>
  </main>;
}

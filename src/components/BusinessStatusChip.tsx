import type { ReactNode } from 'react';
import { businessStatusLabels, type BusinessStatus } from '../helpers/businessStatus';
import styles from './BusinessStatusChip.module.css';

/** Mockup tone of each business status (spec 111 glosario). */
const statusTone: Readonly<Record<BusinessStatus, string>> = { new: 'new', contacted: 'contacted', interested: 'interested', sold_pending: 'pending', trial: 'trial', client: 'client', not_interested: 'notInterested' };

/** Business status chip with its dot («Nuevo», «Contactado», «Interesado», «Vendido · por confirmar», «En prueba», «Cliente», «No le interesa»). */
export function BusinessStatusChip({ status, label }: { status: BusinessStatus; /** Overrides the text («Vendido» in the manual menu uses the Cliente tone). */ label?: string }) {
  return <span className={`${styles.status} ${styles[statusTone[status]]}`}>{label ?? businessStatusLabels[status]}</span>;
}

/** Tone of a {@link CrmTag}. */
export type CrmTagTone = 'plain' | 'late' | 'today' | 'reply' | 'new' | 'dnc' | 'unverified';

/** Small square tag of the mockups: «Vencida», «Hoy», «Te respondió», «Nuevo», «No contactar», «Sin verificar». */
export function CrmTag({ tone = 'plain', children }: { tone?: CrmTagTone; children: ReactNode }) {
  return <span className={`${styles.tag} ${styles['tag_' + tone]}`}>{children}</span>;
}

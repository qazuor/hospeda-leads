import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from './Button';
import { BusinessContactDialog } from './BusinessContactDialog';
import { BusinessSearchField, type PickedBusiness } from './BusinessSearchField';
import { QueryErrorNotice } from './QueryErrorNotice';
import { CrmDialog } from './ui/CrmDialog';
import type { PickedSalesMaterial } from './SalesMaterialPicker';
import { getCommercialDetail } from '../endpoints/commercial.schema';
import dialog from './business/Business.module.css';

/** Channels a message can be prepared on from the Bandeja or Material. */
export type ComposeChannel = 'whatsapp' | 'email' | 'instagram';
const CHANNELS: readonly { value: ComposeChannel; label: string }[] = [{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'email', label: 'Email' }, { value: 'instagram', label: 'Instagram' }];

/**
 * «Nuevo mensaje» of the Bandeja and «Mandar ▾» of Material (spec 111 §Bandeja, §Material): first the business (search over the user's
 * businesses) and, when no channel was fixed by the caller, the channel; then the regular composer of that business opens, with the material
 * attached when there is one. Nothing is sent until the user confirms in the composer.
 */
export function PickBusinessComposer({ admin, channel: fixedChannel, material, title = 'Nuevo mensaje', onClose }: { admin: boolean; channel?: ComposeChannel; material?: PickedSalesMaterial; title?: string; onClose: () => void }) {
  const [business, setBusiness] = React.useState<PickedBusiness | null>(null);
  const [channel, setChannel] = React.useState<ComposeChannel>(fixedChannel ?? 'whatsapp');
  const [confirmed, setConfirmed] = React.useState(false);
  const detail = useQuery({ queryKey: ['commercial-detail', business?.id], queryFn: ({ signal }) => getCommercialDetail(business!.id, { signal }), enabled: confirmed && !!business });
  if (confirmed && detail.data) return <BusinessContactDialog detail={detail.data} initialChannel={channel} initialMaterial={material} onClose={onClose}/>;
  const loading = confirmed && detail.isPending;
  return <CrmDialog opened onClose={onClose} title={title} description={material ? `Material: «${material.title}». Elegí a qué negocio se lo mandás.` : 'Elegí el negocio y el canal.'}>
    <div className={dialog.register}>
      <fieldset className={dialog.step} disabled={loading}>
        <legend className={dialog.stepQ}>Negocio</legend>
        <BusinessSearchField admin={admin} value={business} onChange={value => { setBusiness(value); setConfirmed(false); }} disabled={loading}/>
      </fieldset>
      {!fixedChannel && <fieldset className={dialog.step} disabled={loading}>
        <legend className={dialog.stepQ}>Canal</legend>
        <div className={dialog.seg}>{CHANNELS.map(item => <button key={item.value} type="button" className={`${dialog.opt} ${channel === item.value ? dialog.optOn : ''}`} aria-pressed={channel === item.value} onClick={() => setChannel(item.value)}>{item.label}</button>)}</div>
      </fieldset>}
      {confirmed && detail.error && <QueryErrorNotice error={detail.error} onRetry={() => void detail.refetch()} busy={detail.isFetching} label="Reintentar"/>}
      <div className={dialog.dialogFoot}>
        <Button variant="outline" onClick={onClose}>Cancelar</Button>
        <Button disabled={!business || loading} disabledReason={loading ? 'Estamos cargando el negocio.' : 'Elegí un negocio.'} onClick={() => setConfirmed(true)}>{loading ? 'Cargando…' : 'Seguir'}</Button>
      </div>
    </div>
  </CrmDialog>;
}

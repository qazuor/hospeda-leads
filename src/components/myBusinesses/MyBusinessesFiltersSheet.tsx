import React from 'react';
import { Button } from '../Button';
import { NativeSelect } from '../NativeSelect';
import { CrmDrawer } from '../ui/CrmDialog';
import type { MyBusinessChip } from '../../helpers/myBusinesses';
import { RUBRO_OPTIONS, SORT_OPTIONS, chipCount, chipOptionsFor, defaultChipFor, selectChip, type BasicListState } from '../../helpers/myBusinessesView';
import styles from './MyBusinesses.module.css';

/** Props of {@link MyBusinessesFiltersSheet}. */
export interface MyBusinessesFiltersSheetProps {
  readonly opened: boolean;
  readonly state: BasicListState;
  readonly counts: Readonly<Record<MyBusinessChip, number>> | undefined;
  readonly cities: readonly string[];
  readonly responsibles: readonly { value: string; label: string }[] | null;
  /** «Responsable» value of the unfiltered list (admin «all», seller `mine`). */
  readonly defaultResponsible?: string;
  /** Admins keep the plain chip list; sellers get «Mis negocios» first and the chip/«Responsable» sync. */
  readonly admin?: boolean;
  readonly onApply: (state: BasicListState) => void;
  readonly onClose: () => void;
}

/**
 * Phone filters sheet (spec 111 M3): every chip with its count, «Ordenar por» as its own group, Ciudad, Rubro and Responsable. Changes are a draft until «Ver N negocios»; «Limpiar» resets the draft to the defaults.
 */
export function MyBusinessesFiltersSheet({ opened, state, counts, cities, responsibles, defaultResponsible = 'all', admin = true, onApply, onClose }: MyBusinessesFiltersSheetProps) {
  const [draft, setDraft] = React.useState(state);
  React.useEffect(() => { if (opened) setDraft(state); }, [opened, state]);
  const sameScope = draft.city === state.city && draft.rubro === state.rubro && draft.responsible === state.responsible;
  const count = sameScope ? chipCount({ counts, chip: draft.chip, responsible: draft.responsible, admin }) : undefined;
  const radio = (group: string, checked: boolean, label: React.ReactNode, onSelect: () => void, extra?: React.ReactNode) => <label className={`${styles.option} ${checked ? styles.optionOn : ''}`}><input type="radio" name={group} checked={checked} onChange={onSelect}/><span>{label}</span>{extra}</label>;
  return <CrmDrawer opened={opened} onClose={onClose} position="bottom" size="auto" title="Filtros" closeButtonProps={{ 'aria-label': 'Cerrar filtros' }} overlayProps={{ className: 'crm-dialog-overlay' }} classNames={{ content: styles.sheet, body: styles.sheetBody }}>
    <div className={styles.sheetActions}><Button size="sm" variant="ghost" onClick={() => setDraft({ ...state, chip: defaultChipFor({ admin }), city: '', rubro: '', sort: 'urgent', responsible: defaultResponsible })}>Limpiar</Button></div>
    <fieldset className={styles.group}><legend>Filtrar por</legend>{chipOptionsFor({ admin }).map(option => <React.Fragment key={option.value}>{radio('chip', draft.chip === option.value, option.label, () => setDraft(selectChip({ state: draft, chip: option.value, admin })), <small>{sameScope ? chipCount({ counts, chip: option.value, responsible: state.responsible, admin }) ?? '' : ''}</small>)}</React.Fragment>)}</fieldset>
    <fieldset className={styles.group}><legend>Ordenar por</legend>{SORT_OPTIONS.map(option => <React.Fragment key={option.value}>{radio('sort', draft.sort === option.value, option.label, () => setDraft({ ...draft, sort: option.value }))}</React.Fragment>)}</fieldset>
    <label className={styles.sheetField}>Ciudad<NativeSelect value={draft.city} onChange={event => setDraft({ ...draft, city: event.target.value })}><option value="">Todas</option>{cities.map(city => <option key={city} value={city}>{city}</option>)}</NativeSelect></label>
    <fieldset className={styles.group}><legend>Rubro</legend><div className={styles.rubros}>{['', ...RUBRO_OPTIONS].map(rubro => <button key={rubro || 'all'} type="button" className={`${styles.chip} ${draft.rubro === rubro ? styles.chipOn : ''}`} aria-pressed={draft.rubro === rubro} onClick={() => setDraft({ ...draft, rubro: rubro as BasicListState['rubro'] })}>{rubro || 'Todos'}</button>)}</div></fieldset>
    {responsibles && <label className={styles.sheetField}>Responsable<NativeSelect value={draft.responsible} onChange={event => setDraft({ ...draft, responsible: event.target.value })}>{responsibles.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect></label>}
    <Button size="lg" className={styles.apply} onClick={() => { onApply(draft); onClose(); }}>{count === undefined ? 'Ver negocios' : `Ver ${count.toLocaleString('es-AR')} ${count === 1 ? 'negocio' : 'negocios'}`}</Button>
  </CrmDrawer>;
}

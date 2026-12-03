import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Monitor, Moon, Sun, TriangleAlert } from 'lucide-react';
import { Switch } from '@mantine/core';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { getProfile } from '../endpoints/profile_GET.schema';
import { postProfile } from '../endpoints/profile_POST.schema';
import { getNotices, saveNotices } from '../endpoints/notices.schema';
import { AUTH_QUERY_KEY } from '../helpers/useAuth';
import { useGuardedMutation } from '../helpers/useGuardedMutation';
import { recheckUserscript, useCurrentUserEmail, useUserscriptStatus } from '../helpers/useUserscriptStatus';
import { userscriptContactBlock } from '../helpers/userscriptGate';
import { noticeKinds, noticeKindLabels } from '../helpers/workflowCatalogs';
import { useThemeMode, type ThemeMode } from '../helpers/themeMode';
import { normalizeUserSex } from '../helpers/userSex';
import { USERSCRIPT_VERSION } from '../../userscript/src/version';
import styles from '../components/settings/UserSettings.module.css';

const BUSY = 'La operación está en curso. Esperá a que termine para continuar.';
type NoticeKind = (typeof noticeKinds)[number];

/** «Mis datos»: name, full name and phone; the Hospeda email cannot change. The password changes through the recovery link. */
function MyData() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile'], queryFn: getProfile });
  const [form, setForm] = React.useState<{ displayName: string; fullName: string; phone: string } | null>(null);
  React.useEffect(() => { if (q.data && !form) setForm({ displayName: q.data.profile.displayName, fullName: q.data.profile.fullName ?? '', phone: q.data.profile.phone ?? '' }); }, [q.data, form]);
  const save = useGuardedMutation({ mutationFn: postProfile, onSuccess: async result => { qc.setQueryData(AUTH_QUERY_KEY, result.user); await qc.invalidateQueries({ queryKey: ['profile'] }); } });
  if (q.error && !q.data) return <QueryErrorNotice error={q.error} onRetry={() => void q.refetch()} busy={q.isFetching}/>;
  if (!q.data || !form) return <p className={styles.muted} role="status">Cargando tus datos…</p>;
  const profile = q.data.profile;
  const submit = () => save.mutate({ displayName: form.displayName.trim(), fullName: form.fullName.trim() || null, phone: form.phone.trim() || null, sex: normalizeUserSex(profile.sex) });
  return <>
    <fieldset className={styles.grid} disabled={save.isPending}>
      <label>Nombre para mostrar<Input value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })}/></label>
      <label>Nombre completo<Input value={form.fullName} onChange={e => setForm({ ...form, fullName: e.target.value })}/></label>
      <label>Mail de Hospeda<Input value={profile.email} disabled/><small>No se puede cambiar.</small></label>
      <label>Teléfono<Input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/></label>
    </fieldset>
    {save.error && <p role="alert" className={styles.error}>{save.error.message}</p>}
    {save.isSuccess && !save.isPending && <p className={styles.muted} role="status">Guardado.</p>}
    <div className={styles.actions}>
      <Button onClick={submit} disabled={save.isPending || !form.displayName.trim()} disabledReason={save.isPending ? BUSY : 'Escribí tu nombre para mostrar.'}>{save.isPending ? 'Guardando…' : save.error ? 'Reintentar' : 'Guardar'}</Button>
      <Button variant="outline" asChild><Link to="/forgot-password">Cambiar contraseña</Link></Button>
    </div>
  </>;
}

/** «WhatsApp»: whether the user script is installed, current and connected with this account. */
function WhatsappScript() {
  const status = useUserscriptStatus(), email = useCurrentUserEmail();
  const reason = userscriptContactBlock({ mobile: false, status, latest: USERSCRIPT_VERSION, currentUserEmail: email });
  const ok = !reason;
  return <>
    <div className={styles.status} data-ok={ok ? 'true' : undefined} role="status">
      {ok ? <CheckCircle2 size={20} aria-hidden="true"/> : <TriangleAlert size={20} aria-hidden="true"/>}
      <div><b>{ok ? `Script instalado y conectado · versión ${status.version}` : reason}</b>
        <p>{ok ? 'Los mensajes de WhatsApp Web se guardan solos en cada negocio.' : 'Sin el script no podés mandar WhatsApp ni Instagram desde la computadora. En el celular no hace falta.'}</p></div>
    </div>
    <p className={styles.muted}>El número desde el que les escribís a los negocios lo carga un admin.</p>
    <div className={styles.actions}>
      <Button variant="outline" asChild><Link to="/userscript">Cómo instalar el script</Link></Button>
      <Button variant="outline" onClick={recheckUserscript}>Probar conexión</Button>
    </div>
  </>;
}

/** «Avisos»: one switch per event, saved right away; the notices are in the CRM only (email is a later spec). */
function Notices() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notices'], queryFn: ({ signal }) => getNotices({ signal }) });
  const save = useGuardedMutation({ mutationFn: saveNotices, onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['notices'] }); } });
  const [pending, setPending] = React.useState<NoticeKind | null>(null);
  if (q.error && !q.data) return <QueryErrorNotice error={q.error} onRetry={() => void q.refetch()} busy={q.isFetching}/>;
  if (!q.data) return <p className={styles.muted} role="status">Cargando tus avisos…</p>;
  const prefs = q.data.preferences;
  const toggle = (kind: NoticeKind, value: boolean) => { setPending(kind); save.mutate({ action: 'preferences', preferences: { ...prefs, [kind]: value } }, { onSettled: () => setPending(null) }); };
  return <>
    <table className={styles.table}><thead><tr><th>Cuándo</th><th>En el CRM</th></tr></thead>
      <tbody>{noticeKinds.map(kind => <tr key={kind}><td>{noticeKindLabels[kind]}</td><td><Switch aria-label={noticeKindLabels[kind]} checked={prefs[kind] !== false} disabled={save.isPending} onChange={e => toggle(kind, e.currentTarget.checked)}/>{pending === kind && <span className={styles.muted}> Guardando…</span>}</td></tr>)}</tbody></table>
    {save.error && <p role="alert" className={styles.error}>{save.error.message} Volvé a tocar el aviso para reintentar.</p>}
    <p className={styles.muted}>Los avisos aparecen arriba de todo en Inicio. Los avisos por mail llegan más adelante.</p>
  </>;
}

const THEMES: readonly { value: ThemeMode; label: string; icon: typeof Sun }[] = [{ value: 'light', label: 'Claro', icon: Sun }, { value: 'dark', label: 'Oscuro', icon: Moon }, { value: 'auto', label: 'Como el sistema', icon: Monitor }];

/** «Tema»: light, dark or the system's. */
function Theme() {
  const { mode, switchToLightMode, switchToDarkMode, switchToAutoMode } = useThemeMode();
  const apply = { light: switchToLightMode, dark: switchToDarkMode, auto: switchToAutoMode } as const;
  return <div className={styles.themes} role="group" aria-label="Tema">{THEMES.map(theme => { const Icon = theme.icon; return <button key={theme.value} type="button" className={styles.theme} aria-pressed={mode === theme.value} onClick={apply[theme.value]}><Icon size={16} aria-hidden="true"/>{theme.label}</button>; })}</div>;
}

/** Configuración of every user (spec 111 §Configuración, tablero 16) at `/settings`: Mis datos, WhatsApp, Avisos and Tema. */
export default function UserSettingsPage() {
  return <main className={styles.page}>
    <header className={styles.head}><h1>Configuración</h1><p>Tus datos y cómo usás el CRM</p></header>
    <section className={styles.card} aria-labelledby="s-data"><header><h2 id="s-data">Mis datos</h2></header><MyData/></section>
    <section className={styles.card} aria-labelledby="s-wa"><header><h2 id="s-wa">WhatsApp</h2></header><WhatsappScript/></section>
    <section className={styles.card} aria-labelledby="s-notices"><header><h2 id="s-notices">Avisos</h2><p>Elegí de qué querés enterarte</p></header><Notices/></section>
    <section className={styles.card} aria-labelledby="s-theme"><header><h2 id="s-theme">Tema</h2></header><Theme/></section>
  </main>;
}

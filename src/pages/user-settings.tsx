import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCircle2, Monitor, Moon, Sun, TriangleAlert } from 'lucide-react';
import { Switch } from '@mantine/core';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { getProfile } from '../endpoints/profile_GET.schema';
import { postProfile } from '../endpoints/profile_POST.schema';
import { getNotices, saveNotices } from '../endpoints/notices.schema';
import { getPushConfig } from '../endpoints/push.schema';
import { CrmApiError } from '../helpers/apiClient';
import { disablePush, enablePush, pushDeviceState, type PushDeviceState } from '../helpers/pushClient';
import type { EmailNoticeKey } from '../helpers/notices';
import { AUTH_QUERY_KEY, useAuth } from '../helpers/useAuth';
import { useGuardedMutation } from '../helpers/useGuardedMutation';
import { recheckUserscript, useCurrentUserEmail, useUserscriptStatus } from '../helpers/useUserscriptStatus';
import { userscriptContactBlock } from '../helpers/userscriptGate';
import { noticeKinds, noticeKindLabels } from '../helpers/workflowCatalogs';
import { useThemeMode, type ThemeMode } from '../helpers/themeMode';
import { normalizeUserSex } from '../helpers/userSex';
import { USERSCRIPT_VERSION } from '../../userscript/src/version';
import styles from '../components/settings/UserSettings.module.css';

const BUSY = 'La operación está en curso. Esperá a que termine para continuar.';
type EmailKind = Exclude<EmailNoticeKey, 'daily_summary'>;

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

/** «Notificaciones en este dispositivo» (spec 115 §5.9): turns this browser's push subscription on or off. Hidden when the server sends no push. */
function DeviceNotifications() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['push-config'], queryFn: ({ signal }) => getPushConfig({ signal }) });
  const { authState } = useAuth();
  const userEmail = authState.type === 'authenticated' ? authState.user.email : '';
  const device = useQuery({ queryKey: ['push-device', userEmail], queryFn: () => pushDeviceState({ userEmail }), enabled: config.data?.enabled === true && userEmail !== '' });
  const publicKey = config.data?.publicKey ?? null;
  const done = (state: PushDeviceState) => qc.setQueryData(['push-device', userEmail], state);
  const enable = useGuardedMutation({ mutationFn: () => enablePush({ publicKey: publicKey ?? '', userEmail }), onSuccess: done });
  const disable = useGuardedMutation({ mutationFn: disablePush, onSuccess: done });
  if (config.error && !config.data) return <QueryErrorNotice error={config.error} onRetry={() => void config.refetch()} busy={config.isFetching} label="Reintentar"/>;
  if (!config.data?.enabled || !publicKey || !device.data) return null;
  const state = device.data;
  const busy = enable.isPending || disable.isPending;
  const failure = enable.error ?? disable.error;
  // The server and the push client throw readable errors; a raw browser error (DOMException and the like) gets a fixed message.
  const failureText = !failure ? null : failure instanceof CrmApiError || failure.name === 'PushError' ? failure.message : enable.error ? 'No pudimos activar las notificaciones en este dispositivo.' : 'No pudimos desactivar las notificaciones en este dispositivo.';
  return <div className={styles.status} role="group" aria-label="Notificaciones en este dispositivo">
    <Bell size={20} aria-hidden="true"/>
    <div><b>Notificaciones en este dispositivo</b>
      {state === 'unsupported' && <p>Este navegador no muestra notificaciones.</p>}
      {state === 'ios-install' && <p>En iPhone, primero agregá el CRM a la pantalla de inicio: tocá Compartir y después "Agregar a inicio". Abrilo desde ahí y activá las notificaciones.</p>}
      {state === 'denied' && <p>Las bloqueaste en el navegador. Para recibirlas, permitilas en la configuración del sitio.</p>}
      {state === 'enabled' && <p role="status">Activadas en este dispositivo</p>}
      {failureText && <p role="alert" className={styles.error}>{failureText}</p>}
      {!failure && !enable.isPending && enable.data === 'default' && <p role="status">No diste permiso. Tocá "Activar notificaciones" para intentar de nuevo.</p>}
      {(state === 'default' || state === 'granted-unsubscribed') && <div className={styles.actions}>
        <Button onClick={() => enable.mutate()} disabled={busy} disabledReason={BUSY}>{enable.isPending ? 'Activando…' : enable.error ? 'Reintentar' : 'Activar notificaciones'}</Button></div>}
      {state === 'enabled' && <div className={styles.actions}>
        <Button variant="outline" onClick={() => disable.mutate()} disabled={busy} disabledReason={BUSY}>{disable.isPending ? 'Desactivando…' : disable.error ? 'Reintentar' : 'Desactivar'}</Button></div>}
    </div>
  </div>;
}

type Column = 'crm' | 'push' | 'email';
type NoticeChange = { column: Column; key: string };

/** «Avisos»: per event, «En el CRM», «Notificación» and «Mail» switches, each saved right away; the daily events go by mail inside the 08:00 summary. */
function Notices() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notices'], queryFn: ({ signal }) => getNotices({ signal }) });
  const save = useGuardedMutation({ mutationFn: saveNotices, onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['notices'] }); } });
  const [pending, setPending] = React.useState<NoticeChange | null>(null);
  if (q.error && !q.data) return <QueryErrorNotice error={q.error} onRetry={() => void q.refetch()} busy={q.isFetching}/>;
  if (!q.data) return <p className={styles.muted} role="status">Cargando tus avisos…</p>;
  const prefs = q.data.preferences, channels = q.data.channels;
  const toggle = (change: NoticeChange, value: boolean) => {
    setPending(change);
    const input = change.column === 'crm' ? { action: 'preferences' as const, preferences: { ...prefs, [change.key]: value } }
      : { action: 'channel_preferences' as const, channel: change.column, preferences: { ...channels[change.column], [change.key]: value } };
    save.mutate(input, { onSettled: () => setPending(null) });
  };
  const saving = (column: Column, key: string) => pending?.column === column && pending.key === key && <span className={styles.muted}> Guardando…</span>;
  const sw = (column: Column, key: string, label: string, checked: boolean, off = false) => <><Switch aria-label={off ? `${label}. Apagado porque no recibís este aviso en el CRM: prendé «En el CRM» para usarlo.` : label} checked={checked} disabled={save.isPending || off} onChange={e => toggle({ column, key }, e.currentTarget.checked)}/>{saving(column, key)}</>;
  return <>
    <table className={styles.table}><thead><tr><th>Cuándo</th><th>En el CRM</th><th>Notificación</th><th>Mail</th></tr></thead>
      <tbody>{noticeKinds.map(kind => { const label = noticeKindLabels[kind], off = prefs[kind] === false, daily = kind === 'tasks_today' || kind === 'task_overdue'; return <tr key={kind}>
        <td>{label}</td>
        <td>{sw('crm', kind, `En el CRM: ${label}`, prefs[kind] !== false)}</td>
        <td>{sw('push', kind, `Notificación: ${label}`, channels.push[kind] !== false, off)}</td>
        <td>{daily ? <span className={styles.muted}>En el resumen ({channels.email.daily_summary !== false ? 'prendido' : 'apagado'})</span> : sw('email', kind, `Mail: ${label}`, channels.email[kind as EmailKind] !== false, off)}</td>
      </tr>; })}
      <tr><td>Resumen de las 8</td><td/><td/><td>{sw('email', 'daily_summary', 'Mail: Resumen de las 8', channels.email.daily_summary !== false)}</td></tr></tbody></table>
    {save.error && <p role="alert" className={styles.error}>{save.error.message} Volvé a tocar el aviso para reintentar.</p>}
    <p className={styles.muted}>Las notificaciones llegan al momento a los dispositivos donde las activaste. El mail llega si no viste el aviso en 2 horas (de noche, a las 8).</p>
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
    <section className={styles.card} aria-labelledby="s-notices"><header><h2 id="s-notices">Avisos</h2><p>Elegí de qué querés enterarte</p></header><DeviceNotifications/><Notices/></section>
    <section className={styles.card} aria-labelledby="s-theme"><header><h2 id="s-theme">Tema</h2></header><Theme/></section>
  </main>;
}

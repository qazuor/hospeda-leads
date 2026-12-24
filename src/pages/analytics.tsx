import {HelpLink} from "../components/HelpLink";
import {CrmDateInput} from '../components/ui/CrmDateInput';
import {CrmEmptyState} from '../components/ui/CrmEmptyState';
import {QueryLoadingNotice} from '../components/QueryLoadingNotice';
import {QueryErrorNotice} from '../components/QueryErrorNotice';
import { NativeSelect } from '../components/NativeSelect';
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, BadgeCheck, Building2, ContactRound, Hourglass, Sparkles, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "../components/Button";
import { getAnalytics } from "../endpoints/analytics_GET.schema";
import { getSettings } from "../endpoints/settings_GET.schema";
import { businessStatusLabels } from "../helpers/businessStatus";
import { chartDay, toDateInput } from "../helpers/crmDates";
import { analyticsCityOptions } from "../helpers/analyticsCities";
import styles from "./analytics.module.css";
import {isOperationalUser} from '../helpers/operationalUsers';

const ago=(days:number)=>{const d=new Date();d.setDate(d.getDate()-days);return toDateInput(d)};
const n=(value:number)=>value.toLocaleString("es-AR");

/**
 * «Estadísticas del equipo» (admin, spec 111): businesses by status, city, vertical and responsible (snapshot), and per seller the
 * contacts, confirmed and pending sales and tasks in the period (default: the last 30 days). No stages, managements or loss reasons.
 */
export default function AnalyticsPage(){
  const [period,setPeriod]=useState("30"),[from,setFrom]=useState(""),[to,setTo]=useState("");
  const [responsible,setResponsible]=useState(""),[type,setType]=useState(""),[city,setCity]=useState("");
  const effectiveFrom=period==="30"?ago(29):period==="90"?ago(89):period==="custom"?from:"";
  const effectiveTo=period==="30"||period==="90"?toDateInput(new Date()):period==="custom"?to:"";
  const settings=useQuery({queryKey:["settings"],queryFn:getSettings});
  const q=useQuery({queryKey:["analytics",effectiveFrom,effectiveTo,responsible,type,city],queryFn:()=>getAnalytics({from:effectiveFrom||undefined,to:effectiveTo||undefined,responsible:responsible||undefined,type:type||undefined,city:city||undefined})});
  if(q.isPending)return <main className={styles.shell}><QueryLoadingNotice>Cargando informe…</QueryLoadingNotice></main>;
  if(!q.data)return <main className={styles.shell}><QueryErrorNotice error={q.error!} onRetry={q.refetch} busy={q.isFetching}/></main>;
  const d=q.data;
  const byStatus=d.byStatus.map(row=>({name:businessStatusLabels[row.status]??row.status,count:row.count}));
  const coverage=[{name:"Con teléfono",count:d.withPhone},{name:"Con email",count:d.withEmail},{name:"Con web",count:d.withWebsite}];
  return <main className={styles.shell}>
    {q.error&&<QueryErrorNotice error={q.error} onRetry={q.refetch} busy={q.isFetching}/>}
    <header className={styles.pageHeader}><div><div className={styles.eyebrow}>ADMINISTRACIÓN</div><h1 aria-label="Estadísticas del equipo" style={{display:"flex",alignItems:"center",gap:5,width:"max-content",maxWidth:"100%"}}>Estadísticas del equipo<HelpLink topic="analytics"/></h1><p>Contactos, ventas y tareas por vendedor del {d.period.from} al {d.period.to}. Los negocios por estado son una foto de hoy.</p></div><BarChart3 size={28}/></header>
    <section className={styles.filters}>
      <label>Período<NativeSelect value={period} onChange={e=>setPeriod(e.target.value)}><option value="30">Últimos 30 días</option><option value="90">Últimos 90 días</option><option value="custom">Personalizado</option></NativeSelect></label>
      {period==="custom"&&<><label>Desde<CrmDateInput value={from} onValueChange={setFrom}/></label><label>Hasta<CrmDateInput value={to} onValueChange={setTo}/></label></>}
      <label>Responsable<NativeSelect value={responsible} onChange={e=>setResponsible(e.target.value)}><option value="">Todos</option>{settings.data?.users.filter(isOperationalUser).map(user=><option key={user.id} value={user.email}>{user.displayName}</option>)}</NativeSelect></label>
      <label>Vertical<NativeSelect value={type} onChange={e=>setType(e.target.value)}><option value="">Todas</option>{settings.data?.types.map(item=><option key={item}>{item}</option>)}</NativeSelect></label>
      <label>Ciudad<NativeSelect value={city} onChange={e=>setCity(e.target.value)}><option value="">Todas</option>{analyticsCityOptions({catalog:settings.data?.cities.map(item=>item.name)??[],chart:d?.byCity.map(item=>item.name)??[],selected:city}).map(name=><option key={name}>{name}</option>)}</NativeSelect></label>
      {(period!=="30"||responsible||type||city)&&<Button variant="ghost" size="sm" onClick={()=>{setPeriod("30");setFrom("");setTo("");setResponsible("");setType("");setCity("")}}>Limpiar</Button>}
    </section>
    <section className={styles.metrics}>
      <article><Building2/><div><strong>{n(d.total)}</strong><span>Negocios activos</span></div></article>
      <article><ContactRound/><div><strong>{n(d.contacts)}</strong><span>Contactos en el período</span></div></article>
      <article><BadgeCheck/><div><strong>{n(d.sales.confirmed)}</strong><span>Ventas (ya son Cliente)</span></div></article>
      <article><Hourglass/><div><strong>{n(d.sales.pending)}</strong><span>Aceptaron</span></div></article>
      <article><Hourglass/><div><strong>{n(d.sales.trial)}</strong><span>En prueba</span></div></article>
      <article><XCircle/><div><strong>{n(d.sales.rejected)}</strong><span>No se concretaron</span></div></article>
      <article><Sparkles/><div><strong>{n(d.new7)}</strong><span>Negocios nuevos · 7 días</span></div></article>
      <article><Building2/><div><strong>{n(d.unverified)}</strong><span>Sin verificar</span></div></article>
      <article><XCircle/><div><strong>{n(d.doNotContact)}</strong><span>No contactar</span></div></article>
    </section>
    {d.total===0?<CrmEmptyState>No hay negocios para los filtros elegidos.</CrmEmptyState>:<section className={styles.charts}>
      <article className={`${styles.chartCard} ${styles.wide}`}><h2>Por vendedor</h2><p>Aceptaron, en prueba y ventas van por la fecha en que el negocio aceptó; las tareas vencidas son de hoy.</p><div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Vendedor</th><th>Negocios</th><th>Contactos</th><th>Aceptaron</th><th>En prueba</th><th>Ventas</th><th>Tareas hechas</th><th>Tareas vencidas</th></tr></thead><tbody>{d.sellers.map(row=><tr key={row.email}><td>{row.name}</td><td>{n(row.businesses)}</td><td>{n(row.contacts)}</td><td>{n(row.salesPending)}</td><td>{n(row.salesTrial)}</td><td>{n(row.salesConfirmed)}</td><td>{n(row.tasksDone)}</td><td>{n(row.tasksOverdue)}</td></tr>)}</tbody></table></div></article>
      <article className={styles.chartCard}><h2>Negocios por estado</h2><p>Foto de hoy.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><BarChart data={byStatus}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" tick={{fontSize:10}} interval={0} angle={-20} textAnchor="end" height={65}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" name="Negocios" fill="var(--secondary)" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className={styles.chartCard}><h2>Por ciudad</h2><p>Las ciudades con más negocios.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><BarChart data={d.byCity} layout="vertical" margin={{left:20,right:20}}><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" allowDecimals={false}/><YAxis dataKey="name" type="category" width={125} tick={{fontSize:11}}/><Tooltip/><Bar dataKey="count" name="Negocios" fill="var(--primary)" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className={styles.chartCard}><h2>Por vertical</h2><p>Alojamiento, gastronomía y experiencias.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><BarChart data={d.byType}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" name="Negocios" fill="var(--primary)" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className={styles.chartCard}><h2>Por responsable</h2><p>Carga actual del equipo.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><BarChart data={d.byResponsible} layout="vertical" margin={{left:20,right:20}}><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" allowDecimals={false}/><YAxis dataKey="name" type="category" width={125} tick={{fontSize:10}}/><Tooltip/><Bar dataKey="count" name="Negocios" fill="var(--analytics)" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className={styles.chartCard}><h2>Datos de contacto</h2><p>Negocios con canales para escribirles.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><BarChart data={coverage}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" name="Negocios" fill="var(--success)" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div></article>
      <article className={styles.chartCard}><h2>Altas por fecha</h2><p>Negocios cargados en el período.</p><div className={styles.chart}><ResponsiveContainer width="100%" height="100%"><LineChart data={d.createdByDay}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date" tick={{fontSize:10}} tickFormatter={chartDay}/><YAxis allowDecimals={false}/><Tooltip labelFormatter={chartDay}/><Line type="monotone" dataKey="count" name="Altas" stroke="var(--primary)" strokeWidth={3} dot={{r:3}}/></LineChart></ResponsiveContainer></div></article>
    </section>}
  </main>;
}

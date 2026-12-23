import type {ReactNode} from 'react';
import type {OperationalUser} from '../endpoints/settings_GET.schema';
import {Badge} from './Badge';
import styles from './UsersTable.module.css';

const EMPTY='Sin cargar';

/** One contact line: the channel stays readable when the table collapses into cards. */
function ContactLine({label,values}:{label:string;values:readonly string[]}){
  return <div className={styles.line}><span className={styles.label}>{label}</span>{values.length?values.map(value=><span key={value} className={styles.value}>{value}</span>):<span className={styles.empty}>{EMPTY}</span>}</div>;
}

function userStatus(user:OperationalUser):{label:string;variant:'warning'|'success'|'outline'}{
  if(user.deactivatedAt)return {label:'Inactivo',variant:'warning'};
  if(user.hasPassword)return {label:'Activo',variant:'success'};
  return {label:user.invitationPending?'Invitación enviada':'Pendiente',variant:'outline'};
}

/** Users list of the CRM settings. Header and rows share the grid tracks; under its own narrow width each row becomes a card. */
export function UsersTable({rows,renderActions}:{rows:readonly OperationalUser[];renderActions:(user:OperationalUser)=>ReactNode}){
  return <div className={styles.table}>
    <div className={styles.header}><span>Usuario</span><span>Contacto real</span><span>Contacto Hospeda</span><span>Rol</span><span>Estado</span><span className={styles.actionsHeader}>Acciones</span></div>
    {rows.map(user=>{
      const status=userStatus(user);
      const verticals=user.role!=='admin'&&user.salesVerticals?.length?user.salesVerticals.join(', '):'Todas las verticales';
      return <div className={`${styles.row} ${user.deactivatedAt?styles.inactive:''}`} key={user.id} data-testid={`user-row-${user.id}`}>
        <div className={styles.user}><strong>{user.fullName||user.displayName}</strong><span>{user.fullName?user.displayName:'Nombre real sin cargar'}</span></div>
        <div className={styles.cell}><span className={styles.cardTitle}>Contacto real</span><ContactLine label="Email" values={[user.email]}/><ContactLine label="WhatsApp" values={user.phone?[user.phone]:[]}/></div>
        <div className={styles.cell}><span className={styles.cardTitle}>Contacto Hospeda</span><ContactLine label="Email" values={user.senderEmail?[user.senderEmail]:[]}/><ContactLine label="WhatsApp" values={user.whatsappPhones??[]}/></div>
        <div className={styles.cell}><Badge variant="outline">{user.role==='admin'?'Administrador':'Usuario'}</Badge><span className={styles.verticals}>{verticals}</span></div>
        <div className={styles.cell}><Badge variant={status.variant}>{status.label}</Badge></div>
        <div className={styles.actions}>{renderActions(user)}</div>
      </div>;
    })}
  </div>;
}

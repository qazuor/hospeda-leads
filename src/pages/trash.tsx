import {HelpLink} from "../components/HelpLink";
import {BusinessTrashPanel} from '../components/BusinessTrashPanel';
import { Trash2 } from "lucide-react";
import styles from "./trash.module.css";

/** Papelera (admin): trashed businesses. Spec 111 removed managements, so there is no managements tab anymore. */
export default function TrashPage(){
 return <main className={styles.shell}><header className={styles.pageHeader}><div><div className={styles.eyebrow}>ADMINISTRACIÓN</div><h1 aria-label="Papelera" style={{display:"flex",alignItems:"center",gap:5,width:"max-content",maxWidth:"100%"}}>Papelera<HelpLink topic="trash"/></h1><p>Recuperá negocios eliminados. Archivar y eliminar son acciones diferentes.</p></div><Trash2 size={30}/></header><BusinessTrashPanel/></main>;
}

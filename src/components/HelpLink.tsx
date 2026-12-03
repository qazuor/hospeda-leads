import {useState} from 'react';
import {Link} from 'react-router-dom';
import {CircleHelp} from 'lucide-react';
import {Popover,PopoverContent,PopoverTrigger} from './Popover';
import {HELP_HINTS,type HelpHintKey} from '../content/helpHints';
import styles from './HelpLink.module.css';

/** Guide article (anchor) behind each page-level topic (spec 111 guide). */
const topics={businesses:'business-list',filters:'advanced-list',tasks:'tasks-list',inbox:'inbox-overview',myStats:'my-stats',analytics:'settings',history:'settings',archived:'archive',trash:'archive',templates:'message',salesMaterial:'sales-material',settings:'settings',guide:'screens',inbound:'inbound-unmatched',userscript:'install-userscript',duplicates:'duplicate-rules'} as const;
export type HelpTopic=keyof typeof topics;
/** Small «?» that opens a placement-specific explanation; `topic` picks the guide article and `hint` (defaults to `topic`) picks the text. */
export function HelpLink({topic,hint}:{topic:HelpTopic;hint?:HelpHintKey}){const [open,setOpen]=useState(false),to='/guide#'+topics[topic];return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><a className={styles.link} href={to} aria-label="Cómo funciona" onClick={event=>{event.preventDefault();setOpen(value=>!value);}}><CircleHelp size={15}/></a></PopoverTrigger><PopoverContent style={{width:'min(320px, calc(100vw - 24px))'}}><p style={{margin:'0 0 8px'}}>{HELP_HINTS[hint??topic]}</p><Link to={to} onClick={()=>setOpen(false)}>Ver en la guía</Link></PopoverContent></Popover>}

import type {SimilarCandidate} from '../endpoints/business_duplicate_check.schema';
import {matchLabel,relationLabel} from '../helpers/addBusiness';
import {plural} from '../content/vocabulary';

/**
 * Owner decision «opción 4»: the businesses an edited phone, WhatsApp, email or Instagram collides with, under the 409 message of the
 * business editor. Name, code, city, the neutral relation («a cargo de otro vendedor»…) and what matched; a seller never sees who the
 * responsible is (the server sends `ownerName` only to admins, and `relationLabel` uses it only for them).
 */
export function EditDuplicateWarning({candidates,admin}:{candidates:readonly SimilarCandidate[];admin:boolean}){
 if(!candidates.length)return null;
 return <section role="note" aria-label="Negocios con el mismo dato" style={{gridColumn:'1/-1',display:'grid',gap:8,padding:12,border:'1px solid var(--warning)',borderRadius:10}}>
  <p style={{margin:0}}><strong>Coincide con {plural(candidates.length,'negocio','negocios')}:</strong></p>
  <ul style={{margin:0,paddingInlineStart:20,display:'grid',gap:4}}>
   {candidates.map(c=><li key={c.id}><b>{c.name}</b> {c.code} · {[c.city,relationLabel({candidate:c,admin}),matchLabel({candidate:c})+(c.via==='person'?' (de una persona)':''),c.doNotContact?'No contactar':null].filter(Boolean).join(' · ')}</li>)}
  </ul>
 </section>;
}

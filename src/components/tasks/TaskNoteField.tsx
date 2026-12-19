import { Textarea } from '../Textarea';

/** Longest note a business note accepts (same limit as «Agregar nota»). */
export const TASK_NOTE_MAX = 4000;

/**
 * «Nota (opcional)» of the «Nueva tarea» dialogs. With a business the text is saved as a business note together with the task; for a
 * general task it becomes the task's description.
 */
export function TaskNoteField({ value, onChange, disabled, className, general = false }: { value: string; onChange: (value: string) => void; disabled?: boolean; className?: string; general?: boolean }) {
  return <label className={className}>Nota (opcional)<Textarea value={value} rows={3} maxLength={TASK_NOTE_MAX} placeholder={general ? 'Ej.: Detalle de lo que hay que hacer' : 'Ej.: Quedamos en que le mando la propuesta'} onChange={event => onChange(event.target.value)} disabled={disabled}/></label>;
}

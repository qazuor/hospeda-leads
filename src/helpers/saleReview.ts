/** Shared by the sale rejection dialogs. Text of the reason a submit is blocked ('' = can submit). */
export const reasonBlocked = ({ text, min }: { text: string; min: number }): string => text.trim().length < min ? (min === 3 ? 'Escribí el motivo (al menos 3 letras).' : '') : '';
/** Why the «¿Cuándo retomar?» day blocks the reject ('' = fine). */
export const retakeBlocked = ({ retakeOn, today }: { retakeOn: string; today: string }): string => !retakeOn ? 'Elegí cuándo retomar.' : retakeOn < today ? 'La fecha para retomar no puede ser anterior a hoy.' : '';

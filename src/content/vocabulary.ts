/**
 * Single source of user-facing words for core CRM concepts (owner decision 6d, spec 111 §Búsqueda, estadísticas, importador, vocabulario y guía).
 * One concept, one word: take UI copy from here instead of writing synonyms inline.
 * Values are plain Rioplatense Spanish for non-technical sellers. Managements, stages and their questions no longer exist (spec 111 D1).
 */
export const VOCAB={
 // Nouns
 business:'Negocio',businesses:'Negocios',person:'Persona',people:'Personas',status:'Estado',task:'Tarea',
 // Actions ("Contactar" is only a verb; a human is a "Persona")
 contact:'Contactar',addPerson:'Agregar persona',removePerson:'Quitar persona',scheduleTask:'Agendar tarea',
 // Responsibles
 businessOwner:'Responsable del negocio',assignedTo:'Asignada a',
 // Removal
 deleteMistake:'Borrar (cargada por error)',noLongerNeeded:'Ya no hace falta',
 // Spec 111 navigation and actions
 myBusinesses:'Mis negocios',myTasks:'Mis tareas',inbox:'Bandeja',addBusiness:'Agregar negocio',registerCommunication:'Registrar comunicación',note:'Nota',addNote:'Agregar nota',
 verified:'Verificado',unverified:'Sin verificar',nextTask:'Próxima tarea'
} as const;
export type VocabKey=keyof typeof VOCAB;

/**
 * Returns `"{count} {word}"` with the singular form only for exactly 1.
 * @example plural(1,'tarea','tareas') // "1 tarea"
 * @example plural(0,'tarea','tareas') // "0 tareas"
 */
export const plural=(count:number,singular:string,pluralForm:string):string=>`${count} ${pluralWord(count,singular,pluralForm)}`;

/**
 * The noun alone, singular only for exactly 1: for counts formatted elsewhere (thousands separators).
 * @example `${n.toLocaleString('es-AR')} ${pluralWord(n,'negocio','negocios')}`
 */
export const pluralWord=(count:number,singular:string,pluralForm:string):string=>count===1?singular:pluralForm;

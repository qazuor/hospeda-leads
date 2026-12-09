import type { DeviceName } from './device.js';

/** One video of the series: what the cover and closing card say and which recorded take it uses. */
export type VideoSpec = {
  /** Remotion composition id, also the render and take name (lowercase). */
  readonly id: string;
  readonly device: DeviceName;
  readonly chapter: string;
  readonly title: string;
  /** Sentence of the closing card. */
  readonly closing: string;
};

/** The videos produced so far, in recording order. Words come from `guiones/vNN.md`. */
export const VIDEOS: readonly VideoSpec[] = [
  { id: 'V01', device: 'desktop', chapter: 'Capítulo 1', title: 'Bienvenida y recorrido', closing: 'Ya sabés dónde está cada cosa. Ahora, a instalar el script de WhatsApp.' },
  { id: 'V01M', device: 'mobile', chapter: 'Capítulo 1', title: 'Bienvenida y recorrido', closing: 'Ya sabés dónde está cada cosa. Ahora, a armar tu rutina del día.' },
  { id: 'V02', device: 'desktop', chapter: 'Capítulo 2', title: 'Tu rutina diaria: Inicio y Ctrl+K', closing: 'Inicio, mensajes, tareas. Esa es tu rutina de todos los días.' },
  { id: 'V02M', device: 'mobile', chapter: 'Capítulo 2', title: 'Tu rutina diaria: Inicio y el buscador', closing: '¿Hablaste con un negocio desde el celular? Mirá ahora el video 10: «Registrar comunicación».' },
  { id: 'V03', device: 'desktop', chapter: 'Capítulo 3', title: 'Agregar un negocio, con el aviso de duplicados', closing: 'Buscá antes de crear. Así nadie trabaja dos veces el mismo negocio.' },
  { id: 'V04', device: 'desktop', chapter: 'Capítulo 4', title: 'La ficha del negocio', closing: 'Antes de hablar con un negocio, mirá su ficha. Ahí está todo lo que pasó.' },
  { id: 'V05', device: 'desktop', chapter: 'Capítulo 5', title: 'Mis negocios: buscar, filtrar y vistas', closing: 'Filtrá, ordená y guardá tus vistas. Así cada día sabés por dónde empezar.' },
  { id: 'V06', device: 'desktop', chapter: 'Capítulo 6', title: 'Guardar lo que se dijo y anotar qué pasó', closing: 'Los mensajes cuentan lo que se dijo. «Registrar comunicación» anota qué pasó.' },
  { id: 'V07', device: 'desktop', chapter: 'Capítulo 7', title: 'Mandar mensajes desde el CRM y la Bandeja', closing: 'El CRM te arma el mensaje. Vos lo mandás y después registrás qué pasó.' },
  { id: 'V08', device: 'desktop', chapter: 'Capítulo 8', title: 'Camino automático: instalar el script de WhatsApp', closing: 'Con el script instalado, cada chat de WhatsApp Web queda a un toque del CRM.' },
  { id: 'V09', device: 'desktop', chapter: 'Capítulo 9', title: 'Camino automático: el panel en WhatsApp Web', closing: 'El script guarda lo que se dijo. Qué pasó lo anotás vos, con «Registrar comunicación».' },
  { id: 'V11', device: 'desktop', chapter: 'Capítulo 11', title: 'Mis tareas y calendario', closing: 'Antes de irte, que no quede ninguna tarea de hoy sin «Hecha» o sin nueva fecha.' },
  { id: 'V11M', device: 'mobile', chapter: 'Capítulo 11', title: 'Mis tareas y calendario', closing: 'Antes de irte, que no quede ninguna tarea de hoy sin «Hecha» o sin nueva fecha.' },
  { id: 'V12', device: 'desktop', chapter: 'Capítulo 12', title: 'Los estados del negocio', closing: 'El estado lo mueve lo que registrás. Las marcas aparte cuentan lo que no es un contacto.' },
  { id: 'V13', device: 'desktop', chapter: 'Capítulo 13', title: 'La venta', closing: 'Vos registrás la venta. El admin la confirma y la vincula con Hospeda.' },
  { id: 'V14', device: 'desktop', chapter: 'Capítulo 14', title: 'Material y «Para tus redes»', closing: 'Mandá siempre desde el CRM: va la versión actual y queda en la historia del negocio.' },
  { id: 'V15', device: 'desktop', chapter: 'Capítulo 15', title: 'Ganancias y Mis estadísticas', closing: 'Cada contacto que registrás suma. Cada venta confirmada y vinculada, se cobra.' },
  { id: 'V16', device: 'desktop', chapter: 'Capítulo 16', title: 'Configuración y problemas comunes', closing: 'Ya conocés el CRM. Registrá cada contacto apenas termina y el CRM te guía el resto.' },
  { id: 'V10', device: 'mobile', chapter: 'Capítulo 10', title: 'Registrar una comunicación desde el celular', closing: 'Registrá cada contacto apenas termina. Si no está registrado, para el CRM no pasó.' },
];

/** Looks up a video by composition id (case-insensitive). */
export function videoById({ id }: { id: string }): VideoSpec {
  const spec = VIDEOS.find((video) => video.id.toLowerCase() === id.toLowerCase());
  if (!spec) throw new Error(`Unknown video «${id}». Known: ${VIDEOS.map((video) => video.id).join(', ')}.`);
  return spec;
}

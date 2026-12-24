import type {HelpTopic} from '../components/HelpLink';

/** Placement-specific hints: one text per button, action group or section that shows a «?». */
export type PlacementHint='pinnedViews'|'messageMaterial'|'materialLinkRecord'|'templateMaterial'|'templateMaterialWarnings';
/** Every key accepted by `HelpLink`'s `hint` prop: a page-level topic or a placement. */
export type HelpHintKey=HelpTopic|PlacementHint;

/** Short guidance grounded in the user guide articles (spec 111) and the current UI behaviour; the key is the placement, not the guide article. */
export const HELP_HINTS:Record<HelpHintKey,string>={
 // Page-level topics (also the default text when a placement has no specific hint).
 duplicates:'El mismo teléfono, WhatsApp, Instagram o email no te deja crear el negocio en ninguna ciudad, salvo que sea de un negocio tuyo: ahí podés crearlo igual después de confirmar. Un nombre con 85% de parecido o más no te deja crearlo en la misma ciudad. Abrí la guía para ver cómo se calcula.',
 businesses:'Empezás viendo tus negocios; cambiá «Responsable» para ver los de todos o los que no tienen responsable (los de otros se abren en modo lectura y podés pedirlos con «Reclamar este negocio»). Usá los filtros rápidos para elegir a quién contactar y abrí la ficha para registrar cada comunicación.',
 filters:'Los filtros cambian solo la regla de su propio campo: las demás reglas y exclusiones se conservan. Para un vendedor, «Responsable: vos» no se puede quitar.',
 tasks:'Tus tareas vencidas, de hoy y próximas. Tocá «Hecha» cuando la termines o «Posponer» con un motivo si no llegás.',
 inbox:'Una fila por negocio, lo más nuevo arriba. Abrir una conversación la marca como leída; responder o abrir un canal no cambia el estado del negocio.',
 myStats:'Tus contactos reales, tareas y ventas del período elegido. Lo marcado «ahora» muestra la situación actual y no compara tus números con los de otras personas.',
 analytics:'Contactos, ventas y tareas por vendedor en el período. Los negocios por estado son una foto de hoy y una venta cuenta cuando el negocio llega a Cliente.',
 history:'Cambios registrados por el equipo sobre negocios, personas, tareas y documentos, con la persona que los hizo y la fecha.',
 archived:'Negocios válidos que salieron de la lista activa. Conservan sus personas, tareas e historia. Solo un admin puede desarchivarlos.',
 trash:'Negocios inválidos o cargados por error. Un negocio en la Papelera no se puede usar ni contactar hasta que un admin lo recupere. Es distinto de archivar.',
 templates:'Los modelos de mensaje son compartidos y los administra un admin. Editar el texto antes de mandarlo no cambia el modelo.',
 salesMaterial:'Material preparado por el equipo. El entregable se manda a los negocios, el interno es solo para vendedores y «Para tus redes» se descarga para publicar. Solo un admin lo sube o lo edita.',
 settings:'Usuarios, clasificaciones, comunicación y comportamiento general del CRM. Es un área solo para admins.',
 guide:'Buscá en la guía cómo usar cada parte del CRM.',
 inbound:'Mensajes que llegaron y no se pudieron asociar a un negocio: la dirección no está cargada, figura en más de un negocio o el remitente no se pudo verificar. Elegí el negocio y tocá «Asociar».',
 userscript:'Instalá el script de Hospeda (versión 2.0.0 o posterior) para ver el negocio de cada chat de WhatsApp Web y registrar la comunicación en el CRM.',
 // Placement-specific hints.
 pinnedViews:'Fijá las vistas que querés tener siempre a mano y arrastralas para ordenarlas; las demás quedan en «Más vistas». Es personal: no cambia la barra de otras personas.',
 templateMaterial:'Insertar material es opcional. El modelo guarda una referencia y, cada vez que alguien lo usa, el CRM crea un enlace nuevo para ese mensaje. Solo se aceptan materiales entregables. En email, seleccioná el material para elegir si además se adjunta el archivo.',
 templateMaterialWarnings:'El modelo nombraba material que hoy no se puede mandar (archivado, interno u oculto), así que no se agregó al mensaje. El resto del texto quedó igual. Si lo necesitás, agregá otro desde «Agregar material de venta».',
 messageMaterial:'Cada material agrega al texto un enlace propio de este mensaje, que muestra siempre la versión actual. En email podés adjuntar además el archivo, dentro del límite de adjuntos. Solo se mandan materiales entregables.',
 materialLinkRecord:'Qué material salió con este mensaje y en qué versión. «Revocar enlace» lo desactiva: quien lo abra verá que ya no está disponible. Abrir WhatsApp no confirma el envío.',
};

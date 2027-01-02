/** User-visible Spanish copy for the chat web application. */
export const APP_COPY = {
  BRAND_NAME: 'AURA',
  BRAND_MARK_PATH: '/aura-mark.svg',
  SKIP_TO_MAIN: 'Saltar al contenido principal',
  LOADING_MESSAGES: 'Cargando tu conversación…',
  RETRY_BUTTON: 'Reintentar',
  GENERIC_ERROR_TITLE: 'Ocurrió un error inesperado',
  GENERIC_ERROR_MESSAGE: 'No se pudo mostrar esta vista. Recarga la página o intenta de nuevo.',
  PROFILE_REGION_LABEL: 'Perfil del estudiante',
  PROFILE_DEFAULT_NAME: 'Estudiante UCAB',
  LOGOUT_BUTTON: 'Cerrar sesión',
  LOGOUT_BUSY: 'Cerrando sesión…',
  LOGOUT_ERROR: 'No se pudo cerrar la sesión. Intenta de nuevo.',
} as const;

export const ACCESS_COPY = {
  TITLE_GREETING: 'Bienvenido a',
  DESCRIPTION:
    'Tu asistente académico en la UCAB: consulta tus apuntes, tu semana y los recursos del campus.',
  GOOGLE_SIGN_IN_BUTTON: 'Entrar con Google UCAB',
  LOGIN_HELP: 'Usa tu cuenta institucional. Google te traerá de vuelta a tu conversación.',
  CONVERSATION_LINK: 'Ya inicié sesión',
} as const;

export const CONVERSATION_COPY = {
  LOAD_ERROR: 'No se pudo cargar tu conversación. Verifica tu conexión e intenta de nuevo.',
  EMPTY: 'Pregunta por tus apuntes, tu semana o los recursos del campus.',
  EMPTY_GREETING: 'Hola',
  SUGGESTIONS_LABEL: 'Sugerencias para empezar',
  SUGGESTION_RESOURCES: 'Recursos del campus',
  SUGGESTION_RESOURCES_PROMPT: '¿Qué recursos del campus están disponibles?',
  SUGGESTION_NOTES: 'Consultar mis apuntes',
  SUGGESTION_NOTES_PROMPT: 'Ayúdame a consultar mis apuntes',
  SUGGESTION_LIBRARY: 'Horarios de biblioteca',
  SUGGESTION_LIBRARY_PROMPT: '¿Cuáles son los horarios de biblioteca?',
  MESSAGE_LIST_LABEL: 'Mensajes de la conversación',
  FORM_LABEL: 'Escribe un mensaje',
  INPUT_PLACEHOLDER: 'Escribe tu consulta…',
  SENDING: 'Pensando…',
  RECONCILING: 'Comprobando historial en el servidor…',
  SEND_BUTTON: 'Enviar',
  STOP_BUTTON: 'Detener respuesta',
  STOP_ERROR: 'No se pudo detener la respuesta. Intenta de nuevo.',
  CHECK_HISTORY_BUTTON: 'Comprobar historial',
  SEND_ERROR: 'No se pudo enviar el mensaje. Tu texto se conservó; intenta de nuevo.',
  SEND_RECONCILIATION_UNCERTAIN:
    'No se pudo confirmar si el mensaje se guardó. Tu texto se conservó; comprueba el historial antes de volver a enviar para evitar duplicados.',
  SEND_NOT_PERSISTED:
    'Se comprobó el historial y el mensaje no se guardó. Tu texto se conservó; ya puedes intentar enviarlo de nuevo.',
  SEND_VALIDATION_ERROR:
    'El mensaje no es válido o supera el límite permitido. Tu texto se conservó; revísalo e intenta de nuevo.',
  CONVERSATION_GONE:
    'No se encontró la conversación actual. Tu texto se conservó; intenta enviar de nuevo para iniciar otra.',
  LLM_NOT_CONFIGURED:
    'El asistente AURA no está configurado en el servidor en este momento. Intenta más tarde.',
  LLM_QUOTA_EXCEEDED:
    'Se agotó temporalmente la cuota del asistente AURA. Intenta de nuevo en unos minutos.',
  LLM_TIMEOUT: 'El asistente AURA tardó demasiado en responder. Intenta de nuevo en unos momentos.',
  SCROLL_TO_START: 'Ir al inicio del chat',
  SCROLL_TO_LATEST: 'Ir a los mensajes recientes',
  LLM_PROVIDER_AUTH_ERROR:
    'El proveedor de IA rechazó las credenciales configuradas en el servidor. Intenta más tarde.',
  LLM_PROVIDER_UNAVAILABLE:
    'El asistente AURA no está disponible temporalmente. Intenta de nuevo más tarde.',
  LLM_EMPTY_RESPONSE:
    'El asistente AURA devolvió una respuesta vacía. Reformula tu consulta e intenta de nuevo.',
  AGENT_MAX_STEPS_EXCEEDED:
    'El asistente superó el límite de pasos permitidos para responder. Reformula tu consulta e intenta de nuevo.',
  AGENT_EXECUTION_FAILED: 'El asistente AURA no pudo completar la respuesta. Intenta de nuevo.',
  SESSION_EXPIRED: 'Tu sesión expiró o no está activa. Necesitas una sesión válida para continuar.',
  SESSION_EXPIRED_SEND:
    'Tu sesión expiró o no está activa. Se ocultó el historial anterior y tu texto se conservó para que puedas copiarlo; al revalidar la sesión se descartará el borrador por seguridad.',
  AUTHOR_USER: 'Tú',
  AUTHOR_ASSISTANT: 'AURA',
  AUTHOR_SYSTEM: 'Sistema',
  CONSULT_SECTION_TITLE: 'Pregunta a tus apuntes',
  CONSULT_SECTION_DESCRIPTION: 'La respuesta sale solo de tus apuntes y te muestra de dónde.',
  CONSULT_FORM_LABEL: 'Tu pregunta',
  CONSULT_INPUT_PLACEHOLDER: 'Ej. ¿Qué dicen mis apuntes sobre serverless?',
  CONSULT_FILTER_TEACHER_LABEL: 'Docente',
  CONSULT_FILTER_TERM_CUT_LABEL: 'Corte',
  CONSULT_FILTER_TERM_CUT_ALL: 'Todos',
  CONSULT_FILTER_FROM_LABEL: 'Desde',
  CONSULT_FILTER_TO_LABEL: 'Hasta',
  CONSULT_BUTTON: 'Preguntar',
  CONSULT_BUTTON_BUSY: 'Buscando…',
  CONSULTING: 'Buscando en tus apuntes…',
  CONSULT_ERROR: 'No se pudo consultar tus apuntes. Tu pregunta se conservó; intenta de nuevo.',
  CONSULT_VALIDATION_ERROR:
    'La pregunta no es válida o supera el límite permitido. Tu pregunta se conservó; revísala e intenta de nuevo.',
  CONSULT_FORBIDDEN: 'No tienes permiso para consultar ese material. Tu pregunta se conservó.',
  CONSULT_UNAVAILABLE:
    'El servicio de apuntes privados no está disponible temporalmente. Tu pregunta se conservó; intenta más tarde.',
  CONSULT_TIMEOUT:
    'La consulta a tus apuntes tardó demasiado en responder. Tu pregunta se conservó; intenta de nuevo.',
  CONSULT_INVALID_OUTPUT:
    'El servicio de apuntes devolvió una respuesta con formato inválido. Tu pregunta se conservó; intenta más tarde.',
  CONSULT_NOT_CONFIGURED:
    'La consulta de apuntes privados no está configurada en el servidor en este momento. Tu pregunta se conservó.',
  CONSULT_CONVERSATION_GONE:
    'No se encontró la conversación actual. Tu pregunta se conservó; intenta consultar de nuevo para iniciar otra.',
  CONSULT_RESULT_LABEL: 'Resultado de la consulta a tus apuntes',
  CITATIONS_HEADING: 'Fuentes citadas',
  LIMITATIONS_HEADING: 'Limitaciones',
  ANSWER_STATUS_ANSWERED: 'Respuesta basada en tus apuntes',
  ANSWER_STATUS_INSUFFICIENT: 'Sin evidencia suficiente en tus apuntes',
  CITATION_FRAGMENTS: 'fragmentos consultados',
  CITATION_LOCATOR_LABEL: 'Ubicación',
  CITATION_SUBJECT_LABEL: 'Materia',
  CITATION_PERIOD_LABEL: 'Período',
  CITATION_VERSION_LABEL: 'Versión',
  CITATION_CONTRIBUTOR_LABEL: 'Aportado por',
  SHARE_BUTTON: 'Compartir',
  SHARE_EMAIL_LABEL: 'Correo @est.ucab.edu.ve',
  SHARE_EMAIL_PLACEHOLDER: 'companero@est.ucab.edu.ve',
  SHARE_SUBMIT_BUTTON: 'Dar acceso',
  SHARE_REVOKE_BUTTON: 'Quitar',
  SHARE_LIST_HEADING: 'Personas con acceso',
  SHARE_LIST_EMPTY: 'Aún no has compartido este material.',
  SHARE_OPEN_ORIGINAL: 'Abrir original',
  SHARE_CONTRIBUTED_BY: 'Aportado por',
  SHARE_ERROR_GENERIC: 'No se pudo actualizar el acceso. Intenta de nuevo.',
  SHARE_ERROR_USER_NOT_FOUND: 'No se encontró ningún usuario AURA con ese correo.',
  SHARED_SECTION_TITLE: 'Compartidos conmigo',
  SHARED_LIST_EMPTY: 'Aún no te han compartido apuntes.',
  OWN_SECTION_TITLE: 'Mis apuntes guardados',
  OWN_LIST_EMPTY: 'Aún no has guardado apuntes.',
  SHARED_LIST_ERROR: 'No se pudieron cargar tus apuntes.',
  SHARED_LIST_LOADING: 'Cargando tus apuntes…',
  SHARED_LIST_RETRY: 'Volver a intentar',
  UPLOAD_SECTION_TITLE: 'Subir un archivo',
  UPLOAD_FILE_LABEL: 'PDF o Excel (.xlsx), solo tú puedes verlo',
  UPLOAD_PURPOSE_LABEL: 'Para qué lo usarás',
  UPLOAD_PURPOSE_STUDY: 'Estudio general',
  UPLOAD_PURPOSE_ACADEMIC_SCHEDULE_IMPORT: 'Horario de clases',
  UPLOAD_PURPOSE_PRIVATE_STUDY: 'Estudio privado',
  UPLOAD_PURPOSE_ACADEMIC_NOTES: 'Apuntes académicos',
  UPLOAD_PURPOSE_COURSE_MATERIAL: 'Material de curso',
  UPLOAD_BUTTON: 'Subir archivo',
  UPLOAD_BUTTON_BUSY: 'Subiendo archivo…',
  UPLOADING: 'Subiendo tu archivo…',
  UPLOAD_SUCCESS_TITLE: 'Archivo guardado',
  UPLOAD_RESULT_EXPIRES_LABEL: 'Disponible hasta',
  UPLOAD_ERROR_GENERIC:
    'No se pudo subir el archivo privado. El archivo seleccionado se conservó; intenta de nuevo.',
  UPLOAD_ERROR_TOO_LARGE:
    'El archivo supera el tamaño máximo permitido. El archivo seleccionado se conservó; elige uno más pequeño.',
  UPLOAD_ERROR_UNSUPPORTED:
    'Formato no permitido. Solo se aceptan archivos PDF (.pdf) y Excel (.xlsx). El archivo seleccionado se conservó.',
  UPLOAD_ERROR_SIGNATURE:
    'El contenido del archivo no coincide con un PDF o XLSX válido. El archivo seleccionado se conservó.',
  UPLOAD_ERROR_EMPTY:
    'El archivo seleccionado está vacío. El archivo seleccionado se conservó; elige un archivo con contenido.',
  UPLOAD_ERROR_FILENAME:
    'El nombre del archivo contiene caracteres o rutas no permitidas. Renómbralo e intenta de nuevo.',
  UPLOAD_ERROR_PURPOSE:
    'La finalidad seleccionada no es válida. Elige una opción permitida e intenta de nuevo.',
  IMPORT_SECTION_TITLE: 'Guardarlo como apunte',
  IMPORT_SELECTED_DOCUMENT_LABEL: 'Archivo seleccionado',
  IMPORT_NO_DOCUMENT_SELECTED: 'Sube algo arriba o elige un archivo en Mis archivos.',
  IMPORT_SUBJECT_ID_LABEL: 'Materia',
  IMPORT_SUBJECT_PLACEHOLDER: 'Selecciona una materia',
  IMPORT_PERIOD_ID_LABEL: 'Período',
  IMPORT_PERIOD_PLACEHOLDER: 'Selecciona un período',
  IMPORT_OPTIONS_LOADING: 'Cargando materias y períodos…',
  IMPORT_OPTIONS_EMPTY: 'No hay materias ni períodos disponibles por ahora.',
  IMPORT_OPTIONS_ERROR: 'No se pudieron cargar las materias y períodos. Intenta de nuevo.',
  IMPORT_PURPOSE_LABEL: 'Para qué lo usarás',
  IMPORT_NRC_LABEL: 'NRC',
  IMPORT_TEACHER_LABEL: 'Docente',
  IMPORT_TERM_CUT_LABEL: 'Corte',
  IMPORT_TERM_CUT_PLACEHOLDER: 'Sin corte',
  IMPORT_TOPIC_LABEL: 'Tema',
  IMPORT_DETAILS: 'Agregar docente, corte o tema',
  IMPORT_BUTTON: 'Guardar apunte',
  IMPORT_BUTTON_BUSY: 'Guardando apunte…',
  IMPORT_CREATING: 'Guardando tu apunte…',
  IMPORT_REFRESHING: 'Revisando el estado…',
  IMPORT_REFRESH_BUTTON: 'Actualizar estado',
  IMPORT_REFRESH_BUTTON_BUSY: 'Actualizando…',
  IMPORT_LIST_HEADING: 'Agregados en este chat',
  IMPORT_LIST_LOADING: 'Cargando tus apuntes agregados…',
  IMPORT_LIST_EMPTY: 'Aún no has agregado apuntes en este chat.',
  IMPORT_ERROR_DETAIL_LABEL: 'Motivo',
  IMPORT_STATUS_QUEUED: 'En espera',
  IMPORT_STATUS_PROCESSING: 'Procesando',
  IMPORT_STATUS_SUCCEEDED: 'Listo',
  IMPORT_STATUS_FAILED: 'Falló',
  IMPORT_FAILURE_CORRUPTED:
    'El archivo está dañado o incompleto y no se pudo leer. Guarda una copia nueva y vuelve a subirlo.',
  IMPORT_FAILURE_PROTECTED:
    'El archivo está protegido con contraseña. Quita la contraseña, guarda una copia sin protección y vuelve a subirlo.',
  IMPORT_FAILURE_OCR_REQUIRED:
    'El PDF parece una imagen escaneada sin texto seleccionable. Sube un PDF con texto seleccionable o convierte el documento antes de importarlo.',
  IMPORT_FAILURE_NO_CONTENT:
    'El archivo no tiene texto suficiente para importar tus apuntes. Verifica que tenga contenido legible y vuelve a intentarlo.',
  IMPORT_FAILURE_LIMIT_EXCEEDED:
    'El archivo tiene demasiadas páginas u hojas para importarlo de una sola vez. Divídelo en archivos más pequeños y vuelve a subirlo.',
  IMPORT_FAILURE_UNSUPPORTED_FORMAT:
    'Este formato de archivo no es compatible (por ejemplo, archivos .xls antiguos o libros con macros). Guárdalo como PDF o Excel (.xlsx) sin macros y vuelve a subirlo.',
  IMPORT_FAILURE_DOCUMENT_UNAVAILABLE:
    'No se pudo abrir el archivo guardado para importarlo. Vuelve a subir el archivo y registra la importación de nuevo.',
  IMPORT_FAILURE_TIMEOUT:
    'La importación tardó demasiado y se detuvo. Intenta de nuevo o divide el documento en archivos más pequeños.',
  IMPORT_FAILURE_INTERRUPTED:
    'La importación se interrumpió por un reinicio del servicio. Vuelve a importarlo en unos momentos.',
  IMPORT_FAILURE_GENERIC:
    'No se pudo completar la importación del archivo. Verifica el documento o vuelve a intentarlo más tarde.',
  IMPORT_LIST_ERROR:
    'No se pudo cargar el estado de tus importaciones. Puedes seguir usando el chat o recargar más tarde.',
  IMPORT_CREATE_ERROR:
    'No se pudo registrar la importación de apuntes. Tus datos se conservaron; intenta de nuevo.',
  IMPORT_REFRESH_ERROR:
    'No se pudo actualizar el estado de la importación. Se conservó el último estado conocido.',
  IMPORT_DOCUMENT_NOT_FOUND:
    'El documento privado no existe, pertenece a otra sesión o ya venció. Sube un archivo válido e intenta de nuevo.',
  IMPORT_NOT_FOUND: 'No se encontró la importación solicitada en esta conversación.',
  IMPORT_VALIDATION_ERROR:
    'Los datos de importación no son válidos (verifica el código del documento, la materia, el período y que el archivo mida entre 1 KB y 20 MB). Tus datos se conservaron.',
  IMPORT_FORBIDDEN: 'No tienes permiso para realizar esta operación. Tus datos se conservaron.',
  IMPORT_UNAVAILABLE: 'El servicio de apuntes no está disponible temporalmente. Intenta más tarde.',
  IMPORT_TIMEOUT:
    'El servicio de apuntes tardó demasiado en responder. Intenta nuevamente en unos momentos.',
  IMPORT_NOT_CONFIGURED:
    'La integración de importación de apuntes no está configurada en el servidor en este momento.',
  IMPORT_CONVERSATION_GONE:
    'No se encontró la conversación actual. Tus datos se conservaron; intenta de nuevo para iniciar otra.',
  RESOURCES_KIND_LABEL: 'Tipo',
  RESOURCES_KIND_ALL: 'Todos',
  RESOURCES_KIND_LABORATORY: 'Laboratorio',
  RESOURCES_KIND_LIBRARY: 'Biblioteca',
  RESOURCES_KIND_STUDY_ROOM: 'Sala de estudio',
  RESOURCES_CAMPUS_LABEL: 'Sede',
  RESOURCES_CAMPUS_PLACEHOLDER: 'Ej. Guayana',
  RESOURCES_CAPABILITY_LABEL: 'Equipamiento',
  RESOURCES_CAPABILITY_PLACEHOLDER: 'Ej. wifi, pizarra',
  RESOURCES_BUTTON: 'Buscar',
  RESOURCES_BUTTON_BUSY: 'Buscando…',
  RESOURCES_LOADING: 'Buscando recursos…',
  RESOURCES_EMPTY: 'No hay recursos con esos filtros. Prueba con menos filtros.',
  RESOURCES_RESULTS_HEADING: 'Recursos del campus',
  RESOURCES_CAPACITY_FIELD: 'Capacidad',
  RESOURCES_CAPABILITIES_FIELD: 'Equipamiento',
  RESOURCES_WINDOWS_FIELD: 'Horario semanal',
  RESOURCES_WINDOWS_EMPTY: 'Sin horario registrado.',
  RESOURCES_CONDITIONS_FIELD: 'Condiciones de uso',
  RESOURCES_EXCEPTIONS_FIELD: 'Excepciones',
  RESOURCES_CONFIRMATION_NOTICE: 'Horario orientativo: confírmalo en el sitio antes de ir.',
  RESOURCES_SOURCE_TITLE_FIELD: 'Fuente',
  RESOURCES_SOURCE_VERSION_FIELD: 'Versión',
  RESOURCES_SOURCE_VALIDITY_FIELD: 'Vigencia',
  RESOURCES_SOURCE_VALIDITY_OPEN: 'Sin fecha de cierre',
  RESOURCES_SOURCE_SCOPE_FIELD: 'Validación',
  RESOURCES_SOURCE_SCOPE_PROJECT: 'Revisión del proyecto',
  RESOURCES_SOURCE_SCOPE_INSTITUTIONAL: 'Documento institucional',
  RESOURCES_WARNINGS_HEADING: 'Ten en cuenta',
  RESOURCES_COVERAGE_LABEL: 'Información',
  RESOURCES_COVERAGE_COMPLETE: 'Completa',
  RESOURCES_COVERAGE_PARTIAL: 'Parcial',
  RESOURCES_MISSING_FIELDS_LABEL: 'Datos faltantes',
  RESOURCES_WARNING_UNVERIFIED_SOURCE:
    'Fuente no verificada institucionalmente: trata esta ficha solo como referencia preliminar.',
  RESOURCES_WARNING_EXPIRED_REFERENCE:
    'Esta referencia está vencida. Sus horarios no se muestran como disponibilidad actual; confirma presencialmente antes de asistir.',
  RESOURCES_WARNING_STALE_REVIEW:
    'La última revisión de esta referencia tiene más de 30 días. Está pendiente de actualización; verifica la información en el campus.',
  RESOURCES_ERROR_FORBIDDEN: 'No tienes permiso para consultar los recursos institucionales.',
  RESOURCES_ERROR_UNAVAILABLE:
    'El servicio de recursos no está disponible temporalmente. Intenta más tarde.',
  RESOURCES_ERROR_TIMEOUT:
    'La consulta tardó demasiado en responder. Intenta de nuevo en unos momentos.',
  RESOURCES_ERROR_VALIDATION:
    'Los filtros ingresados no son válidos. Revisa los campos e intenta de nuevo.',
  RESOURCES_ERROR_GENERIC:
    'No se pudieron consultar los recursos institucionales. Verifica tu conexión e intenta de nuevo.',
  COMPOSER_ATTACH: 'Subir un archivo',
  MORE_OPTIONS: 'Más opciones',
  CONSULT_FILTERS: 'Filtrar apuntes',
  CITATION_UNTITLED: 'Apunte sin título',
  RESOURCES_DETAILS: 'Condiciones y fuente',
  RESOURCES_MISSING_SOURCE: 'fuente',
  RESOURCES_MISSING_WINDOWS: 'horarios',
  RESOURCES_MISSING_CAPACITY: 'capacidad',
  RESOURCES_FLAG_EXPIRED: 'Vencido: confirma en el sitio',
  RESOURCES_FLAG_STALE: 'Revisión pendiente',
} as const;

/** What AURA says it is doing while it prepares an answer. */
export const ACTIVITY_COPY: {
  STEPS: Record<string, { running: string; done: string }>;
  STEP_DEFAULT: { running: string; done: string };
  STEP_FAILED: string;
} = {
  STEPS: {
    syncacademia_consultar_agenda: { running: 'Revisando tu agenda', done: 'Revisó tu agenda' },
    syncacademia_consultar_recursos: {
      running: 'Buscando en los recursos del campus',
      done: 'Buscó en los recursos del campus',
    },
    syncnotes_listar_materiales: {
      running: 'Buscando entre tus apuntes',
      done: 'Buscó entre tus apuntes',
    },
    syncnotes_consultar_material: {
      running: 'Leyendo tu documento',
      done: 'Leyó tu documento',
    },
    syncnotes_consultar_apuntes: {
      running: 'Consultando tus apuntes',
      done: 'Consultó tus apuntes',
    },
    syncnotes_incorporar_material: {
      running: 'Guardando tu apunte',
      done: 'Guardó tu apunte',
    },
  },
  STEP_DEFAULT: { running: 'Consultando información', done: 'Consultó información' },
  STEP_FAILED: 'no disponible',
};

export const FILE_PICKER_COPY = {
  DROP: 'Suelta aquí tu archivo',
  CHOOSE: 'Arrastra un archivo o elígelo',
  REMOVE: 'Quitar archivo',
  WRONG_TYPE: 'Ese tipo de archivo no sirve aquí. Elige otro.',
} as const;

export const NOT_FOUND_COPY = {
  TITLE: 'Página no encontrada',
  DESCRIPTION: 'Esta dirección no existe en AURA.',
  BACK_HOME: 'Volver al inicio',
} as const;

export const LIMIT_COPY = {
  REACHED: 'Llegaste al límite por ahora. Espera un rato e intenta de nuevo.',
} as const;

export const DIALOG_COPY = {
  CANCEL: 'Cancelar',
} as const;

export const SIDEBAR_COPY = {
  LOGO_ALT: 'UCAB Guayana',
  SEARCH_LABEL: 'Buscar conversación',
  SEARCH_PLACEHOLDER: 'Buscar en tus chats',
  SEARCH_EMPTY: 'No se encontraron conversaciones.',
  GROUP_TODAY: 'Hoy',
  GROUP_THIS_WEEK: 'Esta semana',
  GROUP_EARLIER: 'Antes',
  REGION_LABEL: 'Navegación',
  OPEN_MENU_LABEL: 'Abrir menú de navegación',
  CLOSE_MENU_LABEL: 'Cerrar menú de navegación',
  ACTIONS_HEADING: 'Secciones',
  CHAT_BUTTON: 'Chat',
  NEW_CHAT_BUTTON: 'Nuevo chat',
  ADD_NOTES_BUTTON: 'Mis apuntes',
  NEW_MATERIAL_BUTTON: 'Mis archivos',
  RESOURCES_BUTTON: 'Recursos',
  AGENDA_BUTTON: 'Agenda',
  ADMIN_BUTTON: 'Administración',
  HISTORY_NAV_LABEL: 'Historial de conversaciones',
  HISTORY_EMPTY: 'Aún no tienes conversaciones.',
  UNTITLED_CONVERSATION: 'Nueva conversación',
  RENAME_BUTTON: 'Cambiar nombre',
  RENAME_INPUT_LABEL: 'Nombre del chat',
  RENAME_ERROR: 'No se pudo cambiar el nombre. Intenta de nuevo.',
  DELETE_BUTTON: 'Eliminar chat',
  DELETE_DIALOG_TITLE: 'Eliminar chat',
  DELETE_DIALOG_PREFIX: '¿Deseas eliminar',
  DELETE_DIALOG_DESCRIPTION: 'Se borran sus mensajes y no se pueden recuperar.',
  DELETE_DIALOG_IMPACT: 'Los apuntes que agregaste desde este chat se conservan.',
  DELETE_DIALOG_CONFIRM: 'Eliminar chat',
  DELETE_DIALOG_BUSY: 'Eliminando…',
  DELETE_ERROR: 'No se pudo eliminar el chat. Intenta de nuevo.',
} as const;

export const NOTES_PAGE_COPY = {
  TITLE: 'Mis apuntes',
  SUBTITLE: 'Agrega lo que estudias y pregúntale con citas.',
  TABS_LABEL: 'Secciones de Mis apuntes',
  TAB_ASK: 'Preguntar',
  TAB_ADD: 'Agregar',
  TAB_GUIDE: 'Guía',
  TAB_SAVED: 'Guardados',
  SOURCES_LABEL: 'Origen del apunte',
  SOURCE_FILE: 'Archivo',
  SOURCE_LINK: 'Enlace',
  SOURCE_AUDIO: 'Audio',
} as const;

export const RETIRE_NOTE_COPY = {
  BUTTON: 'Retirar apunte',
  ERROR: 'No se pudo retirar el apunte. Intenta de nuevo.',
  DELETE_DIALOG_TITLE: 'Retirar apunte',
  DELETE_DIALOG_PREFIX: '¿Deseas retirar',
  DELETE_DIALOG_DESCRIPTION:
    'AURA dejará de usarlo en tus consultas y guías, y quienes lo tenían compartido perderán el acceso.',
  DELETE_DIALOG_IMPACT: 'Retirarlo no borra el archivo original.',
  DELETE_DIALOG_CONFIRM: 'Retirar apunte',
  DELETE_DIALOG_BUSY: 'Retirando…',
} as const;

export const MATERIALS_PAGE_COPY = {
  TITLE: 'Mis archivos',
  SUBTITLE: 'Tus PDF y Excel privados. Para preguntarles, llévalos a Mis apuntes.',
} as const;

export const MATERIALS_LIST_COPY = {
  TITLE: 'Guardados',
  LOADING: 'Cargando tus archivos…',
  EMPTY: 'Aún no has subido archivos.',
  ERROR: 'No se pudieron cargar tus archivos. Intenta de nuevo.',
  LOAD_MORE: 'Cargar más',
  LOAD_MORE_BUSY: 'Cargando más…',
  TYPE_PDF: 'PDF',
  TYPE_XLSX: 'Excel',
  TYPE_OTHER: 'Archivo',
  IMPORT_BUTTON: 'Usar como apunte',
  DELETE_BUTTON: 'Eliminar',
  DELETE_DIALOG_TITLE: 'Eliminar archivo',
  DELETE_DIALOG_PREFIX: '¿Deseas eliminar',
  DELETE_DIALOG_DESCRIPTION:
    'Este archivo privado se eliminará de forma permanente y ya no podrás descargarlo ni volver a importarlo.',
  DELETE_DIALOG_IMPACT:
    'Los apuntes que ya fueron guardados no se eliminarán y seguirán disponibles en tus consultas.',
  DELETE_DIALOG_CONFIRM: 'Eliminar archivo',
  DELETE_DIALOG_BUSY: 'Eliminando…',
  DELETE_ERROR: 'No se pudo eliminar el archivo. Intenta de nuevo.',
} as const;

export const RESOURCES_PAGE_COPY = {
  TITLE: 'Recursos',
  SUBTITLE: 'Laboratorios, bibliotecas y salas de estudio del campus.',
} as const;

export const ADMIN_PAGE_COPY = {
  TITLE: 'Administración',
  SUBTITLE: 'Lo que ven los estudiantes en Recursos y Agenda.',
  FORBIDDEN: 'Esta sección es solo para administradores.',
  TABS_LABEL: 'Secciones de Administración',
  TAB_RESOURCES: 'Recursos',
  TAB_LABORATORIES: 'Laboratorios',
  TAB_DATES: 'Fechas',
  TAB_EVALUATIONS: 'Evaluaciones',
} as const;

export const ADMIN_FORM_COPY = {
  LOADING: 'Cargando recursos…',
  LOAD_ERROR: 'No se pudieron cargar los recursos.',
  EMPTY: 'Aún no hay recursos.',
  NEW_RESOURCE: 'Nuevo recurso',
  EDIT_RESOURCE: 'Editar recurso',
  EDIT_BUTTON: 'Editar',
  BACK_BUTTON: 'Volver a los recursos',
  KIND: 'Tipo',
  NAME: 'Nombre',
  CAMPUS: 'Sede',
  LOCATION: 'Ubicación',
  CAPACITY: 'Capacidad (opcional)',
  CAPABILITIES: 'Equipamiento, separado por comas',
  CONDITIONS: 'Condiciones de uso, separadas por punto y coma',
  SCHEDULE: 'Horario',
  SCHEDULE_EMPTY: 'Sin horario. Agrega al menos un bloque para mostrarlo.',
  DAY: 'Día',
  FROM: 'Desde',
  TO: 'Hasta',
  ADD_WINDOW: 'Agregar bloque',
  REMOVE_WINDOW: 'Quitar bloque',
  SOURCE_TITLE: 'Fuente de la información',
  VALID_FROM: 'Vigente desde',
  VALID_UNTIL: 'Vigente hasta (opcional)',
  SAVE: 'Guardar',
  SAVING: 'Guardando…',
  SAVED: 'Guardado.',
  ERROR_INVALID: 'Revisa los datos: hay un campo que no es válido.',
  ERROR_CONFLICT: 'Alguien más lo cambió. Vuelve a abrirlo para ver la última versión.',
  ERROR_GENERIC: 'No se pudo guardar. Intenta de nuevo.',
  DATE_DESCRIPTION: 'Feriados y fechas del calendario. Aparecen en la agenda de todos.',
  DATE_TITLE: 'Título',
  DATE_START: 'Empieza',
  DATE_END: 'Termina',
  DATE_NON_TEACHING: 'Ese día no hay clases',
  EVALUATION_DESCRIPTION:
    'Registra una evaluación oficial. Todavía no aparece en la agenda de los estudiantes.',
  EVALUATION_PERIOD: 'Período',
  EVALUATION_SUBJECT: 'Código de la materia',
  EVALUATION_SECTION: 'Sección',
  EVALUATION_TITLE: 'Nombre de la evaluación',
  EVALUATION_KIND: 'Tipo de evaluación',
  EVALUATION_DUE: 'Fecha y hora',
  EVALUATION_WEIGHT: 'Porcentaje (opcional)',
} as const;

export const AGENDA_PAGE_COPY = {
  TITLE: 'Agenda',
  SUBTITLE: 'Tus clases y entregas, en hora de Caracas.',
  PERIOD_LABEL: 'Período académico',
  PREV_WEEK_BUTTON: 'Semana anterior',
  CURRENT_WEEK_BUTTON: 'Esta semana',
  NEXT_WEEK_BUTTON: 'Semana siguiente',
  WEEK_RANGE_LABEL: 'Rango semanal',
  LOADING: 'Cargando tu agenda semanal…',
  EMPTY_WEEK_TITLE: 'Sin clases esta semana',
  EMPTY_WEEK_MESSAGE: 'No tienes clases programadas para la semana seleccionada en este período.',
  NO_SCHEDULE_TITLE: 'Sin horario confirmado',
  NO_SCHEDULE_MESSAGE:
    'Aún no tienes un horario confirmado para este período. Cuando lo confirmes, verás tus clases aquí.',
  NO_PERIODS_MESSAGE: 'No hay períodos académicos disponibles por ahora.',
  ERROR_FORBIDDEN: 'No tienes permiso para consultar la agenda académica.',
  ERROR_UNAVAILABLE:
    'El servicio de agenda no está disponible temporalmente. Intenta de nuevo más tarde.',
  ERROR_GENERIC: 'No se pudo cargar tu agenda semanal. Verifica tu conexión e intenta de nuevo.',
  ROOM_LABEL: 'Aula',
  TEACHER_LABEL: 'Docente',
  MODALITY_IN_PERSON: 'Presencial',
  MODALITY_ONLINE: 'Virtual',
  MODALITY_HYBRID: 'Híbrida',
  MODALITY_UNKNOWN: 'Por definir',
  DAY_LIST_LABEL: 'Clases confirmadas de la semana',
  ASSIGNMENT_BADGE: 'Entrega Canvas',
  PLAN_EVALUATION_BADGE: 'Plan de evaluación',
  ASSIGNMENT_DUE_PREFIX: 'Entrega:',
  ASSIGNMENT_POINTS_SUFFIX: 'pts',
  ASSIGNMENT_FALLBACK_TITLE: 'Actividad evaluada',
  FREE_WINDOWS_PREFIX: 'Libre:',
  NON_TEACHING_DAY_PREFIX: 'Sin clases:',
  TABS_LABEL: 'Secciones de la agenda',
  TAB_WEEK: 'Semana',
  TAB_EVALUATIONS: 'Evaluaciones',
  TAB_CONNECTIONS: 'Conexiones',
} as const;

export const CANVAS_COPY = {
  LOADING: 'Revisando tu conexión con Canvas…',
  TITLE: 'Canvas',
  DESCRIPTION: 'Trae tus tareas con fecha de entrega a la agenda.',
  STEPS_LABEL: 'Pasos para obtener tu token:',
  STEPS_TEXT: 'Canvas > Cuenta > Configuración > Nuevo token de acceso',
  PRIVACY_NOTE: 'Tu token se guarda cifrado y puedes desconectarlo cuando quieras.',
  TOKEN_LABEL: 'Token de acceso personal',
  TOKEN_PLACEHOLDER: 'Pega tu token personal de Canvas',
  CONNECT_BUTTON: 'Conectar Canvas',
  CONNECT_BUSY: 'Conectando…',
  CONNECTED_BADGE: 'Conectado',
  DISCONNECTED_BADGE: 'Sin conectar',
  UNAVAILABLE_BADGE: 'No disponible',
  UNAVAILABLE_MESSAGE: 'La integración con Canvas no está disponible en este momento.',
  USER_LABEL: 'Cuenta',
  LAST_SYNC_LABEL: 'Última sincronización',
  NEVER_SYNCED: 'Sin sincronizaciones aún',
  SYNC_BUTTON: 'Sincronizar',
  SYNC_BUSY: 'Sincronizando…',
  SYNC_SUCCESS_PREFIX: 'Sincronización completada:',
  SYNC_SUCCESS_COURSES: 'cursos',
  SYNC_SUCCESS_ASSIGNMENTS: 'tareas',
  DISCONNECT_BUTTON: 'Desconectar',
  DISCONNECT_CONFIRM_TITLE: '¿Desconectar Canvas?',
  DISCONNECT_CONFIRM_MESSAGE:
    'Se eliminará tu token cifrado y las tareas importadas de Canvas de tu agenda.',
  DISCONNECT_CONFIRM_BUTTON: 'Confirmar desconexión',
  DISCONNECT_CANCEL_BUTTON: 'Cancelar',
  DISCONNECT_BUSY: 'Desconectando…',
  ERROR_EMPTY_TOKEN: 'Ingresa un token de acceso personal antes de conectar.',
  ERROR_INVALID_TOKEN:
    'Canvas rechazó el token ingresado. Verifica que esté vigente e intenta de nuevo.',
  ERROR_UNAVAILABLE: 'Canvas no está disponible temporalmente. Intenta más tarde.',
  ERROR_GENERIC: 'No se pudo completar la operación con Canvas. Intenta de nuevo.',
  ERROR_LOAD_STATUS: 'No se pudo consultar el estado de conexión con Canvas.',
} as const;

export const GOOGLE_CALENDAR_COPY = {
  LOADING: 'Revisando tu conexión con Google Calendar…',
  TITLE: 'Google Calendar',
  DESCRIPTION: 'Copia tus clases y entregas a un calendario creado por AURA.',
  PRIVACY_NOTE:
    'El permiso se solicita por separado del inicio de sesión y solo aplica al calendario creado por AURA.',
  CONNECT_BUTTON: 'Conectar Google Calendar',
  RECONNECT_BUTTON: 'Reconectar Google Calendar',
  RECONNECT_NOTICE:
    'Tu autorización con Google Calendar expiró o fue revocada. Reconecta tu cuenta para continuar sincronizando.',
  CONNECTED_BADGE: 'Conectado',
  DISCONNECTED_BADGE: 'Sin conectar',
  UNAVAILABLE_BADGE: 'No disponible',
  RECONNECT_BADGE: 'Reconexión requerida',
  UNAVAILABLE_MESSAGE: 'La integración con Google Calendar no está disponible en este momento.',
  LAST_SYNC_LABEL: 'Última sincronización',
  NEVER_SYNCED: 'Sin sincronizaciones aún',
  SYNC_BUTTON: 'Sincronizar',
  SYNC_BUSY: 'Sincronizando…',
  SYNC_SUCCESS_PREFIX: 'Sincronización completada:',
  SYNC_SUCCESS_UPSERTED: 'creados o actualizados',
  SYNC_SUCCESS_DELETED: 'eliminados',
  DISCONNECT_BUTTON: 'Desconectar',
  DISCONNECT_CONFIRM_TITLE: '¿Desconectar Google Calendar?',
  DISCONNECT_CONFIRM_MESSAGE:
    'Se revocará la conexión y se eliminarán las credenciales cifradas guardadas en AURA.',
  DISCONNECT_CONFIRM_BUTTON: 'Confirmar desconexión',
  DISCONNECT_CANCEL_BUTTON: 'Cancelar',
  DISCONNECT_BUSY: 'Desconectando…',
  RETURN_SUCCESS_MESSAGE: 'Google Calendar se conectó correctamente.',
  RETURN_ERROR_MESSAGE: 'No se pudo completar la conexión con Google Calendar. Intenta de nuevo.',
  RETURN_UNAVAILABLE_MESSAGE:
    'Google Calendar no está disponible en este momento. Intenta más tarde.',
  ERROR_UNAVAILABLE: 'Google Calendar no está disponible temporalmente. Intenta más tarde.',
  ERROR_GENERIC: 'No se pudo completar la operación con Google Calendar. Intenta de nuevo.',
  ERROR_LOAD_STATUS: 'No se pudo consultar el estado de conexión con Google Calendar.',
} as const;

export const EVALUATION_PLAN_COPY = {
  TITLE: 'Agregar un plan de evaluación',
  DESCRIPTION: 'Sube el PDF de la materia y revisa las fechas antes de guardarlas.',
  FILE_LABEL: 'PDF del plan de evaluación',
  EXTRACT_BUTTON: 'Extraer evaluaciones',
  EXTRACTING: 'Buscando evaluaciones y fechas…',
  EXTRACT_BUSY: 'Extrayendo evaluaciones…',
  COURSE_NAME_LABEL: 'Nombre de la materia',
  COURSE_NAME_PLACEHOLDER: 'Ej. Computación en la Nube',
  COLUMN_TITLE: 'Evaluación',
  COLUMN_DATE: 'Fecha',
  COLUMN_TIME: 'Hora',
  COLUMN_WEIGHT: 'Peso %',
  COLUMN_ACTIONS: 'Acciones',
  ADD_ROW_BUTTON: 'Agregar evaluación',
  REMOVE_ROW_BUTTON: 'Quitar',
  CONFIRM_BUTTON: 'Confirmar plan',
  CONFIRM_BUSY: 'Guardando plan…',
  DISCARD_BUTTON: 'Descartar borrador',
  CONFIRM_DISABLED_HINT:
    'Completa el nombre de la materia, título y fecha de cada fila para confirmar.',
  CONFIRMED_HEADING: 'Tus planes',
  CONFIRMED_LOADING: 'Cargando tus planes…',
  CONFIRMED_EMPTY: 'Aún no tienes planes de evaluación.',
  EVALUATIONS_COUNT_SUFFIX: 'evaluaciones',
  DELETE_BUTTON: 'Eliminar',
  DELETE_CONFIRM_TITLE: '¿Eliminar plan de evaluación?',
  DELETE_CONFIRM_MESSAGE:
    'Se eliminarán las evaluaciones confirmadas de este plan de tu agenda semanal.',
  DELETE_CONFIRM_BUTTON: 'Confirmar eliminación',
  DELETE_CANCEL_BUTTON: 'Cancelar',
  DELETE_BUSY: 'Eliminando…',
  ISSUE_MISSING_DATE: 'Falta la fecha de esta evaluación.',
  ISSUE_DATE_OUT_OF_RANGE: 'La fecha está fuera del rango esperado del período (más de 183 días).',
  ISSUE_WEIGHT_TOTAL_NOT_100: 'La suma de los porcentajes de evaluación no es 100%.',
  ISSUE_NO_EVALUATIONS_FOUND:
    'No se encontraron evaluaciones en el PDF. Puedes agregarlas manualmente.',
  ERROR_LOAD_PLANS: 'No se pudieron cargar tus planes de evaluación.',
  ERROR_EXTRACT: 'No se pudieron extraer las evaluaciones del PDF. Intenta de nuevo.',
  ERROR_SAVE: 'No se pudo guardar el plan de evaluación. Revisa los datos e intenta de nuevo.',
  ERROR_DELETE: 'No se pudo eliminar el plan de evaluación. Intenta de nuevo.',
  ERROR_INVALID_FILE: 'Selecciona un archivo PDF válido antes de extraer.',
} as const;

export const NOTION_SAVED_COPY = {
  SAVED: 'Tu token de Notion está guardado y cifrado.',
  REPLACE: 'Cambiar token',
} as const;

export const SAVED_GUIDE_COPY = {
  LIST_TITLE: 'Mis guías',
  NEW_TITLE: 'Nueva guía',
  OPEN_LABEL: 'Abrir guía',
  OPENING: 'Abriendo guía…',
  BACK_BUTTON: 'Volver a las guías',
  LOAD_ERROR: 'No se pudieron cargar tus guías guardadas.',
  OPEN_ERROR: 'No se pudo abrir la guía. Intenta de nuevo.',
  DELETE_BUTTON: 'Eliminar guía',
  DELETE_ERROR: 'No se pudo eliminar la guía. Intenta de nuevo.',
  DELETE_DIALOG_TITLE: 'Eliminar guía',
  DELETE_DIALOG_PREFIX: '¿Deseas eliminar',
  DELETE_DIALOG_DESCRIPTION: 'La guía se borra y no se puede recuperar.',
  DELETE_DIALOG_IMPACT: 'Los apuntes con los que se hizo no cambian.',
  DELETE_DIALOG_CONFIRM: 'Eliminar guía',
  DELETE_DIALOG_BUSY: 'Eliminando…',
} as const;

export const STUDY_GUIDE_COPY = {
  TITLE: 'Guía de estudio',
  DESCRIPTION: 'Elige hasta 8 apuntes y AURA los resume en una sola guía.',
  LOADING: 'Cargando apuntes disponibles…',
  EMPTY: 'Aún no tienes apuntes. Agrega uno para crear tu guía.',
  LOAD_ERROR: 'No se pudieron cargar los apuntes disponibles.',
  RETRY: 'Volver a intentar',
  OWNED_BADGE: 'Mío',
  SHARED_BADGE: 'Compartido',
  CONTRIBUTED_BY: 'Aportado por',
  TITLE_LABEL: 'Título (opcional)',
  TITLE_PLACEHOLDER: 'Ej. Guía parcial 1',
  GENERATE_BUTTON: 'Generar guía',
  GENERATE_BUSY: 'Generando guía…',
  GENERATING: 'Leyendo tus apuntes…',
  GENERATE_ERROR: 'No se pudo generar la guía de estudio. Intenta de nuevo.',
  SELECT_MIN_ERROR: 'Selecciona al menos un apunte para generar la guía.',
  SELECT_MAX_ERROR: 'Puedes seleccionar hasta 8 apuntes por guía.',
  TRUNCATED_NOTICE:
    'Parte del contenido de los apuntes fue recortado para respetar el límite de generación.',
  DOWNLOAD_BUTTON: 'Descargar .md',
  NOTION_HEADING: 'Publicar en Notion',
  NOTION_EXPLANATION:
    'Crea una página dentro de la que indiques. Tu token se guarda cifrado y puedes cambiarlo cuando quieras.',
  NOTION_URL_LABEL: 'Enlace de la página de Notion',
  NOTION_URL_PLACEHOLDER: 'https://www.notion.so/...',
  NOTION_TOKEN_LABEL: 'Token de integración de Notion',
  NOTION_TOKEN_PLACEHOLDER: 'ntn_...',
  NOTION_PUBLISH_BUTTON: 'Publicar en Notion',
  NOTION_PUBLISH_BUSY: 'Publicando…',
  NOTION_VALIDATION_ERROR: 'Ingresa el enlace de la página y tu token de Notion.',
  NOTION_UNAUTHORIZED_ERROR:
    'Notion rechazó el acceso: revisa el token y que la página esté compartida con la integración.',
  NOTION_PUBLISH_ERROR: 'No se pudo publicar la guía en Notion. Verifica el enlace y el token.',
  NOTION_SUCCESS_PREFIX: 'Guía publicada en Notion:',
  NOTION_OPEN_LINK: 'Abrir página en Notion',
} as const;

export const RECORDING_COPY = {
  VOCABULARY_LABEL: 'Materia y términos clave (opcional)',
  VOCABULARY_PLACEHOLDER: 'Estructuras de datos, Dijkstra, árbol AVL',
  TITLE: 'Transcribir una clase',
  DESCRIPTION: 'Sube la grabación y AURA la convierte en apuntes.',
  FILE_LABEL: 'MP3, M4A, WAV, OGG u OPUS, hasta 200 MB',
  SUBMIT_BUTTON: 'Transcribir',
  SUBMIT_BUSY: 'Subiendo y transcribiendo…',
  PROGRESS_UPLOADING: 'Subiendo grabación de audio…',
  PROGRESS_PROCESSING:
    'Transcribiendo y estructurando tus apuntes… Esto puede tardar varios minutos.',
  TRUNCATED_NOTICE: 'La transcripción alcanzó el límite máximo de longitud y fue truncada.',
  DOWNLOAD_BUTTON: 'Descargar .md',
  USE_IN_SYNCNOTES_BUTTON: 'Usar como apunte',
  SELECTED_SUCCESS: 'Listo. Ahora elige la materia abajo para guardarlo.',
  ERROR_NO_FILE: 'Selecciona una grabación de audio antes de transcribir.',
  ERROR_UNSUPPORTED: 'Solo se permiten grabaciones MP3, M4A, WAV, OGG u OPUS.',
  ERROR_SIGNATURE: 'El archivo no parece ser una grabación de audio válida.',
  ERROR_TOO_LARGE: 'La grabación supera el límite máximo de 200 MB.',
  ERROR_IN_PROGRESS: 'Ya tienes una transcripción de audio en curso. Espera a que termine.',
  ERROR_NOT_CONFIGURED: 'El servicio de transcripción no está configurado en el servidor.',
  ERROR_GENERIC: 'No se pudo transcribir la grabación. Intenta de nuevo.',
} as const;

export const LINK_COPY = {
  TITLE: 'Traer desde un enlace',
  DESCRIPTION: 'Un Google Docs compartido o una página de Notion.',
  URL_LABEL: 'Enlace del documento',
  URL_PLACEHOLDER: 'https://docs.google.com/document/d/…',
  TOKEN_LABEL: 'Token de integración de Notion',
  TOKEN_HELP:
    'Crea una integración interna en Notion (Configuración > Integraciones), copia su token secreto y comparte la página con esa integración usando "Conectar con".',
  TOKEN_PLACEHOLDER: 'ntn_...',
  SUBMIT: 'Traer documento',
  SUBMITTING: 'Trayendo documento…',
  SUCCESS: 'Listo. Ahora elige la materia abajo para guardarlo.',
  ERROR_INVALID_URL: 'Solo se permiten enlaces HTTPS válidos de Google Docs o Notion.',
  ERROR_TOKEN_REQUIRED: 'Ingresa el token de tu integración de Notion para importar esta página.',
  ERROR_NOT_SHARED:
    'El documento no está compartido para lectura o la integración de Notion no tiene acceso.',
  ERROR_TOO_LARGE: 'El documento excede el tamaño máximo permitido.',
  ERROR_TOO_SHORT: 'El documento es demasiado corto: debe tener al menos 1 KB de texto.',
  ERROR_TIMEOUT: 'La descarga del documento tardó demasiado. Intenta de nuevo.',
  ERROR_GENERIC: 'No se pudo registrar el enlace. Verifica la URL e intenta de nuevo.',
} as const;

export const LAB_UPLOAD_COPY = {
  TITLE: 'Disponibilidad de laboratorios',
  DESCRIPTION:
    'Sube un .xlsx con los bloques ocupados: laboratorio, sede, dia, desde, hasta, motivo y fecha opcional.',
  FILE_LABEL: 'Archivo XLSX',
  SUBMIT_BUTTON: 'Subir disponibilidad',
  SUBMIT_BUSY: 'Subiendo…',
  ERROR_GENERIC: 'No se pudo procesar el archivo.',
  ERROR_NETWORK: 'Error de red al subir el archivo.',
  ROW_LABEL: 'Fila',
  SUCCESS_TITLE: 'Carga completada',
  ROWS_LABEL: 'Filas procesadas',
  LABS_LABEL: 'Laboratorios actualizados',
  WINDOWS_LABEL: 'Franjas libres',
  EXCEPTIONS_LABEL: 'Excepciones',
} as const;

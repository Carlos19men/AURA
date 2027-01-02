/** User-visible Spanish copy for the chat web application. */
export const APP_COPY = {
  BRAND_NAME: 'AURA Chat',
  BRAND_SUBTITLE: 'Asesoría UCAB',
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
  WORDMARK: 'AURA',
  TITLE: 'Bienvenido a AURA Chat',
  DESCRIPTION:
    'Inicia sesión con tu cuenta institucional UCAB para acceder a tus conversaciones privadas con AURA.',
  GOOGLE_SIGN_IN_BUTTON: 'Iniciar sesión con Google UCAB',
  LOGIN_HELP: 'Serás redirigido a Google y volverás automáticamente a tu conversación.',
  CONVERSATION_LINK: 'Ir a mi conversación',
} as const;

export const CONVERSATION_COPY = {
  TITLE: 'Tu conversación con AURA',
  LOAD_ERROR: 'No se pudo cargar tu conversación. Verifica tu conexión e intenta de nuevo.',
  EMPTY: 'Aún no hay mensajes. Escribe tu primera consulta.',
  EMPTY_GREETING: 'Hola',
  EMPTY_SUBTITLE: '¿En qué te puedo ayudar hoy con tus estudios en la UCAB?',
  SUGGESTIONS_LABEL: 'Sugerencias para empezar',
  SUGGESTION_RESOURCES: 'Recursos del campus',
  SUGGESTION_RESOURCES_PROMPT: '¿Qué recursos del campus están disponibles?',
  SUGGESTION_NOTES: 'Mis apuntes',
  SUGGESTION_NOTES_PROMPT: 'Ayúdame a consultar mis apuntes',
  SUGGESTION_LIBRARY: 'Horarios de biblioteca',
  SUGGESTION_LIBRARY_PROMPT: '¿Cuáles son los horarios de biblioteca?',
  MESSAGE_LIST_LABEL: 'Mensajes de la conversación',
  FORM_LABEL: 'Escribe un mensaje',
  INPUT_PLACEHOLDER: 'Escribe tu consulta aquí…',
  SENDING: 'AURA está preparando tu respuesta…',
  RECONCILING: 'Comprobando historial en el servidor…',
  SEND_BUTTON: 'Enviar',
  SEND_BUTTON_BUSY: 'Enviando…',
  COMPOSER_CHIPS_LABEL: 'Accesos rápidos',
  COMPOSER_CHIP_ATTACH: 'Adjuntar',
  COMPOSER_CHIP_RESOURCES: 'Recursos',
  COMPOSER_CHIP_NOTES: 'Mis apuntes',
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
  BACK_TO_ACCESS: 'Volver al inicio',
  CONSULT_SECTION_TITLE: 'Consulta tus apuntes privados',
  CONSULT_SECTION_DESCRIPTION:
    'Responde usando únicamente evidencia y citas verificables de tus apuntes en SyncNotes.',
  CONSULT_FORM_LABEL: 'Pregunta a tus apuntes',
  CONSULT_INPUT_PLACEHOLDER: 'Ej. ¿Qué dicen mis apuntes sobre serverless?',
  CONSULT_FILTER_TEACHER_LABEL: 'Docente (opcional)',
  CONSULT_FILTER_TERM_CUT_LABEL: 'Corte (opcional)',
  CONSULT_FILTER_TERM_CUT_ALL: 'Todos',
  CONSULT_FILTER_FROM_LABEL: 'Desde (opcional)',
  CONSULT_FILTER_TO_LABEL: 'Hasta (opcional)',
  CONSULT_BUTTON: 'Consultar apuntes',
  CONSULT_BUTTON_BUSY: 'Consultando apuntes…',
  CONSULTING: 'Consultando tus apuntes privados…',
  CONSULT_ERROR: 'No se pudo consultar tus apuntes. Tu pregunta se conservó; intenta de nuevo.',
  CONSULT_VALIDATION_ERROR:
    'La pregunta no es válida o supera el límite permitido. Tu pregunta se conservó; revísala e intenta de nuevo.',
  CONSULT_FORBIDDEN:
    'No tienes permiso para consultar ese material o recurso en SyncNotes. Tu pregunta se conservó.',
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
  CITATION_DOCUMENT_LABEL: 'Documento',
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
  SHARED_LIST_ERROR: 'No se pudieron cargar los apuntes compartidos.',
  SHARED_LIST_LOADING: 'Cargando apuntes compartidos…',
  SHARED_LIST_RETRY: 'Volver a intentar',
  UPLOAD_SECTION_TITLE: 'Subir archivo privado',
  UPLOAD_SECTION_DESCRIPTION:
    'Guarda un archivo privado en PDF o Excel (.xlsx) para usarlo en tus consultas. No se generan enlaces públicos.',
  UPLOAD_FILE_LABEL: 'Archivo privado (PDF o XLSX)',
  UPLOAD_PURPOSE_LABEL: 'Finalidad del archivo (opcional)',
  UPLOAD_PURPOSE_STUDY: 'Estudio general',
  UPLOAD_PURPOSE_ACADEMIC_SCHEDULE_IMPORT: 'Importación de horario académico',
  UPLOAD_PURPOSE_PRIVATE_STUDY: 'Estudio privado',
  UPLOAD_PURPOSE_ACADEMIC_NOTES: 'Apuntes académicos',
  UPLOAD_PURPOSE_COURSE_MATERIAL: 'Material de curso',
  UPLOAD_BUTTON: 'Subir archivo privado',
  UPLOAD_BUTTON_BUSY: 'Subiendo archivo…',
  UPLOADING: 'Subiendo archivo privado…',
  UPLOAD_SUCCESS_TITLE: 'Archivo privado guardado',
  UPLOAD_RESULT_ID_LABEL: 'ID de documento',
  UPLOAD_RESULT_NAME_LABEL: 'Nombre',
  UPLOAD_RESULT_SIZE_LABEL: 'Tamaño',
  UPLOAD_RESULT_EXPIRES_LABEL: 'Vencimiento',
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
  IMPORT_SECTION_TITLE: 'Importar apuntes a SyncNotes',
  IMPORT_SECTION_DESCRIPTION:
    'Registra tu documento privado en SyncNotes y consulta el estado de la operación asíncrona sin volver a importarlo.',
  IMPORT_SELECTED_DOCUMENT_LABEL: 'Archivo seleccionado',
  IMPORT_NO_DOCUMENT_SELECTED:
    'Selecciona un archivo desde Mis archivos para iniciar la importación.',
  IMPORT_SUBJECT_ID_LABEL: 'Materia',
  IMPORT_SUBJECT_PLACEHOLDER: 'Selecciona una materia',
  IMPORT_PERIOD_ID_LABEL: 'Período',
  IMPORT_PERIOD_PLACEHOLDER: 'Selecciona un período',
  IMPORT_OPTIONS_LOADING: 'Cargando materias y períodos…',
  IMPORT_OPTIONS_EMPTY: 'No hay materias ni períodos disponibles por ahora.',
  IMPORT_OPTIONS_ERROR: 'No se pudieron cargar las materias y períodos. Intenta de nuevo.',
  IMPORT_OPTIONS_RETRY: 'Reintentar',
  IMPORT_PURPOSE_LABEL: 'Finalidad de importación (opcional)',
  IMPORT_NRC_LABEL: 'NRC (opcional)',
  IMPORT_TEACHER_LABEL: 'Docente (opcional)',
  IMPORT_TERM_CUT_LABEL: 'Corte (opcional)',
  IMPORT_TERM_CUT_PLACEHOLDER: 'Sin corte',
  IMPORT_TOPIC_LABEL: 'Tema (opcional)',
  IMPORT_BUTTON: 'Importar apuntes',
  IMPORT_BUTTON_BUSY: 'Importando apuntes…',
  IMPORT_CREATING: 'Registrando importación de apuntes…',
  IMPORT_REFRESHING: 'Actualizando estado de la importación…',
  IMPORT_REFRESH_BUTTON: 'Actualizar estado',
  IMPORT_REFRESH_BUTTON_BUSY: 'Actualizando estado…',
  IMPORT_LIST_HEADING: 'Estado de importaciones',
  IMPORT_LIST_EMPTY: 'Aún no has registrado importaciones de apuntes en esta conversación.',
  IMPORT_OPERATION_LABEL: 'Operación',
  IMPORT_MATERIAL_LABEL: 'Material',
  IMPORT_ERROR_DETAIL_LABEL: 'Motivo',
  IMPORT_STATUS_QUEUED: 'Pendiente',
  IMPORT_STATUS_PROCESSING: 'Procesando',
  IMPORT_STATUS_SUCCEEDED: 'Completada',
  IMPORT_STATUS_FAILED: 'Fallida',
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
  IMPORT_FORBIDDEN:
    'No tienes permiso para realizar esta operación en SyncNotes. Tus datos se conservaron.',
  IMPORT_UNAVAILABLE: 'El servicio SyncNotes no está disponible temporalmente. Intenta más tarde.',
  IMPORT_TIMEOUT: 'SyncNotes tardó demasiado en responder. Intenta nuevamente en unos momentos.',
  IMPORT_NOT_CONFIGURED:
    'La integración de importación con SyncNotes no está configurada en el servidor en este momento.',
  IMPORT_CONVERSATION_GONE:
    'No se encontró la conversación actual. Tus datos se conservaron; intenta de nuevo para iniciar otra.',
  RESOURCES_SECTION_TITLE: 'Recursos institucionales orientativos',
  RESOURCES_SECTION_DESCRIPTION:
    'Consulta laboratorios, bibliotecas y salas de estudio registrados en SyncAcademia. Los horarios son únicamente orientativos y no garantizan disponibilidad ni reservas.',
  RESOURCES_KIND_LABEL: 'Tipo de recurso',
  RESOURCES_KIND_ALL: 'Todos',
  RESOURCES_KIND_LABORATORY: 'Laboratorio',
  RESOURCES_KIND_LIBRARY: 'Biblioteca',
  RESOURCES_KIND_STUDY_ROOM: 'Sala de estudio',
  RESOURCES_CAMPUS_LABEL: 'Sede / campus (opcional)',
  RESOURCES_CAMPUS_PLACEHOLDER: 'Ej. Guayana',
  RESOURCES_CAPABILITY_LABEL: 'Capacidad o equipamiento (opcional)',
  RESOURCES_CAPABILITY_PLACEHOLDER: 'Ej. pc_linux, wifi, pizarra',
  RESOURCES_BUTTON: 'Consultar recursos',
  RESOURCES_BUTTON_BUSY: 'Consultando recursos…',
  RESOURCES_LOADING: 'Consultando recursos institucionales…',
  RESOURCES_EMPTY: 'No hay recursos para los filtros',
  RESOURCES_RESULTS_HEADING: 'Resultados orientativos',
  RESOURCES_CAMPUS_FIELD: 'Campus',
  RESOURCES_LOCATION_FIELD: 'Ubicación',
  RESOURCES_CAPACITY_FIELD: 'Capacidad',
  RESOURCES_CAPABILITIES_FIELD: 'Capacidades',
  RESOURCES_WINDOWS_FIELD: 'Horarios semanales orientativos',
  RESOURCES_WINDOWS_EMPTY: 'Sin horario semanal registrado.',
  RESOURCES_CONDITIONS_FIELD: 'Condiciones de uso',
  RESOURCES_EXCEPTIONS_FIELD: 'Excepciones conocidas',
  RESOURCES_CONFIRMATION_NOTICE:
    'Aviso obligatorio: confirma presencialmente el horario y la disponibilidad real en el sitio antes de asistir.',
  RESOURCES_SOURCE_HEADING: 'Fuente de referencia',
  RESOURCES_SOURCE_TITLE_FIELD: 'Documento / guía',
  RESOURCES_SOURCE_VERSION_FIELD: 'Versión',
  RESOURCES_SOURCE_VALIDITY_FIELD: 'Vigencia',
  RESOURCES_SOURCE_VALIDITY_OPEN: 'Sin fecha de cierre',
  RESOURCES_SOURCE_SCOPE_FIELD: 'Alcance de validación',
  RESOURCES_SOURCE_SCOPE_PROJECT: 'Revisión de proyecto',
  RESOURCES_SOURCE_SCOPE_INSTITUTIONAL: 'Documento institucional',
  RESOURCES_WARNINGS_HEADING: 'Advertencias de la consulta',
  RESOURCES_COVERAGE_LABEL: 'Cobertura de la consulta',
  RESOURCES_COVERAGE_COMPLETE: 'Completa',
  RESOURCES_COVERAGE_PARTIAL: 'Parcial',
  RESOURCES_MISSING_FIELDS_LABEL: 'Datos faltantes',
  RESOURCES_WARNING_UNVERIFIED_SOURCE:
    'Fuente no verificada institucionalmente: trata esta ficha solo como referencia preliminar.',
  RESOURCES_WARNING_EXPIRED_REFERENCE:
    'Esta referencia está vencida. Sus horarios no se muestran como disponibilidad actual; confirma presencialmente antes de asistir.',
  RESOURCES_WARNING_STALE_REVIEW:
    'La última revisión de esta referencia tiene más de 30 días. Está pendiente de actualización; verifica la información en el campus.',
  RESOURCES_ERROR_FORBIDDEN:
    'No tienes permiso para consultar los recursos institucionales en SyncAcademia.',
  RESOURCES_ERROR_UNAVAILABLE:
    'El servicio SyncAcademia no está disponible temporalmente. Intenta más tarde.',
  RESOURCES_ERROR_TIMEOUT:
    'La consulta a SyncAcademia tardó demasiado en responder. Intenta de nuevo en unos momentos.',
  RESOURCES_ERROR_VALIDATION:
    'Los filtros ingresados no son válidos. Revisa los campos e intenta de nuevo.',
  RESOURCES_ERROR_GENERIC:
    'No se pudieron consultar los recursos institucionales. Verifica tu conexión e intenta de nuevo.',
} as const;

export const NOT_FOUND_COPY = {
  TITLE: 'Página no encontrada',
  DESCRIPTION: 'La ruta que buscas no existe en AURA Chat.',
  BACK_HOME: 'Volver al inicio',
} as const;

export const SIDEBAR_COPY = {
  LOGO_ALT: 'UCAB Guayana',
  MARK_LABEL: 'A',
  LIST_HEADING: 'Chats',
  SEARCH_LABEL: 'Buscar conversación',
  SEARCH_PLACEHOLDER: 'Buscar conversación',
  SEARCH_EMPTY: 'No se encontraron conversaciones.',
  GROUP_TODAY: 'Hoy',
  GROUP_THIS_WEEK: 'Esta semana',
  GROUP_EARLIER: 'Antes',
  REGION_LABEL: 'Navegación y materiales del chat',
  OPEN_MENU_LABEL: 'Abrir menú de navegación',
  CLOSE_MENU_LABEL: 'Cerrar menú de navegación',
  ACTIONS_HEADING: 'Secciones y materiales',
  CHAT_BUTTON: 'Chat de asesoría',
  NEW_CHAT_BUTTON: 'Nuevo chat',
  ADD_NOTES_BUTTON: 'Mis apuntes',
  NEW_MATERIAL_BUTTON: 'Subir archivo',
  RESOURCES_BUTTON: 'Recursos',
  AGENDA_BUTTON: 'Mi agenda',
  HISTORY_HEADING: 'Historial de chats',
  HISTORY_NAV_LABEL: 'Historial de conversaciones',
  HISTORY_EMPTY: 'Aún no tienes conversaciones.',
  UNTITLED_CONVERSATION: 'Nueva conversación',
} as const;

export const NOTES_PAGE_COPY = {
  TITLE: 'Mis apuntes',
  SUBTITLE:
    'Sube tu PDF o XLSX, incorpóralo a SyncNotes y consulta tus apuntes privados con citas verificables.',
  BACK_TO_CHAT: 'Volver al chat',
} as const;

export const MATERIALS_PAGE_COPY = {
  TITLE: 'Subir archivo privado',
  SUBTITLE: 'Guarda un PDF o XLSX. Para consultarlo como apunte, continúa en Mis apuntes.',
  CONTINUE_TO_NOTES: 'Incorporar como apunte',
  BACK_TO_CHAT: 'Volver al chat',
} as const;

export const MATERIALS_LIST_COPY = {
  TITLE: 'Mis archivos',
  DESCRIPTION: 'Archivos privados que has subido a tu cuenta.',
  LOADING: 'Cargando tus archivos…',
  EMPTY: 'Aún no has subido archivos privados.',
  ERROR: 'No se pudieron cargar tus archivos. Intenta de nuevo.',
  RETRY: 'Reintentar',
  LOAD_MORE: 'Cargar más',
  LOAD_MORE_BUSY: 'Cargando más…',
  COLUMN_NAME: 'Nombre',
  COLUMN_TYPE: 'Tipo',
  COLUMN_DATE: 'Fecha',
  COLUMN_STATUS: 'Estado',
  COLUMN_ACTIONS: 'Acciones',
  TYPE_PDF: 'PDF',
  TYPE_XLSX: 'Excel (.xlsx)',
  TYPE_OTHER: 'Archivo',
  STATUS_AVAILABLE: 'Disponible',
  IMPORT_BUTTON: 'Importar como apunte',
  DELETE_BUTTON: 'Eliminar',
  DELETE_DIALOG_TITLE: 'Eliminar archivo',
  DELETE_DIALOG_FILE_PREFIX: '¿Deseas eliminar',
  DELETE_DIALOG_DESCRIPTION:
    'Este archivo privado se eliminará de forma permanente y ya no podrás descargarlo ni volver a importarlo.',
  DELETE_DIALOG_NOTES_IMPACT:
    'Los apuntes que ya fueron importados en SyncNotes no se eliminarán y seguirán disponibles en tus consultas.',
  DELETE_DIALOG_CANCEL: 'Cancelar',
  DELETE_DIALOG_CONFIRM: 'Eliminar archivo',
  DELETE_DIALOG_BUSY: 'Eliminando…',
  DELETE_ERROR: 'No se pudo eliminar el archivo. Intenta de nuevo.',
} as const;

export const RESOURCES_PAGE_COPY = {
  TITLE: 'Recursos académicos',
  SUBTITLE:
    'Consulta laboratorios, bibliotecas y salas de estudio con su fuente, vigencia y advertencias.',
  BACK_TO_CHAT: 'Volver al chat',
} as const;

export const AGENDA_PAGE_COPY = {
  TITLE: 'Mi agenda semanal',
  SUBTITLE: 'Clases confirmadas en horario de Caracas (VET, UTC-4).',
  BACK_TO_CHAT: 'Volver al chat',
  PERIOD_LABEL: 'Período académico',
  PREV_WEEK_BUTTON: 'Semana anterior',
  CURRENT_WEEK_BUTTON: 'Semana actual',
  NEXT_WEEK_BUTTON: 'Semana siguiente',
  WEEK_RANGE_LABEL: 'Rango semanal',
  TIME_ZONE_NOTICE: 'Horario mostrado en America/Caracas (UTC-4).',
  LOADING: 'Cargando tu agenda semanal…',
  EMPTY_WEEK_TITLE: 'Sin clases esta semana',
  EMPTY_WEEK_MESSAGE:
    'No tienes clases programadas para la semana seleccionada en este período.',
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
} as const;

export const CANVAS_COPY = {
  TITLE: 'Conexión con Canvas',
  DESCRIPTION: 'Sincroniza tus tareas con fecha de entrega de Módulo 7 en tu agenda semanal.',
  STEPS_LABEL: 'Pasos para obtener tu token:',
  STEPS_TEXT: 'Canvas > Cuenta > Configuración > Nuevo token de acceso',
  PRIVACY_NOTE: 'Tu token se almacena cifrado y puedes desconectarlo en cualquier momento.',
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
  ERROR_INVALID_TOKEN: 'Canvas rechazó el token ingresado. Verifica que esté vigente e intenta de nuevo.',
  ERROR_UNAVAILABLE: 'Canvas no está disponible temporalmente. Intenta más tarde.',
  ERROR_GENERIC: 'No se pudo completar la operación con Canvas. Intenta de nuevo.',
  ERROR_LOAD_STATUS: 'No se pudo consultar el estado de conexión con Canvas.',
} as const;

export const GOOGLE_CALENDAR_COPY = {
  TITLE: 'Google Calendar',
  DESCRIPTION:
    'Escribe tus clases confirmadas y entregas de Canvas en un calendario creado por AURA.',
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
  CALENDAR_LABEL: 'Calendario',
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
  RETURN_ERROR_MESSAGE:
    'No se pudo completar la conexión con Google Calendar. Intenta de nuevo.',
  RETURN_UNAVAILABLE_MESSAGE:
    'Google Calendar no está disponible en este momento. Intenta más tarde.',
  ERROR_UNAVAILABLE: 'Google Calendar no está disponible temporalmente. Intenta más tarde.',
  ERROR_GENERIC: 'No se pudo completar la operación con Google Calendar. Intenta de nuevo.',
  ERROR_LOAD_STATUS: 'No se pudo consultar el estado de conexión con Google Calendar.',
} as const;

export const EVALUATION_PLAN_COPY = {
  TITLE: 'Plan de evaluación (PDF)',
  DESCRIPTION:
    'Sube el PDF del plan de evaluación de una materia, revisa y edita las fechas extraídas antes de confirmarlas.',
  FILE_LABEL: 'PDF del plan de evaluación',
  EXTRACT_BUTTON: 'Extraer evaluaciones',
  EXTRACT_BUSY: 'Extrayendo evaluaciones…',
  COURSE_NAME_LABEL: 'Nombre de la materia',
  COURSE_NAME_PLACEHOLDER: 'Ej. Computación en la Nube',
  COLUMN_TITLE: 'Evaluación',
  COLUMN_DATE: 'Fecha',
  COLUMN_TIME: 'Hora (opcional)',
  COLUMN_WEIGHT: 'Peso % (opcional)',
  COLUMN_ACTIONS: 'Acciones',
  ADD_ROW_BUTTON: 'Agregar evaluación',
  REMOVE_ROW_BUTTON: 'Quitar',
  CONFIRM_BUTTON: 'Confirmar plan',
  CONFIRM_BUSY: 'Guardando plan…',
  DISCARD_BUTTON: 'Descartar borrador',
  CONFIRM_DISABLED_HINT: 'Completa el nombre de la materia, título y fecha de cada fila para confirmar.',
  CONFIRMED_HEADING: 'Planes confirmados',
  CONFIRMED_EMPTY: 'Aún no tienes planes de evaluación confirmados.',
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
  ISSUE_NO_EVALUATIONS_FOUND: 'No se encontraron evaluaciones en el PDF. Puedes agregarlas manualmente.',
  ERROR_LOAD_PLANS: 'No se pudieron cargar tus planes de evaluación.',
  ERROR_UPLOAD: 'No se pudo subir el PDF del plan de evaluación. Intenta de nuevo.',
  ERROR_EXTRACT: 'No se pudieron extraer las evaluaciones del PDF. Intenta de nuevo.',
  ERROR_SAVE: 'No se pudo guardar el plan de evaluación. Revisa los datos e intenta de nuevo.',
  ERROR_DELETE: 'No se pudo eliminar el plan de evaluación. Intenta de nuevo.',
  ERROR_INVALID_FILE: 'Selecciona un archivo PDF válido antes de extraer.',
} as const;

export const CONVERSATION_HEADER_COPY = {
  SUBTITLE: 'Consulta y asesoría estudiantil · UCAB',
} as const;

export const CAMPUS_PANEL_COPY = {
  TITLE: 'En el campus',
  LOADING: 'Cargando recursos del campus…',
  EMPTY: 'No hay recursos registrados por ahora.',
  ERROR: 'No se pudieron cargar los recursos del campus.',
  KIND_LABORATORY: 'Laboratorio',
  KIND_LIBRARY: 'Biblioteca',
  KIND_STUDY_ROOM: 'Sala de estudio',
  VIEW_ALL_LINK: 'Ver todos los recursos',
  WARNING_EXPIRED_REFERENCE: 'Vencido: confirma en el sitio',
  WARNING_STALE_REVIEW: 'Revisión pendiente',
} as const;

export const NOTION_SAVED_COPY = {
  SAVED: 'Tu token de Notion está guardado y cifrado.',
  REPLACE: 'Cambiar token',
} as const;

export const STUDY_GUIDE_COPY = {
  TITLE: 'Guía de estudio',
  DESCRIPTION:
    'Selecciona entre 1 y 8 apuntes (tuyos o compartidos contigo) para generar una guía consolidada en Markdown.',
  LOADING: 'Cargando apuntes disponibles…',
  EMPTY: 'No tienes apuntes disponibles todavía.',
  LOAD_ERROR: 'No se pudieron cargar los apuntes disponibles.',
  RETRY: 'Volver a intentar',
  OWNED_BADGE: 'Mío',
  SHARED_BADGE: 'Compartido',
  CONTRIBUTED_BY: 'Aportado por',
  TITLE_LABEL: 'Título (opcional)',
  TITLE_PLACEHOLDER: 'Ej. Guía parcial 1',
  GENERATE_BUTTON: 'Generar guía',
  GENERATE_BUSY: 'Generando guía…',
  GENERATE_ERROR: 'No se pudo generar la guía de estudio. Intenta de nuevo.',
  SELECT_MIN_ERROR: 'Selecciona al menos un apunte para generar la guía.',
  SELECT_MAX_ERROR: 'Puedes seleccionar hasta 8 apuntes por guía.',
  TRUNCATED_NOTICE:
    'Parte del contenido de los apuntes fue recortado para respetar el límite de generación.',
  DOWNLOAD_BUTTON: 'Descargar .md',
  NOTION_HEADING: 'Publicar en Notion',
  NOTION_EXPLANATION:
    'Crea una página hija en tu espacio de Notion usando la API oficial. Tu token se guarda cifrado para no pedirlo de nuevo y puedes olvidarlo cuando quieras.',
  NOTION_URL_LABEL: 'URL de la página padre en Notion',
  NOTION_URL_PLACEHOLDER: 'https://www.notion.so/...',
  NOTION_TOKEN_LABEL: 'Token de integración de Notion',
  NOTION_TOKEN_PLACEHOLDER: 'ntn_...',
  NOTION_PUBLISH_BUTTON: 'Publicar en Notion',
  NOTION_PUBLISH_BUSY: 'Publicando…',
  NOTION_VALIDATION_ERROR: 'Ingresa la URL de la página padre y tu token de Notion.',
  NOTION_UNAUTHORIZED_ERROR:
    'Notion rechazó el acceso: revisa el token y que la página esté compartida con la integración.',
  NOTION_PUBLISH_ERROR: 'No se pudo publicar la guía en Notion. Verifica el enlace y el token.',
  NOTION_SUCCESS_PREFIX: 'Guía publicada en Notion:',
  NOTION_OPEN_LINK: 'Abrir página en Notion',
} as const;

export const RECORDING_COPY = {
  VOCABULARY_LABEL: 'Materia y términos clave (opcional)',
  VOCABULARY_PLACEHOLDER: 'Estructuras de datos, Dijkstra, árbol AVL',
  TITLE: 'Apuntes desde audio',
  DESCRIPTION:
    'Sube una grabación de clase (MP3, M4A, WAV, OGG u OPUS, hasta 200 MB) para transcribirla y generar apuntes estructurados.',
  FILE_LABEL: 'Grabación de clase (MP3, M4A, WAV, OGG u OPUS)',
  SUBMIT_BUTTON: 'Transcribir',
  SUBMIT_BUSY: 'Subiendo y transcribiendo…',
  PROGRESS_UPLOADING: 'Subiendo grabación de audio…',
  PROGRESS_PROCESSING: 'Transcribiendo y estructurando tus apuntes… Esto puede tardar varios minutos.',
  TRUNCATED_NOTICE:
    'La transcripción alcanzó el límite máximo de longitud y fue truncada.',
  DOWNLOAD_BUTTON: 'Descargar .md',
  USE_IN_SYNCNOTES_BUTTON: 'Usar en SyncNotes',
  SELECTED_SUCCESS: 'Apuntes seleccionados en el panel de importación de SyncNotes.',
  ERROR_NO_FILE: 'Selecciona una grabación de audio antes de transcribir.',
  ERROR_UNSUPPORTED: 'Solo se permiten grabaciones MP3, M4A, WAV, OGG u OPUS.',
  ERROR_SIGNATURE: 'El archivo no parece ser una grabación de audio válida.',
  ERROR_TOO_LARGE: 'La grabación supera el límite máximo de 200 MB.',
  ERROR_IN_PROGRESS: 'Ya tienes una transcripción de audio en curso. Espera a que termine.',
  ERROR_NOT_CONFIGURED: 'El servicio de transcripción no está configurado en el servidor.',
  ERROR_GENERIC: 'No se pudo transcribir la grabación. Intenta de nuevo.',
} as const;

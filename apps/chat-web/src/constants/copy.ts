/** User-visible Spanish copy for the chat web application. */
export const APP_COPY = {
  BRAND_NAME: 'AURA Chat',
  SKIP_TO_MAIN: 'Saltar al contenido principal',
  LOADING_MESSAGES: 'Cargando tu conversación…',
  RETRY_BUTTON: 'Reintentar',
  GENERIC_ERROR_TITLE: 'Ocurrió un error inesperado',
  GENERIC_ERROR_MESSAGE: 'No se pudo mostrar esta vista. Recarga la página o intenta de nuevo.',
} as const;

export const ACCESS_COPY = {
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
  MESSAGE_LIST_LABEL: 'Mensajes de la conversación',
  FORM_LABEL: 'Escribe un mensaje',
  INPUT_PLACEHOLDER: 'Escribe tu consulta aquí…',
  SENDING: 'Enviando mensaje…',
  RECONCILING: 'Comprobando historial en el servidor…',
  SEND_BUTTON: 'Enviar',
  SEND_BUTTON_BUSY: 'Enviando…',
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
  LLM_TIMEOUT:
    'El asistente AURA tardó demasiado en responder. Intenta de nuevo en unos momentos.',
  LLM_PROVIDER_AUTH_ERROR:
    'El proveedor de IA rechazó las credenciales configuradas en el servidor. Intenta más tarde.',
  LLM_PROVIDER_UNAVAILABLE:
    'El asistente AURA no está disponible temporalmente. Intenta de nuevo más tarde.',
  LLM_EMPTY_RESPONSE:
    'El asistente AURA devolvió una respuesta vacía. Reformula tu consulta e intenta de nuevo.',
  AGENT_MAX_STEPS_EXCEEDED:
    'El asistente superó el límite de pasos permitidos para responder. Reformula tu consulta e intenta de nuevo.',
  AGENT_EXECUTION_FAILED:
    'El asistente AURA no pudo completar la respuesta. Intenta de nuevo.',
  SESSION_EXPIRED: 'Tu sesión expiró o no está activa. Necesitas una sesión válida para continuar.',
  SESSION_EXPIRED_SEND:
    'Tu sesión expiró o no está activa. Se ocultó el historial anterior y tu texto se conservó para que puedas copiarlo; al revalidar la sesión se descartará el borrador por seguridad.',
  AUTHOR_USER: 'Tú',
  AUTHOR_ASSISTANT: 'AURA',
  AUTHOR_SYSTEM: 'Sistema',
  BACK_TO_ACCESS: 'Volver al inicio',
} as const;

export const NOT_FOUND_COPY = {
  TITLE: 'Página no encontrada',
  DESCRIPTION: 'La ruta que buscas no existe en AURA Chat.',
  BACK_HOME: 'Volver al inicio',
} as const;

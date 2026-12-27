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
  LOGIN_HELP: 'Al completar el inicio de sesión, vuelve a esta página y entra a tu conversación.',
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
  SEND_BUTTON: 'Enviar',
  SEND_BUTTON_BUSY: 'Enviando…',
  SEND_ERROR: 'No se pudo enviar el mensaje. Tu texto se conservó; intenta de nuevo.',
  SEND_VALIDATION_ERROR:
    'El mensaje no es válido o supera el límite permitido. Tu texto se conservó; revísalo e intenta de nuevo.',
  CONVERSATION_GONE:
    'No se encontró la conversación actual. Tu texto se conservó; intenta enviar de nuevo para iniciar otra.',
  SESSION_EXPIRED: 'Tu sesión expiró o no es válida. Inicia sesión de nuevo para continuar.',
  SESSION_LOGIN_LINK: 'Iniciar sesión con Google UCAB',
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

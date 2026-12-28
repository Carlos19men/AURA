# Chat Web (`apps/chat-web`)

Aplicación web de chat de AURA construida con React 19, TypeScript y Vite.

## Requisitos

- Node.js 22 o superior
- npm (workspaces desde la raíz del monorepo)

## Instalación

Desde la raíz del repositorio:

```powershell
npm install
```

## Variables de entorno

No se requiere ningún archivo `.env` para arrancar en desarrollo. Puedes copiar `.env.example` a
`.env` si necesitas cambiar la URL destino del proxy hacia `chat-api`:

- `VITE_CHAT_API_URL`: URL base HTTP/HTTPS de `chat-api` (por defecto `http://localhost:3001`).
  Se utiliza como destino del proxy `/api` de Vite (`server.proxy` y `preview.proxy`) y para
  construir el enlace de inicio de sesión con Google (`${VITE_CHAT_API_URL}/auth/google`).
  No se exponen secretos ni credenciales al navegador.

## Ejecución

Desde `apps/chat-web`:

```powershell
# Desarrollo (puerto fijo 5173)
npm run dev

# Compilar y verificar tipos
npm run build

# Previsualizar build de producción
npm run preview
```

## Conexión con `chat-api` (CHAT-07)

La vista `/conversation` consume los endpoints reales de `chat-api` (CHAT-05 y CHAT-06):

- **Proxy de mismo origen (`/api`)**: el navegador llama a rutas relativas `/api/...` con
  `credentials: 'same-origin'`, y Vite (`server.proxy` y `preview.proxy`) reenvía hacia
  `VITE_CHAT_API_URL` eliminando el prefijo `/api`. Esto evita cambios de CORS y permite enviar
  la cookie `HttpOnly` `aura_session` emitida en `localhost`.
- **Flujo OAuth de inicio de sesión**: el CTA **Iniciar sesión con Google UCAB** en `/` navega a
  `${VITE_CHAT_API_URL}/auth/google`. Tras autenticar con Google, `chat-api` emite/rota la cookie
  `HttpOnly` `aura_session` (`Path=/`), limpia las cookies transitorias de OAuth y redirige con
  `302` al destino fijo `${CHAT_WEB_URL}/conversation` (`http://localhost:5173/conversation` por
  defecto). En desarrollo local, abre tanto `chat-web` (`http://localhost:5173`) como `chat-api`
  (`http://localhost:3001`) usando el mismo hostname `localhost` (no mezclar con `127.0.0.1`) para
  que el navegador comparta la cookie de sesión y el proxy `/api` la reenvíe.
- **Continuidad tras recarga**: al abrir `/conversation`, se consulta `GET /conversations`
  (ordenadas por `updatedAt` descendente) y se carga el detalle de la conversación más reciente
  con `GET /conversations/:conversationId`. Si no existe ninguna conversación, se crea con
  `POST /conversations` al enviar el primer mensaje (`POST /conversations/:conversationId/messages`).
- **Prevención de duplicados y reconciliación**: durante un envío en curso se mantiene un candado
  síncrono (`ref`), se deshabilita el botón y el campo pasa a solo lectura. Ante un error de red,
  timeout o respuesta `5xx`, la interfaz consulta nuevamente la conversación en el servidor para
  comprobar si el mensaje quedó persistido sin inventar persistencia local. Si dicha consulta de
  reconciliación también falla y el estado queda incierto, se bloquean nuevos envíos (`POST`) y se
  ofrece la acción **Comprobar historial** (`GET`) para verificar antes de reenviar; si se confirma
  que no se guardó, el texto redactado se conserva íntegro para reintentar.
- **Sesión expirada (`401`)**: cualquier respuesta `401` limpia y oculta inmediatamente el
  historial privado en memoria, bloquea nuevos envíos (`POST`) tanto en la UI como en el hook,
  muestra una alerta accesible con opción de revalidar la sesión (**Reintentar** vía `GET`) y
  conserva el borrador redactado en modo solo lectura para copiarlo antes de revalidar; al pulsar
  **Reintentar**, el borrador se descarta antes de recargar para evitar fugas entre cuentas.

## Respuesta del asistente Gemini y errores explícitos (CHAT-08)

- **Envelope de envío**: `POST /conversations/:conversationId/messages` devuelve
  `{ userMessage, assistantMessage, agentRun }`. Al completarse, `chat-web` añade, ordena y
  deduplica ambos mensajes (`USER` y `ASSISTANT`) para mostrar de inmediato la respuesta de AURA.
  Recargar la página lee el historial persistido mediante `GET /conversations/:conversationId` sin
  reenviar `POST` ni volver a invocar a Gemini.
- **Errores explícitos del proveedor LLM**: códigos como `LLM_NOT_CONFIGURED` (`503`),
  `LLM_QUOTA_EXCEEDED` (`429`), `LLM_TIMEOUT` (`504`), `LLM_PROVIDER_AUTH_ERROR` (`502`),
  `LLM_PROVIDER_UNAVAILABLE` (`502`), `LLM_EMPTY_RESPONSE` (`502`) y `AGENT_EXECUTION_FAILED` se
  muestran explícitamente en español. Como el backend puede haber persistido el mensaje `USER` y un
  `AgentRun` en estado `FAILED`, el cliente reconcilia mediante `GET` para mostrar el mensaje
  persistido (limpiando el borrador si ya se guardó para evitar duplicados) sin ocultar el error ni
  declarar éxito falso; si el `GET` de reconciliación también falla, bloquea nuevos envíos hasta
  pulsar **Comprobar historial**.
- **Credenciales solo en backend**: `chat-web` nunca contiene ni recibe `GEMINI_API_KEY`. Las
  claves reales de Gemini y Google OAuth se configuran únicamente de forma local en
  `apps/chat-api/.env` y nunca se versionan en Git.

## Pruebas y verificación

Desde `apps/chat-web`:

```powershell
npm run build
npm run lint
npm test
```

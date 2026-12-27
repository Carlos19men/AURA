# Chat API (`apps/chat-api`)

Base del servicio de chat de AURA construida con NestJS 12 (ESM).

## Requisitos

- Node.js 22 o superior
- npm (workspaces desde la raíz del monorepo)
- PostgreSQL (solo para migraciones y pruebas `test:db`; el servicio y `GET /health` arrancan sin
  base de datos)

## Instalación

Desde la raíz del repositorio:

```powershell
npm install
```

## Variables de entorno

No se requiere ningún archivo `.env` ni credenciales para arrancar en desarrollo. Puedes copiar
`.env.example` a `.env` si necesitas personalizar alguna variable:

- `PORT`: puerto HTTP (opcional, entero entre `1` y `65535`, por defecto `3001`).
- `CHAT_DATABASE_URL`: cadena de conexión PostgreSQL exclusiva de `chat-api` (opcional para
  arranque y `GET /health`, nunca usar `DATABASE_URL` que pertenece a Grupo 1).
- `GOOGLE_CLIENT_ID`: opcional; sin cliente/secreto el servicio arranca y `GET /health` responde,
  pero las rutas `/auth/google*` responden `503`.
- `GOOGLE_CLIENT_SECRET`: opcional; se mantiene únicamente en el backend.
- `GOOGLE_REDIRECT_URI`: opcional, por defecto `http://localhost:3001/auth/google/callback`.
- `GOOGLE_ALLOWED_HD`: dominio alojado (`hd`) exacto permitido para cuentas UCAB (sin valor por
  defecto). Si falta, el callback verifica el token pero lo rechaza incluyendo `receivedHd` en
  `details`.
- `GEMINI_API_KEY`: clave de API de Gemini (opcional para arranque y pruebas con doble; solo se
  lee en backend, se envía por encabezado `x-goog-api-key` y nunca se expone en el cliente, logs ni
  repositorio). Sin esta clave, enviar mensajes responde `503` (`LLM_NOT_CONFIGURED`).
- `GEMINI_MODEL`: modelo de Gemini a invocar (opcional, por defecto `gemini-3.5-flash-lite`).
- `GEMINI_TIMEOUT_MS`: límite de tiempo por ejecución en milisegundos (opcional, `1000`–`120000`,
  por defecto `20000`).
- `GEMINI_MAX_CONTEXT_MESSAGES`: máximo de mensajes recientes enviados como contexto al modelo
  (opcional, `1`–`100`, por defecto `20`).
- `GEMINI_MAX_CONTEXT_CHARS`: máximo total de caracteres enviados como contexto al modelo
  (opcional, `500`–`200000`, por defecto `24000`).
- `GEMINI_MAX_STEPS`: máximo de pasos del ciclo de ejecución del agente (opcional, `1`–`10`, por
  defecto `3`).
- `GEMINI_MAX_OUTPUT_TOKENS`: máximo de tokens de salida por respuesta (opcional, `64`–`8192`, por
  defecto `1024`).

## Autenticación con Google (CHAT-04)

El inicio de sesión usa `google-auth-library` (`OAuth2Client`) con flujo *authorization code* y
scopes exactos `openid`, `email` y `profile`:

1. En **Google Cloud Console**, crea un cliente OAuth 2.0 de tipo **Aplicación web**.
2. Configura la URI de redirección autorizada `http://localhost:3001/auth/google/callback` (o el
   valor de `GOOGLE_REDIRECT_URI`).
3. Coloca `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en `apps/chat-api/.env` (nunca en el
   frontend ni en Git).
4. Inicia el flujo visitando `GET http://localhost:3001/auth/google`. El servicio guarda `state` y
   `nonce` en cookies `HttpOnly`, `SameSite=Lax` (con `Secure` solo en producción) acotadas a
   `/auth/google`, y redirige a Google.
5. Google redirige a `GET /auth/google/callback`, donde se valida `state` en tiempo constante, se
   intercambia el código, se verifica el ID token (firma, emisor, audiencia y expiración), se
   exige `nonce` coincidente, `email_verified: true` y `hd` igual a `GOOGLE_ALLOWED_HD`.

### Verificar el valor real de `hd`

Verificado el 2026-12-23 con una cuenta de estudiante real: el `hd` es `est.ucab.edu.ve`. La
comparación es exacta, así que las cuentas de otros dominios (incluido `ucab.edu.ve`) se rechazan.

Para volver a comprobarlo, deja `GOOGLE_ALLOWED_HD` vacío: el callback responderá `403` con
`GOOGLE_AUTH_ALLOWED_HD_UNSET` e incluirá únicamente `details.receivedHd`.

## Sesiones AURA y cierre de sesión (CHAT-05)

Tras completar `GET /auth/google/callback`, el servicio emite una sesión opaca propia:

- **Token y almacenamiento**: 32 bytes aleatorios en `base64url`. Solo se persiste su hash SHA-256
  en la tabla `sessions`; el token nunca se incluye en el cuerpo JSON ni se envían tokens de Google
  al cliente ni a Grupo 1.
- **Duración**: 8 horas (`SESSION_LIFETIME_HOURS`).
- **Cookie `aura_session`**:
  - Local (`NODE_ENV !== 'production'`): `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=28800`.
  - Despliegue (`NODE_ENV === 'production'`): los mismos atributos más `Secure`.
- **Rotación en login**: si la petición del callback ya trae una cookie de sesión previa, esa
  sesión se revoca antes de emitir la nueva.
- **Endpoints**:
  - `GET /auth/session`: devuelve `{ userId, email, displayName }` de la sesión activa.
  - `POST /auth/logout`: revoca la sesión en el servidor, limpia la cookie con los mismos atributos
    y responde `204 No Content`. Después del logout, el token anterior recibe `401`.
- **Protección de rutas**: `SessionGuard` está registrado como `APP_GUARD`, por lo que todas las
  rutas requieren una sesión válida por defecto (`401` con `SESSION_REQUIRED`, `SESSION_INVALID`,
  `SESSION_EXPIRED` o `SESSION_REVOKED`). Para abrir una ruta explícitamente se usa el decorador
  `@Public()` (actualmente aplicado a `/health`, `/auth/google` y `/auth/google/callback`). Los
  controladores protegidos obtienen el usuario autenticado con `@CurrentUser()`.

## Conversaciones privadas y Swagger (CHAT-06)

Todos los endpoints de conversaciones están protegidos por `SessionGuard` y derivan el propietario
(`ownerId`) exclusivamente de la sesión activa (`@CurrentUser()`), rechazando campos no permitidos
como `ownerId` o `role` en el cuerpo JSON:

- `POST /conversations`: crea una conversación privada (`201 Created`).
- `GET /conversations`: lista únicamente las conversaciones del usuario autenticado (`200 OK`).
- `GET /conversations/:conversationId`: devuelve el detalle y los mensajes ordenados por `sequence`
  ascendente (`200 OK`), o `404` (`CONVERSATION_NOT_FOUND`) si no existe o pertenece a otro usuario.
- `POST /conversations/:conversationId/messages`: persiste un mensaje con rol `USER` y `sequence`
  incremental, ejecuta el adaptador de Gemini dentro de los límites configurados, persiste la
  respuesta `ASSISTANT` y registra el estado de ejecución en `agent_runs` (`201 Created`). Ante
  cuota agotada (`429`, `LLM_QUOTA_EXCEEDED`), clave ausente (`503`, `LLM_NOT_CONFIGURED`), tiempo
  agotado (`504`, `LLM_TIMEOUT`) o fallo del proveedor (`502`), devuelve error explícito y persiste
  el `AgentRun` como `FAILED`.
- `GET /conversations/:conversationId/runs`: lista las ejecuciones persistidas (`agent_runs`) de
  una conversación propia sin volver a invocar al proveedor LLM (`200 OK`, o `404` si no pertenece
  al usuario).
- **Swagger / OpenAPI**: documentación interactiva disponible en `GET /docs` (JSON en `/docs-json`)
  con DTOs, estados HTTP, esquema de cookie `aura_session` y códigos de error.

## Integración con Gemini mediante adaptador (CHAT-08)

- **Interfaz sustituible**: `LlmProviderPort` (`LLM_PROVIDER`) desacopla el agente del proveedor
  concreto. `GeminiLlmAdapter` implementa la interfaz únicamente en `chat-api`.
- **Seguridad de credenciales**: `GEMINI_API_KEY` se transmite solo en el encabezado
  `x-goog-api-key` (nunca en la URL), nunca se incluye en respuestas HTTP ni logs, y no existe en
  `chat-web`.
- **Estado de ejecución y recarga segura**: cada turno persiste su ciclo en `agent_runs`
  (`QUEUED` -> `RUNNING` -> `SUCCEEDED` | `FAILED`). Recargar mediante `GET /conversations/:id` o
  `GET /conversations/:id/runs` lee únicamente datos persistidos y nunca reejecuta una operación
  completada.
- **Pruebas ordinarias vs. llamada real**: las pruebas `npm test`, `npm run test:e2e` y
  `npm run test:db` usan dobles deterministas de `LlmProviderPort`. La verificación real contra
  Gemini está separada en `npm run test:gemini:real` y requiere habilitarla explícitamente:

```powershell
$env:RUN_REAL_GEMINI_TEST="true"
$env:GEMINI_API_KEY="TU_CLAVE_REAL"
npm run test:gemini:real
```

## ORM y persistencia

`chat-api` usa **Prisma 6** (`prisma` y `@prisma/client` `6.19.1`), la misma versión que
`services/grupo1-api`, por consistencia en el monorepo, tipado estricto y migraciones SQL
versionadas.

Como el monorepo eleva (`hoist`) `node_modules` en la raíz, el cliente de Prisma de `chat-api` se
genera en `apps/chat-api/generated/client` (ignorado en `.gitignore`) en lugar de la ruta por
defecto, evitando sobrescribir el cliente generado por `services/grupo1-api`.

## Configuración de base de datos

La base de datos de chat (`aura_chat`) está separada de la base de datos de plataforma y pertenece
a un rol propio (`aura_chat`) sin privilegios de superusuario, con `CONNECT` revocado para `PUBLIC`.
Se otorga `CREATEDB` únicamente para soportar la shadow database de `prisma migrate dev`.

Ejecuta el script idempotente desde la raíz del repositorio en PowerShell pasando la contraseña
por variable de `psql` (sin guardarla en el repositorio):

```powershell
Get-Content apps/chat-api/prisma/setup-database.sql | docker compose -f infra/docker/compose.yaml exec -T postgres psql -U aura_platform -d aura_platform -v chat_password="TU_PASSWORD"
```

## Migraciones

Desde `apps/chat-api` (con `CHAT_DATABASE_URL` configurado en el entorno o en `.env`):

```powershell
# Generar el cliente en generated/client
npm run prisma:generate

# Desarrollo: crear o aplicar migraciones
npm run prisma:migrate:dev

# Despliegue / CI: aplicar migraciones existentes
npm run prisma:migrate:deploy
```

Los scripts `build` y `test` ejecutan `prisma generate` automáticamente mediante `prebuild` y
`pretest`.

## Modelo de datos

Todas las tablas pertenecen exclusivamente a `chat-api` (`aura_chat`):

- **`users`**: identidad interna (`id` UUID), `google_sub` único, `email` informativo (no único ni
  llave), `display_name`, `role` (`USER` | `ADMIN`) y marcas de tiempo.
- **`sessions`**: sesiones por usuario con `token_hash` único, `expires_at` y `revoked_at`.
- **`conversations`**: conversaciones por propietario (`owner_id`) con `title` opcional.
- **`messages`**: mensajes ordenados por `sequence` único dentro de cada conversación y `role`
  (`USER` | `ASSISTANT` | `SYSTEM` | `TOOL`).
- **`agent_runs`**: ejecuciones del agente asociadas a una conversación con estado (`QUEUED`,
  `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`), marcas de inicio/fin y `error_code`.
- **`confirmations`**: confirmaciones de operaciones sensibles con `parameters_hash`,
  `parameters_version`, estado (`PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`), expiración y
  resolución.
- **`document_references`**: referencias ligeras a documentos externos (`external_document_id`,
  `provider`: `SYNCACADEMIA` | `STUDY_HUB` | `EXTERNAL`, `purpose`).

### Datos propios vs. referencias a Grupo 1

- **Propios de `chat-api`**: usuarios de chat, sesiones, conversaciones, mensajes, ejecuciones del
  agente y confirmaciones.
- **Referencias externas**: `document_references` guarda únicamente identificadores, proveedor y
  propósito de documentos gestionados por los servicios de Grupo 1. Nunca almacena el contenido de
  los documentos ni consulta tablas de Grupo 1.

## Política inicial de retención

> Esta política es **inicial** y todavía **no está automatizada**.

- **`sessions`**: eliminar sesiones expiradas o revocadas después de 30 días.
- **`confirmations`**: conservar registros resueltos o expirados durante 90 días para auditoría.
- **`agent_runs`**: conservar historial de ejecuciones durante 180 días.
- **`conversations`, `messages` y `document_references`**: se conservan mientras la cuenta del
  usuario esté activa o hasta que el usuario solicite su eliminación (borrado en cascada desde
  `users`).

## Ejecución

Desde `apps/chat-api`:

```powershell
# Desarrollo con recarga automática
npm run start:dev

# Compilar y ejecutar producción
npm run build
npm run start:prod
```

El endpoint de salud queda disponible en `GET http://localhost:3001/health`.

## Pruebas y verificación

Desde `apps/chat-api`:

```powershell
npm run build
npm run lint
npm test
npm run test:e2e

# Pruebas de persistencia contra PostgreSQL real (requiere CHAT_DATABASE_URL)
npm run test:db

# Prueba manual separada contra la API real de Gemini (requiere RUN_REAL_GEMINI_TEST=true y GEMINI_API_KEY)
npm run test:gemini:real
```

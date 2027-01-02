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
- `CHAT_WEB_URL`: URL base de `chat-web` usada para construir el destino fijo tras login
  (`${CHAT_WEB_URL}/conversation`). Opcional; debe ser una URL absoluta `http`/`https` sin
  credenciales, query ni fragmento (por defecto `http://localhost:5173`). Si es inválida, el
  servicio falla al arrancar y nunca redirige a destinos arbitrarios.
- `GOOGLE_ALLOWED_HD`: dominio alojado (`hd`) exacto permitido para cuentas UCAB (sin valor por
  defecto). Si falta, el callback verifica el token pero lo rechaza incluyendo `receivedHd` en
  `details`.
- `GEMINI_API_KEY`: clave de API de Gemini (opcional para arranque y pruebas con doble; solo se
  configura localmente en `apps/chat-api/.env`, nunca en Git ni en `chat-web`; se lee únicamente
  en backend, se envía por encabezado `x-goog-api-key` y nunca se expone en el cliente, URLs ni
  logs). Sin esta clave, enviar mensajes responde `503` (`LLM_NOT_CONFIGURED`).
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
- `RUN_REAL_GEMINI_TEST`: opcional; establecer en `true` únicamente para ejecutar la prueba manual
  real `npm run test:gemini:real`.
- `AURA_DELEGATED_TOKEN_SECRET`: secreto HMAC-SHA256 compartido con `grupo1-api` para firmar
  credenciales delegadas (opcional para arranque, mínimo 32 caracteres cuando se define; nunca se
  versiona en Git ni se expone al navegador o al modelo LLM). Sin este secreto, emitir tokens
  delegados responde `503` (`DELEGATED_AUTH_NOT_CONFIGURED`).
- `AURA_DELEGATED_TOKEN_ISSUER`: emisor (`iss`/`azp`) de los JWT delegados (opcional, por defecto
  `aura.chat-api`).
- `AURA_DELEGATED_TOKEN_TTL_SECONDS`: vigencia en segundos de cada JWT delegado (opcional, entero
  entre `30` y `300`, por defecto `120`).
- `AURA_DELEGATED_TOKEN_KEY_ID`: identificador de clave (`kid`) incluido en la cabecera JWS
  (opcional, por defecto `aura-delegated-v1`).
- `G1_API_BASE_URL`: URL base del servidor de Grupo 1 usada por el adaptador HTTP cerrado
  (`CHAT-10`). Opcional; debe ser `http`/`https` sin credenciales, query ni fragmento (por defecto
  `http://localhost:3000`).
- `G1_SYNCACADEMIA_BASE_URL`: override opcional de URL base exclusiva para SyncAcademia (misma
  validación `http`/`https` sin credenciales, query ni fragmento).
- `G1_SYNCNOTES_BASE_URL`: override opcional de URL base exclusiva para SyncNotes (misma
  validación `http`/`https` sin credenciales, query ni fragmento).
- `G1_HTTP_TIMEOUT_MS`: techo de tiempo de espera HTTP en milisegundos hacia Grupo 1 (opcional,
  entero entre `500` y `30000`, por defecto `5000`).
- `CHAT_DOCUMENT_STORAGE_DIR`: directorio local/volumen donde se guardan los archivos privados
  subidos y sus sidecars JSON de metadatos, resuelto con `path.resolve` desde el directorio de
  trabajo de `chat-api` (opcional, por defecto `.data/documents`).
- `CHAT_MAX_DOCUMENT_BYTES`: tamaño máximo permitido por archivo en bytes (opcional, entero entre
  `1024` [1 KiB] y `104857600` [100 MiB], por defecto `20971520` = 20 MiB).
- `CHAT_DOCUMENT_RETENTION_DAYS`: vigencia en días antes de que un archivo privado expire
  (opcional, entero entre `1` y `365`, por defecto `30`).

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
6. El callback limpia siempre las cookies transitorias (`aura_oauth_state` y `aura_oauth_nonce`),
   incluso si ocurre algún error. En caso de éxito emite/rota la cookie `aura_session` y responde
   `302 Found` hacia el destino fijo `${CHAT_WEB_URL}/conversation` (sin cuerpo JSON, sin tokens ni
   datos de usuario en el cuerpo o en `Location`, y sin aceptar parámetros `redirect`/`returnTo`).

### Compatibilidad de hostname en desarrollo local

En desarrollo local, `chat-api` emite `aura_session` en `localhost:3001` con `Path=/` y
`SameSite=Lax`. Como las cookies se comparten por host (no por puerto), el proxy `/api` de Vite en
`chat-web` (`http://localhost:5173`) reenvía esa cookie automáticamente siempre que **ambas
aplicaciones se abran usando exactamente el hostname `localhost`** (no mezclar `localhost` con
`127.0.0.1`).

### Verificar el valor real de `hd`

Verificado el 2026-12-23 con una cuenta de estudiante real: el `hd` es `est.ucab.edu.ve`. La
comparación es exacta, así que las cuentas de otros dominios (incluido `ucab.edu.ve`) se rechazan.

Para volver a comprobarlo, deja `GOOGLE_ALLOWED_HD` vacío: el callback responderá `403` con
`GOOGLE_AUTH_ALLOWED_HD_UNSET` e incluirá únicamente `details.receivedHd`.

## Sesiones AURA y cierre de sesión (CHAT-05)

Tras completar `GET /auth/google/callback`, el servicio emite una sesión opaca propia:

- **Token y almacenamiento**: 32 bytes aleatorios en `base64url`. Solo se persiste su hash SHA-256
  en la tabla `sessions`; el token nunca se expone en el cuerpo ni en `Location` del callback `302`,
  ni se envían tokens de Google al cliente ni a Grupo 1.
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
- `POST /conversations/:conversationId/messages`: persiste un mensaje con rol `USER` y procesa la
  respuesta del asistente, o responde `404` si la conversación no pertenece al usuario. Con
  `Accept: text/event-stream` la respuesta llega en vivo como eventos `data: {json}`: `thinking`,
  `tool` (qué se consulta y su estado), `delta` (texto nuevo) y uno final, `done` (el mismo JSON de
  siempre en `result`) o `error` (`status`, `code`, `message`).
- **Swagger / OpenAPI**: documentación interactiva en `GET /docs` (JSON en `/docs-json`) con DTOs,
  estados HTTP, esquema de cookie `aura_session` y códigos de error. No se publica con
  `NODE_ENV=production`.

## Identidad verificable delegada hacia Grupo 1 (CHAT-09)

`AuthModule` exporta `DelegatedIdentityService` para que el futuro catálogo/cliente hacia Grupo 1
(`CHAT-10`) emita credenciales HS256 JWT de vida corta (`30`–`300` s, defecto `120` s) tomando como
única fuente de identidad la sesión autenticada (`AuthenticatedUser.userId` y `role`):

- **Audiencias y permisos**: soporta `g1.syncacademia` (`syncacademia:read`, `syncacademia:write`,
  y `syncacademia:admin` solo para `ADMIN`) y `g1.syncnotes` (`syncnotes:read`, `syncnotes:write`,
  y `syncnotes:admin` solo para `ADMIN`). Rechaza scopes cruzados o administrativos de usuarios
  regulares con `403` (`DELEGATED_SCOPE_FORBIDDEN`).
- **Propagación segura**: `buildAuthorizedHeaders()` emite `Authorization: Bearer <jwt>` y cabeceras
  de trazabilidad (`X-Request-Id`, `X-Correlation-Id`), sin propagar nunca `x-owner-id` ni exponer
  el secreto compartido.
- **Especificación completa**: ver [docs/IDENTIDAD_DELEGADA_CHAT_G1.md](../../docs/IDENTIDAD_DELEGADA_CHAT_G1.md).

## Catálogo cerrado de operaciones y adaptador HTTP hacia Grupo 1 (CHAT-10)

`G1CatalogModule` expone `G1CatalogExecutorService` y `G1HttpAdapter` para invocar únicamente las
operaciones aprobadas de SyncAcademia (`g1.syncacademia`) y SyncNotes (`g1.syncnotes`) declaradas
en los contratos OpenAPI de Grupo 1, sin MCP ni URLs externas arbitrarias:

- **Separación de superficies**: distingue herramientas habilitadas del agente (`agent_tool` con
  `enabled && agentExposed`), operaciones internas de plataforma (`internal_platform`, como polling
  de operaciones y contenido normalizado, bloqueadas para el agente) y operaciones administrativas
  (`admin`, exclusivas de rol `ADMIN` y contexto `admin`).
- **Validación y destinos cerrados**: valida estrictamente entradas, salidas, parámetros de ruta,
  query, body, políticas de confirmación (`X-Confirmation-Id`) e idempotencia (`Idempotency-Key`),
  y resuelve destinos únicamente desde `G1_API_BASE_URL` / `G1_SYNCACADEMIA_BASE_URL` /
  `G1_SYNCNOTES_BASE_URL`.
- **Especificación completa**: ver [docs/CATALOGO_OPERACIONES_G1.md](../../docs/CATALOGO_OPERACIONES_G1.md).

## Consulta de recursos institucionales orientativos SyncAcademia (CHAT-11 / AUR-73)

`G1CatalogModule` habilita la operación `syncacademia_consultar_recursos` (`AGENT_TOOL`,
`agentExposed: true`, `enabled: true`, `implementationStatus: implemented`, scope delegado
`syncacademia:read`, `GET /api/v1/syncacademia/recursos`) y expone un endpoint autenticado en
`chat-api` sin invocar a Gemini ni inventar horarios:

- **Endpoint autenticado (`SessionGuard` + `@CurrentUser()`)**: `GET /g1/syncacademia/resources`
  (`200 OK`).
  - **Query (`QueryAcademicResourcesDto`, `whitelist` + `forbidNonWhitelisted`)**:
    - `kind`: `laboratory` | `library` | `study_room` (opcional).
    - `campus` y `capability`: filtros opcionales de texto (hasta `128` caracteres, sin esquemas
      URL ni caracteres de control).
    - `limit`: entero entre `1` y `100` (opcional, defecto `20` en G1).
    - `cursor`: cursor opaco de paginación (opcional, hasta `512` caracteres).
  - **Flujo y validación**: ejecuta `G1CatalogExecutorService.execute` con
    `operationId: syncacademia_consultar_recursos`, `callerContext: agent` y el usuario autenticado
    de sesión. Valida estrictamente la entrada (`validateSyncacademiaListResourcesInput`) y el sobre
    completo de salida (`validateSyncacademiaListResourcesOutput`: `data.items`, `data.page.nextCursor`,
    `meta.requestId/generatedAt/completeness/warnings/missingFields`, `requiresOnSiteConfirmation: true`,
    `weeklyWindows` en `America/Caracas` y `source`).
  - **Respuesta y manejo de errores**: devuelve `{ data: { items, page }, meta }` (incluyendo lista
    vacía `200` y advertencias como `UNVERIFIED_SOURCE`). Mapea `G1CatalogError` a `HttpException`
    preservando `httpStatus`, `code` y `details` (`400` validación, `403` permiso denegado,
    `502`/`503`/`504` error de salida/caída/timeout), sin filtrar tokens delegados ni URLs internas
    de Grupo 1.
- **Alcance y verificación**: este corte de `CHAT-11 / AUR-73` implementa recursos orientativos;
  la migración, el seed y la consulta con G1 real aún requieren evidencia. **Agenda** (`SA-10`)
  y **evaluaciones** (`SA-12`) permanecen deshabilitadas en este catálogo (`pending_g1`).
  `SA-12` figura Done en Linear, pero su ruta no está integrada/verificada en esta rama;
  `SA-14` (recursos) sigue Todo y debe contrastarse con esta implementación antes de repetirla.
  Ver [estado y correspondencia](../../docs/ESTADO_IMPLEMENTACION.md).

## Consulta de apuntes privados con citas (CHAT-12)

`chat-api` expone un endpoint autenticado dentro de conversaciones privadas para consultar apuntes
autorizados en SyncNotes a través del catálogo cerrado de Grupo 1 (`syncnotes_consultar_apuntes`),
sin invocar a Gemini ni fabricar una segunda respuesta:

- **Endpoint**: `POST /conversations/:conversationId/g1/syncnotes/consultations` (`201 Created`).
  - **Body (`ConsultNotesDto`)**:
    - `question` (`string`, obligatorio, `trim`, `1..2000` caracteres).
    - `subjectId`, `periodId`, `materialId` (`string`, opcionales, validados como identificadores
      opacos seguros sin URLs ni traversal).
    - `maxCitations` (`integer`, opcional, `1..10`).
    - Rechaza cualquier propiedad no declarada (`forbidNonWhitelisted`), incluyendo `ownerId` o
      `url`.
  - **Autorización y flujo**:
    - Deriva la identidad únicamente de `@CurrentUser()`.
    - Verifica que la conversación pertenezca al usuario **antes** de invocar a Grupo 1 (`404`
      `CONVERSATION_NOT_FOUND` si es ajena o inexistente, sin llamar a G1).
    - Invoca siempre `G1CatalogExecutorService.execute` con `operationId: syncnotes_consultar_apuntes`
      y `callerContext: agent`.
    - Mapea `G1CatalogError` a `HttpException` preservando `httpStatus`, `code` y `details` (`403`,
      `502`, `503`, `504`, etc.) y **no persiste mensajes** si la consulta a G1 falla.
  - **Respuesta (`201 Created`)**: `{ userMessage, assistantMessage }`.
    - El estado `insufficient_evidence` se persiste y retorna como `201` normal con `content`,
      `answerStatus: "insufficient_evidence"`, `citations: []` y `limitations` (no es error técnico).
- **Estructura saneada de citas y persistencia en `Message`**:
  - La tabla `messages` añade las columnas opcionales `answer_status` (`TEXT`), `citations`
    (`JSONB`) y `limitations` (`JSONB`), todas `NULL` en mensajes regulares.
  - Cada elemento saneado de `citations` conserva únicamente los campos permitidos si existen:
    `materialId`, `fragmentId`, `blockId`, `versionId`, `versionNumber`, `title`, `subjectId`,
    `periodId`, `locator`, `excerpt`, `documentId` y `url` (solo rutas relativas seguras o
    `http`/`https` sin credenciales). Nunca se persisten tokens ni HTML generado.
  - `GET /conversations/:conversationId`, `POST /conversations/:conversationId/messages` y
    `POST /conversations/:conversationId/g1/syncnotes/consultations` devuelven `answerStatus`,
    `citations` y `limitations` (nullable) en cada `ConversationMessageDto`.

## Almacenamiento privado de archivos de plataforma (CHAT-13 / AUR-76)

`DocumentsModule` gestiona la subida, consulta, descarga autenticada y eliminación de archivos
privados de plataforma sin exponer rutas internas ni enlaces públicos:

- **Endpoints autenticados (`SessionGuard` + `@CurrentUser()`)**:
  - `POST /documents` (`201 Created`): recibe `multipart/form-data` con el campo `file` y el campo
    opcional `purpose`. Genera el `documentId` (UUID) en el servidor y devuelve únicamente metadatos
    saneados (`documentId`, `fileName`, `mediaType`, `extension`, `sizeBytes`, `checksumSha256`,
    `purpose`, `createdAt`, `expiresAt`), nunca `storageKey`, rutas absolutas ni URLs públicas.
  - `GET /documents/:documentId` (`200 OK`): devuelve los mismos metadatos saneados únicamente al
    propietario. Si el documento no existe, pertenece a otro usuario o expiró, responde `404`
    (`DOCUMENT_NOT_FOUND`).
  - `GET /documents/:documentId/content` (`200 OK`): entrega los bytes únicamente al propietario
    con cabeceras endurecidas (`Content-Type`, `Content-Disposition: attachment` con nombre
    saneado, `X-Content-Type-Options: nosniff` y `Cache-Control: no-store`). Otro usuario recibe
    `404`; si el documento del propietario expiró, responde `410 Gone` (`DOCUMENT_EXPIRED`) sin
    filtrar bytes.
  - `DELETE /documents/:documentId` (`204 No Content`): elimina permanentemente el archivo binario,
    su sidecar `.meta.json` y la fila en `stored_documents` solo si pertenece al usuario; para otro
    usuario responde `404` sin efecto.
- **Formatos, límites y validación estricta**:
  - Solo acepta **PDF** (`application/pdf`, `.pdf`, firma mágica `%PDF-`) y **XLSX**
    (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `.xlsx`, firma ZIP
    `PK\x03\x04`).
  - Límite de tamaño controlado por `CHAT_MAX_DOCUMENT_BYTES` (por defecto `20 MiB`).
  - Finalidades permitidas (`purpose`): `academic_schedule_import`, `study` (por defecto),
    `private_study`, `academic_notes`, `course_material`.
  - Errores documentados: `400` (`DOCUMENT_REQUIRED`, `DOCUMENT_EMPTY`, `DOCUMENT_INVALID_ID`,
    `DOCUMENT_INVALID_FILENAME`, `DOCUMENT_INVALID_PURPOSE`, `DOCUMENT_VALIDATION_ERROR`),
    `401` (sesión inválida/ausente), `404` (`DOCUMENT_NOT_FOUND`), `410` (`DOCUMENT_EXPIRED`),
    `413` (`DOCUMENT_TOO_LARGE`), `415` (`DOCUMENT_UNSUPPORTED_MEDIA_TYPE`) y `422`
    (`DOCUMENT_SIGNATURE_MISMATCH`).
- **Persistencia, Docker/volúmenes y Git**:
  - PostgreSQL (`stored_documents`) almacena únicamente metadatos, hash SHA-256, `expires_at` y una
    clave relativa segura (`storage_key` derivada exclusivamente del UUID + extensión); nunca se
    guardan bytes en la base de datos.
  - Los bytes y el sidecar JSON (`<documentId>.meta.json`) se escriben de forma atómica (`tmp` +
    `rename`) en `CHAT_DOCUMENT_STORAGE_DIR` (por defecto `apps/chat-api/.data/documents`). Si
    falla el almacenamiento o PostgreSQL, se revierte para no dejar archivos ni registros huérfanos.
  - `apps/chat-api/.data/` está ignorado en `.gitignore` para que ningún archivo subido se versione
    en Git.
  - En despliegues Docker, montar un volumen persistente dedicado en el directorio configurado en
    `CHAT_DOCUMENT_STORAGE_DIR` (por ejemplo `/var/lib/aura/chat-documents` o
    `/app/apps/chat-api/.data/documents`) con permisos restringidos al usuario del contenedor.
- **Retención, borrado y frontera con Grupo 1**:
  - Cada documento recibe `expiresAt = createdAt + CHAT_DOCUMENT_RETENTION_DAYS` (por defecto 30
    días). Al vencer deja de servirse (`404` en metadata, `410` en contenido) y el propietario puede
    eliminarlo inmediatamente con `DELETE /documents/:documentId` (o en cascada al borrar el
    usuario).
  - Los servicios de Grupo 1 (`SyncNotes` y `SyncAcademia`) reciben únicamente el `documentId`
    opaco autorizado y sus metadatos cuando el usuario decide integrarlos, nunca rutas del sistema
    de archivos ni enlaces públicos.

## Seguimiento y recuperación del estado de importaciones SyncNotes (CHAT-14 / AUR-77)

`ConversationsModule` expone endpoints autenticados bajo `/conversations/:conversationId/g1/syncnotes/imports`
para registrar importaciones asíncronas de apuntes privados en SyncNotes y consultar su estado real
sin reimportar el material:

- **Endpoints autenticados (`SessionGuard` + `@CurrentUser()`)**:
  - `POST /conversations/:conversationId/g1/syncnotes/imports` (`201 Created`):
    - **Body (`CreateNotesImportDto`)**: `documentId` (UUID obligatorio), `subjectId` y `periodId`
      (identificadores opacos seguros obligatorios) y `purpose` opcional (`study` | `private_study`
      | `academic_notes` | `course_material`). Rechaza cualquier campo no declarado (`ownerId`,
      archivos o URLs) con `400` (`CONVERSATION_VALIDATION_ERROR`).
    - Verifica propiedad de la conversación (`404` `CONVERSATION_NOT_FOUND` si es ajena/inexistente)
      y del documento privado mediante `DocumentsUseCase.getDocumentMetadata(documentId, ownerId)`
      (`404` `DOCUMENT_NOT_FOUND` si no existe, es ajeno o venció) **antes** de invocar a Grupo 1.
    - Resuelve `purpose` desde el cuerpo o, si se omite, desde `document.purpose` si es una
      finalidad SyncNotes válida (en caso contrario usa `study`).
    - Invoca `G1CatalogExecutorService.execute` con `operationId: syncnotes_incorporar_material`,
      `callerContext: platform_internal` y un `Idempotency-Key` UUID generado en el servidor.
    - Si Grupo 1 falla, mapea `G1CatalogError` a `HttpException` (`403`, `429`, `502`, `503`, `504`)
      y **no persiste** ningún registro local. Si Grupo 1 acepta (`202`), persiste un registro
      `ImportReference` en `import_references` y devuelve `201` con `ImportReferenceDto`
      (`importId`, `documentId`, `documentName`, `operationId`, `statusUrl`, `materialId`, `status`,
      `errorCode`, `errorMessage`, `expiresAt`, `createdAt`, `updatedAt`).
  - `GET /conversations/:conversationId/g1/syncnotes/imports` (`200 OK`):
    - Verifica propiedad de la conversación y devuelve las importaciones persistidas del propietario
      en esa conversación ordenadas por `createdAt` descendente. **Nunca llama a Grupo 1**, por lo
      que recargar la conversación recupera las operaciones existentes sin duplicar importaciones.
  - `GET /conversations/:conversationId/g1/syncnotes/imports/:importId/status` (`200 OK`):
    - Verifica propiedad de la conversación y de la importación (`404` `CONVERSATION_NOT_FOUND` o
      `IMPORT_NOT_FOUND` sin llamar a Grupo 1).
    - Invoca exclusivamente `G1CatalogExecutorService.execute` con
      `operationId: syncnotes_consultar_operacion`, `callerContext: platform_internal` y
      `pathParams: { operationId }`. Es una operación de solo consulta: **nunca invoca
      `syncnotes_incorporar_material` ni crea nuevas importaciones o materiales**.
    - Actualiza y persiste `status`, `statusUrl`, `materialId`, `expiresAt`, `errorCode` y
      `errorMessage` en `import_references` y devuelve el `ImportReferenceDto` actualizado. Ante un
      error transitorio de Grupo 1, mapea el error HTTP conservando intacto el registro local.
- **Flujo de estados y persistencia**:
  - Estados normalizados: `queued` -> `processing` -> `succeeded` | `failed`.
  - Cuando Grupo 1 informa `failed` con `error: { code, message }`, `chat-api` sanea y persiste
    `error_code` y `error_message`; al no estar en `failed`, ambos campos permanecen `null`.
  - La tabla `import_references` almacena únicamente referencias de operación y metadatos
    saneados (sin tokens ni secretos), con borrado en cascada al eliminar el usuario o la
    conversación.

## Integración con Gemini mediante adaptador (CHAT-08)

- **Interfaz sustituible**: `LlmProviderPort` (`LLM_PROVIDER`) desacopla el agente del proveedor
  concreto. `GeminiLlmAdapter` implementa la interfaz únicamente en `chat-api`.
- **Seguridad de credenciales**: las claves reales (`GEMINI_API_KEY`) se configuran únicamente en
  `apps/chat-api/.env` de forma local (nunca en Git ni en `chat-web`), se transmiten solo en el
  encabezado `x-goog-api-key` (nunca en la URL) y nunca se incluyen en respuestas HTTP ni logs.
- **Endpoints de conversación y ejecuciones**:
  - `POST /conversations/:conversationId/messages`: persiste el mensaje `USER`, ejecuta el turno
    LLM acotado dentro de los límites configurados, persiste la respuesta `ASSISTANT` y registra
    el `AgentRun` (`201 Created` con `{ userMessage, assistantMessage, agentRun }`). Protegido con
    límite de frecuencia por usuario autenticado (`@nestjs/throttler`: **20 mensajes por minuto**);
    al superarlo responde `429 Too Many Requests` con código estable `MESSAGE_RATE_LIMIT_EXCEEDED`
    y `details: { limit, ttlMs, retryAfterSeconds }`. Ante cuota agotada (`429`,
    `LLM_QUOTA_EXCEEDED`), clave ausente (`503`, `LLM_NOT_CONFIGURED`), tiempo agotado (`504`,
    `LLM_TIMEOUT`) o fallo/respuesta vacía del proveedor (`502`), devuelve error explícito con
    `code` y persiste el `AgentRun` como `FAILED`.
  - `GET /conversations/:conversationId/runs`: lista las ejecuciones persistidas (`agent_runs`) de
    una conversación propia sin volver a invocar al proveedor LLM (`200 OK`, o `404` si no
    pertenece al usuario).
- **Estado de ejecución y recarga segura**: cada turno persiste su ciclo en `agent_runs`
  (`QUEUED` -> `RUNNING` -> `SUCCEEDED` | `FAILED`). Recargar mediante `GET /conversations/:id` o
  `GET /conversations/:id/runs` lee únicamente datos persistidos y nunca reejecuta una operación
  completada.
- **Pruebas ordinarias vs. llamada real**: las pruebas `npm test`, `npm run test:e2e` y
  `npm run test:db` usan dobles deterministas de `LlmProviderPort`. La verificación real contra
  Gemini está separada en `npm run test:gemini:real` y requiere habilitarla explícitamente con
  `RUN_REAL_GEMINI_TEST=true` y `GEMINI_API_KEY` configurada localmente en `apps/chat-api/.env` o
  en la sesión actual:

```powershell
$env:RUN_REAL_GEMINI_TEST="true"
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
- **`messages`**: mensajes ordenados por `sequence` único dentro de cada conversación, `role`
  (`USER` | `ASSISTANT` | `SYSTEM` | `TOOL`) y campos opcionales de consulta de apuntes
  (`answer_status`, `citations`, `limitations`, `NULL` en mensajes regulares).
- **`agent_runs`**: ejecuciones del agente asociadas a una conversación con estado (`QUEUED`,
  `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`), marcas de inicio/fin y `error_code`.
- **`confirmations`**: confirmaciones de operaciones sensibles con `parameters_hash`,
  `parameters_version`, estado (`PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`), expiración y
  resolución.
- **`document_references`**: referencias ligeras a documentos externos (`external_document_id`,
  `provider`: `SYNCACADEMIA` | `STUDY_HUB` | `EXTERNAL`, `purpose`).
- **`stored_documents`**: metadatos de archivos privados almacenados en plataforma (`id` UUID como
  `documentId`, `owner_id`, `original_name`, `media_type`, `extension`, `size_bytes`,
  `checksum_sha256`, `purpose`, `storage_key` relativo, `created_at`, `expires_at`). Los bytes se
  almacenan fuera de PostgreSQL en `CHAT_DOCUMENT_STORAGE_DIR`.
- **`import_references`**: referencias persistidas de importaciones asíncronas de Grupo 1
  (`id` UUID, `owner_id`, `conversation_id`, `document_id`, `document_name`, `service`,
  `operation_id` único, `status_url`, `material_id`, `status`: `queued` | `processing` |
  `succeeded` | `failed`, `error_code`, `error_message`, `expires_at`, `created_at`, `updated_at`).
  No guarda tokens ni secretos.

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

# Prueba manual separada contra la API real de Gemini (requiere RUN_REAL_GEMINI_TEST=true y GEMINI_API_KEY local)
npm run test:gemini:real
```

## Confirmaciones verificables de acciones (`CHAT-18` / `AUR-83`)

Las acciones sensibles (como retirar un material en SyncNotes o futuras confirmaciones de `SA-09`)
exigen un código verificable vinculado a usuario, operación, hash SHA-256 de parámetros canónicos
(`v1`), versión y vencimiento:

- **Rutas de estudiante (solo cookie de sesión; rechazan `Authorization: Bearer` y cabeceras HMAC):**
  - `POST /confirmations` — crea una confirmación `PENDING` con TTL `CHAT_CONFIRMATION_TTL_SECONDS` (por defecto `300`, rango `30..3600`). Si se envía `agentRunId`, debe existir y ser del estudiante; si no, responde `404 CONFIRMATION_AGENT_RUN_NOT_FOUND`.
  - `GET /confirmations/:confirmationId` — consulta una confirmación propia, con los `parameters` exactos que se confirman (`null` en registros anteriores a guardarlos).
  - `POST /confirmations/:confirmationId/approve` — aprueba explícitamente (`PENDING → CONFIRMED`).
  - `POST /confirmations/:confirmationId/reject` — rechaza explícitamente (`PENDING → REJECTED`).
- **Ruta interna (solo servicio-a-servicio, excluida de Swagger):**
  - `POST /internal/confirmations/verify` — firmada con HMAC-SHA256 (`AURA_DELEGATED_TOKEN_SECRET`, contexto `aura.internal-confirmation-verify.v1`, cabeceras `x-aura-confirmation-time` y `x-aura-confirmation-signature`, ventana de reloj `30 s`).
  - Transición atómica `CONFIRMED → CONSUMED` mediante `updateMany` en Prisma. Repetir con la misma `Idempotency-Key` devuelve `{ verified: true, replayed: true }`.
- **El agente no puede aprobar:** no existe herramienta de retiro en `executeG1AgentTool`, y `SessionOnlyConfirmationGuard` bloquea tokens delegados y firmas internas.

### Mapa criterio → prueba (`CHAT-18` / `AUR-83`)

| Criterio | Prueba |
|---|---|
| Confirmación válida permite la acción una sola vez | `confirmations.use-case.spec.ts`, `confirmations.e2e-spec.ts`, `prisma-confirmations.repository.db-spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Código inventado rechazado (`CONFIRMATION_NOT_FOUND`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `chat-api-confirmation-verifier.adapter.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Código vencido rechazado (`CONFIRMATION_EXPIRED`, `410`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Código ya usado rechazado (`CONFIRMATION_ALREADY_USED`, `409`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts` (concurrencia), `prisma-confirmations.repository.db-spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Otro usuario rechazado (`CONFIRMATION_OWNER_MISMATCH`, `403`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Otra operación rechazada (`CONFIRMATION_OPERATION_MISMATCH`, `403`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Parámetros distintos rechazados (`CONFIRMATION_PARAMETERS_MISMATCH`, `403`) | `confirmation-parameters.hash.spec.ts`, `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `prisma-confirmations.repository.db-spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| Sin aprobar (`PENDING`/`REJECTED`) rechazado (`CONFIRMATION_NOT_APPROVED`, `403`) | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| El rechazo no modifica datos | `prisma-confirmations.repository.db-spec.ts`, `syncnotes-retirement-confirmation.spec.ts` (`retireMaterialAtomically` no llamado) |
| Replay idempotente con misma `Idempotency-Key` | `confirmation.policy.spec.ts`, `confirmations.use-case.spec.ts`, `syncnotes-retirement-confirmation.spec.ts` |
| El agente no puede aprobar | `confirmations.e2e-spec.ts` (Bearer delegado, cabeceras HMAC y `TOOL_NOT_ALLOWED`) |
| Firma interna inválida/ausente/expirada | `confirmations.e2e-spec.ts` (`401`), `chat-api-confirmation-verifier.adapter.spec.ts` (fallo cerrado) |

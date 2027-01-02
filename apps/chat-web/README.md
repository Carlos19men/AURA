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

## Consulta de apuntes privados con citas (CHAT-12)

- **Vista dedicada Mis apuntes (`/notes`), separada del chat Gemini**: accesible desde el botón
  **Mis apuntes** de la barra lateral, la vista `/notes` muestra `NotesConsultationForm` debajo de la
  subida e incorporación de archivos, con la etiqueta **Pregunta a tus apuntes** y el botón
  **Consultar apuntes**. Envía únicamente
  `POST /api/conversations/:conversationId/g1/syncnotes/consultations` con
  `credentials: 'same-origin'` (creando la conversación si aún no existe), sin invocar a Gemini ni
  llamar directamente a Grupo 1 desde el navegador y sin exponer tokens.
- **Resultado inmediato y visualización segura de citas, limitaciones y evidencia insuficiente**:
  - `useConversation` guarda la última consulta realizada desde el formulario (`lastConsultation`,
    par pregunta/respuesta) sin deducirla del historial del chat, y la limpia al iniciar otra
    consulta, al cambiar de conversación, al vencer la sesión (`401`) y al recargar o revalidar.
  - `NotesView` renderiza `lastConsultation` reutilizando `MessageList` dentro de una región
    accesible (`aria-live="polite"`), mostrando citas (`citations`: título, ubicación/localizador
    como página en PDF u hoja y celdas en Excel, metadatos disponibles como materia, período,
    versión y documento, y extracto literal) y limitaciones (`limitations`) como texto plano
    seguro, sin renderizar HTML crudo ni enlaces inseguros.
  - Cuando `answerStatus` es `insufficient_evidence`, se muestra el indicador visual diferenciado
    (*Sin evidencia suficiente en tus apuntes*) y las limitaciones correspondientes, sin tratarlo
    como un error técnico (`ErrorState`).
  - Los mensajes de consulta también quedan persistidos en la conversación y pueden verse en el
    historial de `/conversation` tras recargar mediante `GET /conversations/:id`.
- **Bloqueo de duplicados, errores técnicos y privacidad `401`**:
  - Bloquea el formulario durante una consulta en curso (`isConsulting`), cuando las operaciones
    del espacio están bloqueadas (`isUploadBlocked`) o mientras se envía un mensaje del chat
    (`isSending`).
  - Ante errores de Grupo 1 (`403`, `502`, `503`, `504`), red o validación (`400`), muestra
    `consultError` con `ErrorState` (`role="alert"`) separado de la falta de evidencia y conserva
    la pregunta redactada para reintentar.
  - Ante `401`, aplica aislamiento de privacidad: oculta inmediatamente la respuesta anterior y
    los paneles privados, bloquea nuevos envíos, conserva la pregunta en modo solo lectura para
    copiarla y la descarta al revalidar la sesión para evitar fugas entre cuentas UCAB.

## Subida de archivos privados de plataforma (CHAT-13 / AUR-76)

- **Sección separada solo con sesión activa**: `PrivateDocumentUpload` se muestra dentro de
  `/conversation` únicamente cuando la sesión está lista (`isReady`). Permite seleccionar un
  archivo PDF (`.pdf`) o Excel (`.xlsx`), elegir opcionalmente la finalidad (`purpose`, por defecto
  `study`) y pulsar **Subir archivo privado**.
- **Envío `multipart/form-data` mismo origen**: `uploadDocument(file, purpose?)` envía `FormData`
  a `POST /api/documents` con `credentials: 'same-origin'` sin fijar manualmente la cabecera
  `Content-Type` y nunca llama a Grupo 1 desde el navegador.
- **Resultado opaco y sin enlaces públicos**: tras una subida exitosa muestra únicamente el
  `documentId` generado en servidor, nombre del archivo, tamaño y fecha de vencimiento (sin rutas
  internas ni enlaces públicos). Recargar la página no reenvía ningún archivo automáticamente.
- **Bloqueo de doble envío, errores y privacidad `401`**:
  - Deshabilita el formulario y usa un candado síncrono mientras la subida está en curso.
  - Ante errores de formato (`415`), firma (`422`), tamaño (`413`) o validación (`400`), muestra un
    error explícito en español conservando el archivo seleccionado.
  - Ante `401`, activa inmediatamente el estado de sesión expirada y oculta el historial previo y
    la sección de subida hasta revalidar la sesión.

## Importación de apuntes y seguimiento de estado (CHAT-14 / AUR-77)

- **Panel separado y precarga desde subida privada**: `NotesImportPanel` se muestra dentro de
  `/conversation` únicamente cuando la sesión está lista (`isReady`). Al subir un archivo en
  `PrivateDocumentUpload`, el `documentId` (y la finalidad si es compatible con SyncNotes) se
  precarga automáticamente en el formulario de importación, aunque el campo sigue siendo editable
  si el usuario ya conoce un UUID válido.
- **Rutas consumidas (mismo origen con `credentials: 'same-origin'`)**:
  - `POST /api/conversations/:conversationId/g1/syncnotes/imports`: crea la conversación si aún no
    existe y registra la importación asíncrona (`documentId`, `subjectId`, `periodId` y `purpose`
    opcional con defecto `study`).
  - `GET /api/conversations/:conversationId/g1/syncnotes/imports`: se ejecuta automáticamente al
    cargar la conversación existente para recuperar las importaciones persistidas tras una recarga,
    sin invocar a Grupo 1 ni emitir un nuevo `POST`. Si este listado falla (excepto `401`), muestra
    un error explícito en el panel sin bloquear el historial del chat.
  - `GET /api/conversations/:conversationId/g1/syncnotes/imports/:importId/status`: se invoca
    únicamente al pulsar **Actualizar estado** en una fila existente. Es una consulta de estado que
    **nunca vuelve a importar el documento** ni crea nuevas operaciones.
- **Flujo de estados, accesibilidad y seguridad**:
  - Cada fila muestra nombre del documento, `operationId`, `materialId` (cuando existe), estado en
    español (**Pendiente** / **Procesando** / **Completada** / **Fallida**), motivo de error en
    texto plano cuando falla y el botón **Actualizar estado**. Nunca renderiza HTML crudo, enlaces
    públicos ni tokens.
  - Bloquea dobles envíos durante creación o actualización, conserva los campos del formulario si
    la creación falla (documento inexistente/vencido, validación, permisos o indisponibilidad de
    SyncNotes) y aplica aislamiento de privacidad ante `401` (oculta historial e importaciones y
    limpia los campos al revalidar sesión).

## Consulta de recursos institucionales orientativos (CHAT-11 / AUR-73)

- **Vista dedicada solo con sesión activa (`/resources`)**: `ResourcesView` (accesible desde el
  botón **Recursos** de la barra lateral) muestra `AcademicResourcesPanel` únicamente cuando la
  sesión está lista (`isReady`), manteniendo `/conversation` enfocada en el cuadro de conversación.
  Permite filtrar por tipo (`Todos` / `Laboratorio` / `Biblioteca` / `Sala de estudio`), campus
  opcional y capacidad o equipamiento opcional, y ejecutar la consulta mediante **Consultar
  recursos**.
- **Consulta de mismo origen sin enlaces externos ni HTML crudo**: `queryAcademicResources(filters)`
  invoca `GET /api/g1/syncacademia/resources` con query string codificada y
  `credentials: 'same-origin'`, validando la forma del sobre `{ data: { items, page }, meta }`.
  Renderiza únicamente texto plano seguro con nombre, tipo, campus, ubicación, capacidad (si
  existe), capacidades, ventanas semanales en `America/Caracas`, condiciones, advertencia
  obligatoria de confirmación presencial (`requiresOnSiteConfirmation`), metadatos de fuente
  (título, versión, vigencia y alcance), cobertura de la consulta (`meta.completeness`: completa o
  parcial, junto con `meta.missingFields` cuando falten datos) y advertencias de `meta` (como
  `UNVERIFIED_SOURCE` o códigos adicionales en texto plano), sin inventar horarios ni prometer
  disponibilidad.
- **Estados diferenciados y privacidad `401`**:
  - Estado vacío explícito (*No hay recursos para los filtros*) diferenciado de errores.
  - Mensajes de error explícitos y diferenciados para permiso denegado (`403`), indisponibilidad o
    tiempo agotado de SyncAcademia (`502`/`503`/`504`) y errores de validación (`400`), limpiando
    resultados previos para no mezclar datos con errores.
  - Bloquea dobles envíos mientras la consulta está en curso y ante `401` expira la sesión y
    oculta el historial y los paneles privados de la misma forma que `PrivateDocumentUpload`.
- **Alcance de `CHAT-11 / AUR-73`**: el panel de recursos orientativos está implementado;
  el recorrido con G1 real sigue pendiente de verificación. Agenda y evaluaciones no están
  habilitadas en el catálogo de esta rama. `SA-10` (agenda) y `SA-14` (recursos) están Todo
  en Linear; `SA-12` (evaluaciones) figura Done pero no está integrada/verificada aquí.
  Ver [estado y correspondencia](../../docs/ESTADO_IMPLEMENTACION.md).

## Pruebas y verificación

Desde `apps/chat-web`:

```powershell
npm run build
npm run lint
npm test
```

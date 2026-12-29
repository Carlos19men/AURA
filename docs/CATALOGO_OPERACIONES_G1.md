# Catálogo cerrado de operaciones de Grupo 1 (`chat-api` → `grupo1-api`)

**Tarea:** `CHAT-10`  
**Versión:** 1.0  
**Estado de implementación:** corte de `integracion-oauth`; ver [evidencia y límites](ESTADO_IMPLEMENTACION.md). `enabled` describe el catálogo del código, no certifica un recorrido real con G1.
**Dependencias:** Matriz contractual G1 (`contracts/grupo1/*.openapi.json`) e Identidad delegada verificable (`CHAT-09`, `docs/IDENTIDAD_DELEGADA_CHAT_G1.md`).  
**Implementación:**
- Catálogo y adaptador HTTP cerrado: `apps/chat-api/src/g1-catalog/`
- Resolución de rutas español/inglés en SyncNotes: `services/grupo1-api/src/syncnotes/presentation/syncnotes.controller.ts`

---

## 1. Principios de seguridad del catálogo cerrado

1. **Sin MCP y sin URLs arbitrarias:** El modelo LLM solo puede solicitar un `operationId` registrado en `G1_OPERATIONS_CATALOG`. Cualquier URL externa (`https://...`), `operationId` desconocido o campo prohibido (`url`, `targetUrl`, `baseUrl`, `endpoint`, `host`, `href`, `studentId`, `ownerId`) es rechazado antes de ejecutar tráfico HTTP (`403 G1_OPERATION_NOT_ALLOWED` o `400 G1_INVALID_INPUT`).
2. **Destinos configurados únicamente en servidor:** `G1HttpAdapter` resuelve el origen exclusivamente desde variables de entorno validadas al arranque (`G1_API_BASE_URL`, con overrides opcionales `G1_SYNCACADEMIA_BASE_URL` y `G1_SYNCNOTES_BASE_URL`) y verifica en tiempo de ejecución que `targetUrl.origin === baseUrl.origin`.
3. **Separación estricta de superficies:**
   - **`agent_tool` (expuestas al agente):** Solo operaciones explícitamente aprobadas y habilitadas para el estudiante (`agentExposed: true && enabled: true`).
   - **`internal_platform` (internas de plataforma):** Polling de operaciones asíncronas y lectura de bloques normalizados (`syncnotes_consultar_operacion`, `syncnotes_consultar_contenido`, `syncacademia_consultar_operacion`, `syncacademia_sincronizar_canvas`). Rechazadas si el invocador es `agent` (`403 G1_OPERATION_FORBIDDEN_FOR_CALLER`).
   - **`admin` (administrativas):** `syncacademia_mantener_referencia`. Requiere rol `ADMIN`, contexto `admin`, scope `syncacademia:admin` y confirmación explícita. Nunca aparece como herramienta del agente ni es invocable por `USER`.
4. **Identidad delegada verificable (`CHAT-09`):** Cada llamada emite un JWT `HS256` de vida corta firmado para la audiencia exacta (`g1.syncacademia` o `g1.syncnotes`) y los scopes mínimos de la operación. Nunca se envía `x-owner-id` libre ni se expone el token al modelo o navegador.
5. **Validación estricta de entradas y salidas:** Toda operación habilitada valida argumentos antes del envío y valida el payload de respuesta de G1 (`502 G1_INVALID_OUTPUT` si incumple contrato).

---

## 2. Resolución de rutas español (OpenAPI) vs inglés (controlador G1)

Al contrastar `contracts/grupo1/syncnotes.openapi.json` con `services/grupo1-api/src/syncnotes/presentation/syncnotes.controller.ts` se detectaron rutas en español en OpenAPI frente a rutas en inglés en el controlador de SyncNotes:

| `operationId` | Ruta OpenAPI (`contracts/grupo1`) | Ruta real previa en `grupo1-api` | Resolución aplicada (`CHAT-10`) |
| --- | --- | --- | --- |
| `syncnotes_incorporar_material` | `POST /api/v1/syncnotes/materiales` | `POST /api/v1/syncnotes/materials/import` | Controlador expone ambos alias (`materials/import` y `materiales`) sin romper consumidores existentes. |
| `syncnotes_listar_materiales` | `GET /api/v1/syncnotes/materiales` | `GET /api/v1/syncnotes/materials` | Controlador expone ambos alias (`materials` y `materiales`). |
| `syncnotes_consultar_material` | `GET /api/v1/syncnotes/materiales/{materialId}` | `GET /api/v1/syncnotes/materials/:materialId` | Controlador expone ambos alias (`materials/:materialId` y `materiales/:materialId`). |
| `syncnotes_retirar_material` | `DELETE /api/v1/syncnotes/materiales/{materialId}` | `DELETE /api/v1/syncnotes/materials/:materialId` | Controlador expone ambos alias (`materials/:materialId` y `materiales/:materialId`). |
| `syncnotes_consultar_contenido` | `GET /api/v1/syncnotes/materiales/{materialId}/contenido` | `GET /api/v1/syncnotes/materials/:materialId/content` | Controlador expone ambos alias (`materials/:materialId/content` y `materiales/:materialId/contenido`). |
| `syncnotes_consultar_operacion` | `GET /api/v1/syncnotes/operaciones/{operationId}` | `GET /api/v1/syncnotes/operations/:operationId` | Controlador expone ambos alias (`operations/:operationId` y `operaciones/:operationId`). |
| `syncnotes_consultar_apuntes` | `POST /api/v1/syncnotes/consultas` | `POST /api/v1/syncnotes/consultas` | Coinciden exactamente. |
| `syncacademia_importar_horario` | `POST /api/v1/syncacademia/importaciones/horario` | `POST /api/v1/syncacademia/importaciones/horario` | Coinciden exactamente. |

### Otras divergencias detectadas entre OpenAPI y G1 real (resueltas en adaptador)

- **Envoltorio de respuesta:** SyncAcademia devuelve `{ data, meta }` (alineado con OpenAPI), mientras que los endpoints actuales de SyncNotes devuelven DTOs planos (`{ items, nextCursor, hasMore }`, `{ operationId, status, ... }`, etc.). Los validadores de salida del catálogo validan la forma real de cada controlador.
- **Campo `ownerId` en `syncnotes_incorporar_material`:** El DTO de G1 exige `ownerId` en el body y lo contrasta contra `claims.sub` en modo integrado. El validador de `chat-api` **prohíbe** que el modelo envíe `ownerId` e inyecta automáticamente `ownerId: user.userId` desde la sesión verificada.
- **Filtro `subjectId` en `syncnotes_listar_materiales`:** OpenAPI lo declara requerido; el controlador G1 lo acepta como opcional junto con filtros adicionales (`periodId`, `format`, `sourceType`, `documentId`, `search`, `accessRole`, `versionStatus`, `sortBy`, `sortOrder`, `limit`, `cursor`).

---

## 3. Catálogo completo por `operationId`

### 3.1 Operaciones MVP habilitadas (`enabled: true`) — 9 operaciones

| `operationId` | Servicio | Categoría | Agente | Método | Ruta real (y alias ES) | Permisos (`scope` / rol) | Confirmación | Idempotencia | Timeout | Éxito | Errores |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `syncacademia_importar_horario` | `g1.syncacademia` | `agent_tool` | Sí | `POST` | `/api/v1/syncacademia/importaciones/horario` | `syncacademia:write` (`USER`, `ADMIN`) | `not_required` | `optional` | 2000 ms | `202` | `400,401,403,404,409,413,415,422,429,503,504` |
| `syncacademia_consultar_recursos` | `g1.syncacademia` | `agent_tool` | Sí | `GET` | `/api/v1/syncacademia/recursos` | `syncacademia:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3000 ms | `200` | `400,401,403,404,409,422,429,503,504` |
| `syncnotes_incorporar_material` | `g1.syncnotes` | `agent_tool` | Sí | `POST` | `/api/v1/syncnotes/materials/import` (`/materiales`) | `syncnotes:write` (`USER`, `ADMIN`) | `not_required` | `required` | 2000 ms | `202` | `400,401,403,404,409,413,415,422,429,503,504` |
| `syncnotes_listar_materiales` | `g1.syncnotes` | `agent_tool` | Sí | `GET` | `/api/v1/syncnotes/materials` (`/materiales`) | `syncnotes:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3000 ms | `200` | `400,401,403,404,409,422,429,503,504` |
| `syncnotes_consultar_material` | `g1.syncnotes` | `agent_tool` | Sí | `GET` | `/api/v1/syncnotes/materials/:materialId` (`/materiales/:materialId`) | `syncnotes:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3000 ms | `200` | `400,401,403,404,422,429,503,504` |
| `syncnotes_retirar_material` | `g1.syncnotes` | `agent_tool` | Sí | `DELETE` | `/api/v1/syncnotes/materials/:materialId` (`/materiales/:materialId`) | `syncnotes:write` (`USER`, `ADMIN`) | **`explicit`** (`X-Confirmation-Id`) | `required` | 3000 ms | `200` | `400,401,403,404,409,422,429,503,504` |
| `syncnotes_consultar_apuntes` | `g1.syncnotes` | `agent_tool` | Sí | `POST` | `/api/v1/syncnotes/consultas` | `syncnotes:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3500 ms | `200` | `400,401,403,404,422,429,503,504` |
| `syncnotes_consultar_operacion` | `g1.syncnotes` | `internal_platform` | **No** | `GET` | `/api/v1/syncnotes/operations/:operationId` (`/operaciones/:operationId`) | `syncnotes:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3000 ms | `200` | `400,401,403,404,422,429,503,504` |
| `syncnotes_consultar_contenido` | `g1.syncnotes` | `internal_platform` | **No** | `GET` | `/api/v1/syncnotes/materials/:materialId/content` (`/materiales/:materialId/contenido`) | `syncnotes:read` (`USER`, `ADMIN`) | `not_required` | `not_applicable` | 3000 ms | `200` | `400,401,403,404,422,429,503,504` |

### 3.2 Operaciones declaradas en OpenAPI aún no habilitadas en este catálogo (`enabled: false`) — 12 operaciones

| `operationId` | Servicio | Categoría | Agente | Método | Ruta OpenAPI | Estado G1 | Permisos | Confirmación |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `syncacademia_mantener_referencia` | `g1.syncacademia` | **`admin`** | **No** | `PUT` | `/api/v1/syncacademia/referencias/:referenceId` | `pending_g1` | `syncacademia:admin` (**solo `ADMIN`**) | **`explicit`** |
| `syncacademia_consultar_operacion` | `g1.syncacademia` | `internal_platform` | **No** | `GET` | `/api/v1/syncacademia/operaciones/:operationId` | `pending_g1` | `syncacademia:read` | `not_required` |
| `syncacademia_sincronizar_canvas` | `g1.syncacademia` | `internal_platform` | **No** | `POST` | `/api/v1/syncacademia/integraciones/canvas/sincronizacion` | `deferred` | `syncacademia:write` | `not_required` |
| `syncacademia_consultar_extraccion` | `g1.syncacademia` | `agent_tool` | Sí (cuando se habilite) | `GET` | `/api/v1/syncacademia/importaciones/:importId` | `pending_g1` | `syncacademia:read` | `not_required` |
| `syncacademia_confirmar_horario` | `g1.syncacademia` | `agent_tool` | Sí (cuando se habilite) | `POST` | `/api/v1/syncacademia/importaciones/:importId/confirmacion` | `pending_g1` | `syncacademia:write` | **`explicit`** |
| `syncacademia_consultar_agenda` | `g1.syncacademia` | `agent_tool` | Sí (cuando se habilite) | `GET` | `/api/v1/syncacademia/agenda` | `pending_g1` | `syncacademia:read` | `not_required` |
| `syncacademia_consultar_evaluacion` | `g1.syncacademia` | `agent_tool` | Sí (cuando se habilite) | `GET` | `/api/v1/syncacademia/evaluaciones/:evaluationId` | `pending_g1` | `syncacademia:read` | `not_required` |
| `syncnotes_compartir_material` | `g1.syncnotes` | `agent_tool` | Sí (cuando se habilite) | `PUT` | `/api/v1/syncnotes/materiales/:materialId/audiencia` | `pending_g1` | `syncnotes:write` | **`explicit`** |
| `syncnotes_generar_guia` | `g1.syncnotes` | `agent_tool` | Sí (cuando se habilite) | `POST` | `/api/v1/syncnotes/guias` | `pending_g1` | `syncnotes:write` | `not_required` |
| `syncnotes_transcribir_audio` | `g1.syncnotes` | `agent_tool` | Sí (cuando se habilite) | `POST` | `/api/v1/syncnotes/transcripciones` | `pending_g1` | `syncnotes:write` | `not_required` |
| `syncnotes_consultar_producto` | `g1.syncnotes` | `agent_tool` | Sí (cuando se habilite) | `GET` | `/api/v1/syncnotes/productos/:productId` | `pending_g1` | `syncnotes:read` | `not_required` |
| `syncnotes_publicar_producto` | `g1.syncnotes` | `agent_tool` | Sí (cuando se habilite) | `POST` | `/api/v1/syncnotes/publicaciones` | `reserved` | `syncnotes:write` | **`explicit`** |

---

## 4. Ejemplos exitosos y de error por operación MVP (contrastados con G1 real y OpenAPI)

### 4.1 `syncacademia_importar_horario`
- **Solicitud exitosa (`POST /api/v1/syncacademia/importaciones/horario`, `Authorization: Bearer <jwt g1.syncacademia>`):**
  ```json
  {
    "documentId": "doc-horario-2026-01",
    "periodId": "2026-1",
    "purpose": "academic_schedule_import",
    "declaredFormat": "application/pdf"
  }
  ```
- **Respuesta exitosa (`202 Accepted`):**
  ```json
  {
    "data": {
      "operationId": "00000000-0000-4000-8000-000000000201",
      "status": "queued",
      "statusUrl": "/api/v1/syncacademia/operaciones/00000000-0000-4000-8000-000000000201"
    },
    "meta": {
      "requestId": "req-sa-01",
      "generatedAt": "2026-12-27T20:00:00.000Z",
      "completeness": "complete",
      "warnings": [],
      "missingFields": []
    }
  }
  ```
- **Caso de error (`400 BAD_REQUEST` / `G1_INVALID_INPUT`):** Enviar `documentId: "https://evil.example/horario.pdf"` o `studentId` en el body es rechazado antes del envío por el validador de entrada (`G1_INVALID_INPUT`) y también por `ImportScheduleRequestDto` en G1 (`400 BAD_REQUEST`).

### 4.2 `syncnotes_incorporar_material`
- **Solicitud exitosa (`POST /api/v1/syncnotes/materials/import` o `POST /api/v1/syncnotes/materiales`, `Idempotency-Key: idem-import-1`):**
  ```json
  {
    "documentId": "doc-apuntes-01",
    "subjectId": "INF-101",
    "periodId": "2026-1",
    "purpose": "study",
    "fileName": "clase1.pdf",
    "fileSize": 4096,
    "mediaType": "application/pdf"
  }
  ```
  *(Nota: `chat-api` inyecta `ownerId: user.userId` desde la sesión autenticada.)*
- **Respuesta exitosa (`202 Accepted`):**
  ```json
  {
    "operationId": "66666666-6666-4666-8666-666666666661",
    "status": "queued",
    "statusUrl": "/api/v1/syncnotes/operations/66666666-6666-4666-8666-666666666661",
    "materialId": "33333333-3333-4333-8333-333333333331",
    "expiresAt": "2027-01-03T18:00:00.000Z"
  }
  ```
- **Caso de error (`400 G1_IDEMPOTENCY_KEY_REQUIRED` / `415 UNSUPPORTED_FORMAT`):** Omitir `Idempotency-Key` falla en el catálogo con `400 G1_IDEMPOTENCY_KEY_REQUIRED`; enviar formato no soportado falla con `400`/`415`.

### 4.3 `syncnotes_listar_materiales`
- **Solicitud exitosa (`GET /api/v1/syncnotes/materials?subjectId=INF-101&limit=10` o `/api/v1/syncnotes/materiales`):**
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "items": [],
    "nextCursor": null,
    "hasMore": false
  }
  ```
- **Caso de error (`401 AUTHENTICATION_REQUIRED` / `502 G1_INVALID_OUTPUT`):** Sin Bearer JWT en modo integrado, G1 devuelve `401 AUTHENTICATION_REQUIRED`. Si upstream retorna un payload sin `{ items, nextCursor, hasMore }`, `chat-api` devuelve `502 G1_INVALID_OUTPUT`.

### 4.4 `syncnotes_consultar_material`
- **Solicitud exitosa (`GET /api/v1/syncnotes/materials/:materialId` o `/api/v1/syncnotes/materiales/:materialId`):**
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "materialId": "33333333-3333-4333-8333-333333333331",
    "subjectId": "INF-101",
    "title": "Apuntes Nube",
    "status": "ACTIVE"
  }
  ```
- **Caso de error (`403 ACCESS_DENIED`):** Solicitar un `materialId` perteneciente a otro estudiante retorna `403 ACCESS_DENIED` desde `MaterialAccessService` en G1 y `G1CatalogError` con `httpStatus: 403`.

### 4.5 `syncnotes_retirar_material`
- **Solicitud exitosa (`DELETE /api/v1/syncnotes/materials/:materialId?expectedVersion=1&confirm=true`, `X-Confirmation-Id: conf-retire-01`, `Idempotency-Key: idem-retire-01`):**
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "materialId": "33333333-3333-4333-8333-333333333331",
    "status": "REVOKED",
    "state": "revoked",
    "version": 1
  }
  ```
- **Casos de error (`422 G1_CONFIRMATION_REQUIRED` / `409 VERSION_CONFLICT`):** Invocar sin `confirmationId` falla antes de llamar a G1 con `422 G1_CONFIRMATION_REQUIRED`; enviar un `expectedVersion` obsoleto retorna `409 VERSION_CONFLICT` desde G1.

### 4.6 `syncnotes_consultar_apuntes`
- **Solicitud exitosa (`POST /api/v1/syncnotes/consultas`):**
  ```json
  {
    "question": "Que es serverless?",
    "subjectId": "INF-101",
    "maxCitations": 3
  }
  ```
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "answerStatus": "answered",
    "answer": "Segun tus apuntes...",
    "citations": [],
    "limitations": []
  }
  ```
- **Caso de error (`400 G1_INVALID_INPUT`):** Enviar `question: ""` o `maxCitations: 50` falla validación de entrada antes de contactar a G1.

### 4.7 `syncnotes_consultar_operacion` *(interna de plataforma)*
- **Solicitud exitosa (`callerContext: "platform_internal"`, `GET /api/v1/syncnotes/operations/:operationId` o `/operaciones/:operationId`):**
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "operationId": "op-123",
    "status": "succeeded",
    "statusUrl": "/api/v1/syncnotes/operations/op-123"
  }
  ```
- **Casos de error (`403 G1_OPERATION_FORBIDDEN_FOR_CALLER` / `404 OPERATION_NOT_FOUND`):** Si el agente intenta llamarla (`callerContext: "agent"`), el catálogo bloquea con `403`. Si la operación no existe en G1, retorna `404 OPERATION_NOT_FOUND`.

### 4.8 `syncnotes_consultar_contenido` *(interna de plataforma)*
- **Solicitud exitosa (`callerContext: "platform_internal"`, `GET /api/v1/syncnotes/materials/:materialId/content?versionNumber=1` o `/materiales/:materialId/contenido`):**
- **Respuesta exitosa (`200 OK`):**
  ```json
  {
    "materialId": "33333333-3333-4333-8333-333333333331",
    "blockCount": 0,
    "blocks": []
  }
  ```
- **Caso de error (`401 AUTHENTICATION_REQUIRED` / `403 G1_OPERATION_FORBIDDEN_FOR_CALLER`):** Bloqueada para `agent` (`403`) y rechazada por G1 sin Bearer JWT (`401`).

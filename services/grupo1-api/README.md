# Grupo 1 API — Guía de arranque, límites y entrega (SyncNotes)

Aplicación NestJS que aloja los servicios de Grupo 1 en módulos, rutas y tablas Prisma separados:

- **SyncNotes** (`/api/v1/syncnotes`): incorporación privada, extracción, normalización, listado paginado, contenido autorizado, consultas extractivas con citas o abstención, retiro lógico, idempotencia/retención y eventos lógicos de dominio.
- **SyncAcademia** (`/api/v1/syncacademia`): coexiste dentro de `grupo1-api` sin compartir tablas ni acceder a datos de SyncNotes.
- **Swagger / OpenAPI**: publicado en `GET /docs` al iniciar el servidor (ver [src/main.ts](src/main.ts)).

> Esta guía se centra en **SyncNotes** (`SN-20`) y no documenta ChronoStudy ni otros grupos.

---

## 1. Requisitos y arranque local / Docker

### Requisitos

- Node.js 22 o superior
- npm 10 o superior
- Docker Desktop con Docker Compose

### Paso 1 — Levantar PostgreSQL con Docker Compose

Desde la raíz del repositorio:

```powershell
docker compose -f infra/docker/compose.yaml up -d --wait postgres
```

> **Nota para Windows:** si el puerto `5432` está reservado o bloqueado por permisos de red en Windows, levanta PostgreSQL en otro puerto usando `POSTGRES_PORT`:
> ```powershell
> $env:POSTGRES_PORT="55432"
> docker compose -f infra/docker/compose.yaml up -d --wait postgres
> ```

### Paso 2 — Configurar variables de entorno

Copia `.env.example` a `.env` (nunca versiones `.env` ni credenciales reales) o exporta las variables en tu sesión:

```powershell
Set-Location services/grupo1-api
Copy-Item .env.example .env
```

Ajusta `DATABASE_URL` al puerto real (por ejemplo `127.0.0.1:5432` o `127.0.0.1:55432`).

### Paso 3 — Generar cliente Prisma, migrar y cargar seed sintético

Desde `services/grupo1-api`:

```powershell
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:deploy
npm.cmd run prisma:seed
```

Las migraciones de [prisma/migrations](prisma/migrations) se ejecutan sobre una base PostgreSQL limpia y son repetibles. Consulta [prisma/README.md](prisma/README.md) para el detalle de tablas de SyncNotes (`owners`, `study_materials`, `material_versions`, `content_blocks`, `processing_operations`, `material_permissions`, `sources`).

### Paso 4 — Arrancar la API y verificar salud

```powershell
# Desarrollo
npm.cmd run start:dev

# Producción (requiere npm.cmd run build)
npm.cmd run build
npm.cmd run start:prod
```

Endpoints de verificación (sin secretos en la respuesta):

- `GET http://127.0.0.1:3000/` — salud raíz de `grupo1-api`
- `GET http://127.0.0.1:3000/api/v1/syncnotes` — salud de SyncNotes (`status: "ok"`, `service`, `module`)
- `GET http://127.0.0.1:3000/api/v1/syncacademia` — salud de SyncAcademia
- `GET http://127.0.0.1:3000/docs` — documentación interactiva Swagger/OpenAPI

También existe `services/grupo1-api/Dockerfile` y el servicio `grupo1-api` en [infra/docker/compose.yaml](../../infra/docker/compose.yaml) que ejecuta `prisma:migrate:deploy` seguido de `start:prod` cuando PostgreSQL está saludable.

---

## 2. Variables de entorno y límites configurables

Plantilla completa en [.env.example](.env.example). Valores por defecto definidos en [src/syncnotes/syncnotes.config.ts](src/syncnotes/syncnotes.config.ts), [src/syncnotes/material-list.utils.ts](src/syncnotes/material-list.utils.ts) y [src/main.ts](src/main.ts):

| Variable | Defecto en código | Propósito |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP de `grupo1-api`. |
| `API_VERSION` | `0.0.1` | Versión publicada en el documento Swagger. |
| `DATABASE_URL` | *(requerida)* | Cadena de conexión PostgreSQL usada por Prisma. |
| `SYNCNOTES_SERVICE_NAME` | `g1.syncnotes` | Nombre reportado por el endpoint de salud de SyncNotes. |
| `SYNCNOTES_CURSOR_SECRET` | fallback interno | Secreto HMAC opcional para firmar cursores opacos del listado (configurar valor seguro por entorno; nunca versionar). |
| `SYNCNOTES_MIN_FILE_SIZE_BYTES` | `1024` | Tamaño mínimo permitido (bytes). |
| `SYNCNOTES_MAX_FILE_SIZE_BYTES` | `26214400` (25 MiB) | Tamaño máximo general por defecto (bytes). |
| `SYNCNOTES_MAX_PDF_SIZE_BYTES` | `SYNCNOTES_MAX_FILE_SIZE_BYTES` | Tamaño máximo específico para PDF (bytes). |
| `SYNCNOTES_MAX_XLSX_SIZE_BYTES` | `SYNCNOTES_MAX_FILE_SIZE_BYTES` | Tamaño máximo específico para `.xlsx` (bytes). |
| `SYNCNOTES_MAX_PDF_PAGES` | `100` | Límite máximo de páginas declaradas/extraídas para PDF. |
| `SYNCNOTES_MAX_XLSX_SHEETS` | `50` | Límite máximo de hojas para `.xlsx`. |
| `SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS` | `24` | Ventana de deduplicación de `Idempotency-Key` (también acepta `SYNCNOTES_IDEMPOTENCY_WINDOW_MS`). |
| `SYNCNOTES_IDEMPOTENCY_KEY_MAX_LENGTH` | `128` | Longitud máxima de `Idempotency-Key`. |
| `SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY` | `false` | Si es `true`, exige `Idempotency-Key` en escrituras. |
| `SYNCNOTES_OPERATION_RETENTION_DAYS` | `7` | Retención de operaciones exitosas (también acepta `SYNCNOTES_OPERATION_RETENTION_HOURS` / `_MS`). |
| `SYNCNOTES_FAILED_OPERATION_RETENTION_HOURS` | `24` | Retención de operaciones fallidas (también acepta `_MS`). |
| `SYNCNOTES_RETIRED_MATERIAL_RETENTION_HOURS` | `24` | Retención previa a purga de material retirado (también acepta `_MS`). |
| `SYNCNOTES_PROCESSING_TIMEOUT_MS` | `120000` | Plazo máximo de procesamiento por trabajo asíncrono (ms). |
| `SYNCNOTES_MAX_CONCURRENT_OPERATIONS` | `4` | Concurrencia máxima del worker local. |
| `SYNCNOTES_CLEANUP_BATCH_SIZE` | `100` | Tamaño de lote para limpieza de temporales/artefactos vencidos. |
| `SYNCNOTES_CLEANUP_INTERVAL_MS` | `0` | Intervalo de limpieza periódica (`0` desactiva el timer automático). |
| `SYNCACADEMIA_EVENT_DISPATCH_INTERVAL_MS` | `2000` | Frecuencia con la que se envían los eventos académicos pendientes (`0` desactiva el envío y la limpieza). |
| `REDIS_URL` | *(opcional)* | Transporte local de eventos (Redis Streams). Sin ella, los eventos académicos quedan registrados sin enviarse. |
| `G1_AUTH_MODE` | `local_double` (plantilla: `integrated`) | Modo de autenticación: `integrated` / `platform_auth` exige JWT delegado firmado desde `chat-api`; `local_double` solo para pruebas locales aisladas. |
| `AURA_DELEGATED_TOKEN_SECRET` | *(requerida en `integrated`)* | Secreto compartido HS256 (mínimo 32 caracteres) para verificar JWT delegados de `chat-api`; nunca versionar un secreto real. |
| `AURA_DELEGATED_TOKEN_ISSUER` | `aura.chat-api` | Emisor esperado (`iss`) de los JWT delegados. |
| `AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS` | `5` | Tolerancia de desfase horario en segundos (`0`–`60`) al validar `exp` y `nbf`. |

### Identidad delegada verificable en modo integrado (`CHAT-09`)

Cuando `G1_AUTH_MODE=integrated` (o `platform_auth`), tanto SyncAcademia (`aud: g1.syncacademia`) como SyncNotes (`aud: g1.syncnotes`) exigen `Authorization: Bearer <jwt>` firmado con HS256 usando `AURA_DELEGATED_TOKEN_SECRET` y emitido por `AURA_DELEGATED_TOKEN_ISSUER`. En este modo se rechazan con `401` tokens ausentes, vencidos, mal firmados, de otra audiencia, sintéticos locales y solicitudes que solo envían `x-owner-id`, y con `403` accesos cruzados, scopes insuficientes o `x-owner-id` conflictivo. Ver [docs/IDENTIDAD_DELEGADA_CHAT_G1.md](../../docs/IDENTIDAD_DELEGADA_CHAT_G1.md).

### Decisiones pendientes (no ratificadas aún)

- **Soporte `.xls` legado:** **NO certificado** mientras siga pendiente de ratificación; las peticiones `.xls` se rechazan de forma explícita.
- **Tamaño máximo definitivo:** el código aplica `25 MiB` (`26214400` bytes) por defecto configurable; la ficha contractual [SYNCNOTES.md](../../contracts/grupo1/SYNCNOTES.md) propone `20 MiB` para PDF. El valor definitivo requiere ratificación del equipo.
- **OCR avanzado:** detección de PDF sin texto suficiente implementada (`requiresReview`/`ocrRequired`), pero OCR completo fuera de esta fase.
- **Transporte físico de eventos:** eventos lógicos AsyncAPI 3.0.0 definidos, sin broker ni bindings elegidos.
- **Identidad y pertenencias definitivas:** la autorización actual usa `Owner` y `MaterialPermission` (`USER + VIEWER`); el proveedor definitivo de pertenencias de curso/sección/grupo está pendiente.

---

## 3. Rutas reales y dependencias de SyncNotes

Definidas en [src/syncnotes/syncnotes.controller.ts](src/syncnotes/syncnotes.controller.ts) bajo `/api/v1/syncnotes`:

| Método y ruta | `operationId` | Agente (`x-agent.exposed`) | Descripción y autorización |
| --- | --- | --- | --- |
| `GET /api/v1/syncnotes` | `syncnotes_salud` | `false` (interna) | Salud del módulo SyncNotes sin secretos. |
| `POST /api/v1/syncnotes/materials/import` | `syncnotes_incorporar_material` | `true` | Valida referencia `documentId` (PDF o `.xlsx`), registra material `PRIVATE`, crea operación `queued` y responde `202`. Soporta `Idempotency-Key` y `x-correlation-id`/`x-request-id`. |
| `GET /api/v1/syncnotes/operations/:operationId` | `syncnotes_consultar_operacion` | `false` (interna) | Estado (`queued`, `processing`, `succeeded`, `failed`) y `resultRefs`. Solo propietario autorizado. |
| `GET /api/v1/syncnotes/materials` | `syncnotes_listar_materiales` | `true` | Listado paginado con filtros combinables `AND`, `limit` (`1..100`, defecto `20`) y cursor opaco vinculado a actor, filtros y orden. |
| `GET /api/v1/syncnotes/materials/:materialId` | `syncnotes_consultar_material` | `true` | Ficha del material (metadatos, ámbito, versión y fuente). Solo propietario o permiso `USER + VIEWER` sobre material `ACTIVE`. |
| `GET /api/v1/syncnotes/materials/:materialId/content` | `syncnotes_consultar_contenido` | `false` (protegida) | Bloques estructurados y `sourceLocator` (destino protegido de las citas). Aplica la misma autorización que la ficha. |
| `POST /api/v1/syncnotes/consultas` | `syncnotes_consultar_apuntes` | `true` | Consulta extractiva determinística (`1..2000` caracteres). Devuelve `answered` con citas trazables o `insufficient_evidence` con `citations: []` y `limitations`. |
| `DELETE /api/v1/syncnotes/materials/:materialId` | `syncnotes_retirar_material` | `true` | Retiro lógico (`REVOKED`) con `expectedVersion` y confirmación; bloquea de inmediato listados, ficha, contenido y consultas. |

### Dependencias reales y puertos desacoplados

- **Persistencia:** PostgreSQL a través de Prisma (`src/syncnotes/prisma.service.ts` + `prisma/schema.prisma`). Sin SQL disperso en controladores y sin acceso a tablas de SyncAcademia.
- **Puertos DI inyectables (sin acoplar todavía a servicios externos):**
  - `SYNCNOTES_PDF_DOCUMENT_READER` y `SYNCNOTES_XLSX_DOCUMENT_READER`: lectura binaria autorizada por `documentId` (sin descargas desde URLs arbitrarias). Cuando están presentes, `SyncnotesImportPipelineExecutor` encadena extracción + normalización automáticamente dentro del worker.
  - `SYNCNOTES_ACTOR_IDENTITY_RESOLVER`: resolución externa de identidad de plataforma.
  - `SYNCNOTES_DOMAIN_EVENT_TRANSPORT`: transporte físico para eventos lógicos AsyncAPI.

---

## 4. Privacidad por defecto, formatos, rechazos y ejemplos

### Privacidad por defecto

- Todo material incorporado nace con `visibility: "PRIVATE"`.
- Conocer un `materialId` o `operationId` **no concede acceso**; otro usuario recibe `403` y no ve el material en listados ni en consultas.
- Un scope de cliente (`x-syncnotes-scope`) por sí solo **no sustituye** la autorización por propietario o permiso explícito `USER + VIEWER`.

### Formatos aprobados vs. rechazados

- **Aprobados:** PDF (`application/pdf`, `.pdf`) y Excel OOXML sin macros (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `.xlsx`).
- **Rechazados:** `.xls` legado (no certificado), `.xlsm` o libros con macros, archivos corruptos, protegidos/cifrados, fuera de tamaño/páginas/hojas configurados, inconsistencia MIME/extensión y URLs arbitrarias en `documentId`.

### Errores HTTP (`application/problem+json`)

| Estado | Códigos representativos | Cuándo ocurre |
| --- | --- | --- |
| `401` | `MATERIAL_NOT_AUTHORIZED` | Identidad del solicitante ausente o inválida. |
| `403` | `DOCUMENT_NOT_AUTHORIZED`, `MATERIAL_NOT_AUTHORIZED` | Acceso cruzado, material ajeno/archivado/revocado o cursor de otro usuario. |
| `404` | `MATERIAL_NOT_FOUND` | Material u operación inexistente. |
| `409` | `IDEMPOTENCY_KEY_CONFLICT`, `VERSION_CONFLICT` | Reuso de `Idempotency-Key` con payload distinto o `expectedVersion` obsoleta. |
| `413` | `FILE_TOO_LARGE` | `fileSize` supera el límite máximo configurado. |
| `415` | `UNSUPPORTED_FORMAT` | Formato no soportado (incluye `.xls` legado y `.xlsm`). |
| `422` | `FILE_TOO_SMALL`, `CORRUPTED_DOCUMENT`, `DOCUMENT_PROTECTED`, `MACROS_NOT_ALLOWED`, `INVALID_DOCUMENT_REFERENCE`, `LEGACY_XLS_NOT_SUPPORTED` | Metadatos/archivo inválidos, regla de seguridad o extracción de `.xls`. |
| `503` | `SOURCE_UNAVAILABLE`, `DEPENDENCY_UNAVAILABLE` | Fuente o dependencia de persistencia temporalmente no disponible. |

### Ejemplos rápidos (PowerShell)

**Incorporar PDF privado (`202 Accepted`):**

```powershell
$body = @{
  documentId = "doc-ejemplo-001"
  ownerId    = "student-example-01"
  subjectId  = "subject-calculo-1"
  periodId   = "period-2026-2"
  purpose    = "study"
  fileName   = "apuntes-calculo.pdf"
  fileSize   = 24576
  mediaType  = "application/pdf"
  extension  = ".pdf"
  metadata   = @{ title = "Apuntes de Cálculo I"; pageCount = 2 }
} | ConvertTo-Json -Depth 4

Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:3000/api/v1/syncnotes/materials/import" `
  -Headers @{ "Idempotency-Key" = "idem-ejemplo-001" } `
  -ContentType "application/json" `
  -Body $body
```

**Consultar apuntes con citas o abstención (`200 OK`):**

```powershell
$query = @{
  question  = "¿Qué relaciona el teorema fundamental del cálculo?"
  subjectId = "subject-calculo-1"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:3000/api/v1/syncnotes/consultas" `
  -Headers @{ "x-owner-id" = "student-example-01" } `
  -ContentType "application/json" `
  -Body $query
```

Cuando no existe respaldo en el material autorizado, la API responde HTTP `200` con `answerStatus: "insufficient_evidence"`, `citations: []` y `limitations` no vacío.

**Ejemplo de rechazo de `.xls` legado (`415 Unsupported Media Type`):**

Enviar `extension: ".xls"` y `mediaType: "application/vnd.ms-excel"` devuelve `application/problem+json` con `status: 415` y `code: "UNSUPPORTED_FORMAT"`.

---

## 5. Matriz de capacidades (Implementado vs. Simulado vs. Reservado)

| Capacidad | Estado | Evidencia / detalle |
| --- | --- | --- |
| Módulo aislado `/api/v1/syncnotes`, salud y Swagger | **Implementado** | `syncnotes.module.ts`, `syncnotes.controller.ts`, `GET /docs`. |
| Modelo Prisma y migraciones repetibles | **Implementado** | `prisma/schema.prisma`, 4 migraciones aplicadas sobre PostgreSQL 17 limpio + seed sintético. |
| Validación de entrada PDF y `.xlsx` (rechazo de `.xls`, macros, límites, URLs) | **Implementado** | `import-validation.ts` + pruebas unitarias y E2E SN-19. |
| Worker asíncrono (`202` + `statusUrl`) y pipeline extracción/normalización | **Implementado** | `import-worker.service.ts` + `import-pipeline-executor.service.ts`. |
| Extractores PDF (páginas) y `.xlsx` (hojas/celdas/rangos, sin recálculo de fórmulas ni macros) | **Implementado** | `pdf-parser.ts`, `pdf-extraction.service.ts`, `xlsx-parser.ts`, `xlsx-extraction.service.ts`. |
| Normalización versionada sin sobrescribir versiones previas | **Implementado** | `content-normalization.service.ts`. |
| Privacidad por defecto (`PRIVATE`) y control de acceso por propietario/`VIEWER` | **Implementado** | `material-access.service.ts` + pruebas SN-10 y SN-19. |
| Listado con filtros AND y cursor opaco vinculado a actor/filtros | **Implementado** | `material-list.utils.ts` + `GET /materials`. |
| Consulta de contenido autorizado y consultas con citas / `insufficient_evidence` | **Implementado** | `consultation.utils.ts` + `GET /materials/:id/content` + `POST /consultas`. |
| Retiro lógico inmediato (`REVOKED`) con `expectedVersion` | **Implementado** | `DELETE /materials/:id` + `syncnotes.retirement.e2e-spec.ts`. |
| Idempotencia (`Idempotency-Key`, `409` en conflicto) y retención/limpieza | **Implementado** | `syncnotes-idempotency.utils.ts` + `syncnotes-retention-cleanup.service.ts`. |
| Cliente contractual del chat (solo operaciones aprobadas `x-agent.exposed`) | **Implementado** | `chat-catalog.ts`, `chat-client.service.ts`, `syncnotes.chat-integration.e2e-spec.ts`. |
| Lectura de bytes desde almacenamiento de plataforma | **Simulado / Puerto DI** | Detrás de `SYNCNOTES_PDF_DOCUMENT_READER` y `SYNCNOTES_XLSX_DOCUMENT_READER`; en pruebas SN-19 se inyectan lectores sintéticos en memoria. |
| Resolución de identidad de plataforma | **Simulado / Puerto DI** | Detrás de `SYNCNOTES_ACTOR_IDENTITY_RESOLVER`; actualmente resuelve por `Owner` y cabeceras/parámetros de identidad. |
| Transporte físico de eventos AsyncAPI 3.0.0 | **Simulado / Puerto DI** | Sobre lógico implementado (`domain-event-publisher.service.ts`), sin broker configurado (`SYNCNOTES_DOMAIN_EVENT_TRANSPORT` es `undefined` por defecto). |
| Formato Excel `.xls` legado | **Reservado (no certificado)** | Rechazado explícitamente (`415 UNSUPPORTED_FORMAT` / `422 LEGACY_XLS_NOT_SUPPORTED`). |
| Compartición por curso/sección/grupo (`PUT /materiales/{id}/audiencia`) | **Reservado** | Depende de proveedor de pertenencias verificables. |
| Generación de guías (`POST /guias`) | **Reservado** | Fuera del alcance actual de la primera fase. |
| Transcripción de audio (`POST /transcripciones`) | **Reservado** | Fuera del alcance actual de la primera fase. |
| Publicación externa en Google Docs / Notion (`POST /publicaciones`) | **Reservado** | Sin conectores ni autorización externa ratificada. |

---

## 6. Pruebas y evidencia registrada de SN-19

### Comandos de validación (desde `services/grupo1-api`)

```powershell
# Validación de esquema y generación de cliente Prisma
npx.cmd prisma validate
npm.cmd run prisma:generate

# Compilación y lint
npm.cmd run build
npm.cmd run lint

# Pruebas unitarias y E2E locales (sin requerir PostgreSQL)
npm.cmd test
npm.cmd run test:e2e
npm.cmd run test:sn19:local

# Prueba de plataforma SN-19 contra PostgreSQL real.
# Node carga DATABASE_URL desde .env para Vitest; si falta, la suite se omite.
node --env-file=.env --run prisma:migrate:deploy
node --env-file=.env --run test:sn19:platform
# Comprobar que el resultado diga "7 passed", no "skipped".
```

### Evidencia SN-19 (ejecutada el 2026-12-23)

Revalidación del 2026-12-27: PostgreSQL local saludable, cuatro migraciones aplicadas sin pendientes y `test:sn19:platform` con **7/7 pruebas aprobadas**. Los lectores de PDF y Excel de esta prueba siguen siendo fixtures sintéticos inyectados; la prueba valida el recorrido HTTP y la persistencia real en PostgreSQL.

Fixtures sintéticos reproducibles en [src/syncnotes/testing/sn19-fixtures.ts](src/syncnotes/testing/sn19-fixtures.ts).

| Caso SN-19 | Local (`test:sn19:local`) | Plataforma (`test:sn19:platform`, PostgreSQL 17) | Resultado verificado |
| --- | --- | --- | --- |
| PDF privado incorporado y consultado con citas | **PASS** | **PASS** | `202` → `succeeded` → listado `PRIVATE` → `/content` (`page: 1`, `page: 2`) → `POST /consultas` `answered` con citas trazables (`materialId`, `fragmentId`, `versionNumber`, `locator`, `url`). |
| Excel `.xlsx` ratificado conserva hoja y celda | **PASS** | **PASS** | Conserva `sheetName` (`Notas`, `Ejercicios`), `row`, `range` y `sheetRange`; la fila vacía 4 no genera texto falso; cita conserva `format: 'xlsx'` y `sheetName: 'Notas'`. |
| `.xls` legado (no certificado) | **PASS** | **PASS** | Rechazo `415 UNSUPPORTED_FORMAT` (`application/problem+json`) sin persistir material. |
| Archivo inválido o fuera de límite | **PASS** | **PASS** | `413 FILE_TOO_LARGE`, `422 FILE_TOO_SMALL`, `422 CORRUPTED_DOCUMENT`, `422 DOCUMENT_PROTECTED`, `422 MACROS_NOT_ALLOWED`, `415` `.xlsm`, `422 INVALID_DOCUMENT_REFERENCE`. |
| Privacidad por defecto / otro usuario | **PASS** | **PASS** | `ownerB` obtiene lista vacía, `403` en ficha/`/content`/`POST /consultas` con `materialId` ajeno y sin filtraciones en consulta general. |
| Reintento idempotente | **PASS** | **PASS** | Misma `Idempotency-Key` + mismo payload reutiliza `operationId`/`materialId` (`1` `StudyMaterial`, `1` `INGEST`); payload distinto devuelve `409 IDEMPOTENCY_KEY_CONFLICT`. |
| Consulta sin respaldo | **PASS** | **PASS** | HTTP `200` con `answerStatus: 'insufficient_evidence'`, `citations: []` y `limitations` no vacío. |
| Coexistencia con SyncAcademia | N/A | **PASS** | `/`, `/api/v1/syncacademia` y `/api/v1/syncnotes` responden `200`. |

**Resumen de ejecución:**
- `test:sn19:local`: **6/6 passed** (`796 ms`)
- `test:sn19:platform`: **7/7 passed** (`2.50 s`, tras `4` migraciones aplicadas sobre PostgreSQL 17 limpio y seed)
- `import-pipeline-executor.service.spec.ts`: **6/6 passed**
- `test:e2e`: **7 passed | 1 skipped** (`23 passed | 10 skipped` cuando `DATABASE_URL` no está definida)
- `build` y `lint`: exit `0` (`0` errores; `3` warnings preexistentes en `domain-events.utils.ts` y `syncnotes.events.spec.ts`)
- **Nota conocida en `npm.cmd test`:** `262 passed | 41 skipped | 1 failed`. El único fallo es preexistente y ajeno a SN-19/SN-20: [src/syncnotes/syncnotes.events.spec.ts](src/syncnotes/syncnotes.events.spec.ts#L341-L343) busca `docs/contratos/grupo1/grupo1.asyncapi.json`, mientras que en el repositorio el archivo reside en `contracts/grupo1/grupo1.asyncapi.json`.

---

## 7. Relación con el contrato de integración

- Ficha del servicio: [contracts/grupo1/SYNCNOTES.md](../../contracts/grupo1/SYNCNOTES.md)
- OpenAPI contractual: [contracts/grupo1/syncnotes.openapi.json](../../contracts/grupo1/syncnotes.openapi.json)
- AsyncAPI lógico: [contracts/grupo1/grupo1.asyncapi.json](../../contracts/grupo1/grupo1.asyncapi.json)

**Aclaración contractual (`CHAT-10`):** `SyncnotesController` mantiene las rutas en inglés existentes (`/materials`, `/materials/import`, `/materials/:materialId`, `/materials/:materialId/content`, `/operations/:operationId`) y expone en paralelo los alias en español declarados en `contracts/grupo1/syncnotes.openapi.json` (`GET/POST /materiales`, `GET/DELETE /materiales/:materialId`, `GET /materiales/:materialId/contenido`, `GET /operaciones/:operationId`), conservando la autenticación delegada (`CHAT-09`) y compatibilidad hacia atrás. Ver [docs/CATALOGO_OPERACIONES_G1.md](../../docs/CATALOGO_OPERACIONES_G1.md).

---

## 8. SyncAcademia — Recursos institucionales orientativos (`CHAT-11` / `AUR-73`)

`SyncacademiaModule` expone el endpoint de solo lectura para consultar recursos institucionales orientativos (laboratorios, bibliotecas y salas de estudio) con trazabilidad de fuente y confirmación presencial obligatoria:

- **Ruta:** `GET /api/v1/syncacademia/recursos` (`operationId: syncacademia_consultar_recursos`).
- **Autenticación y autorización (`CHAT-09`):** protegida por `ActorContextGuard` + `@RequireSyncacademiaScopes('syncacademia:read')`. Exige un Bearer delegado válido para la audiencia `g1.syncacademia` con scope `syncacademia:read` (`401 AUTHENTICATION_REQUIRED` si falta o es inválido; `403 ACCESS_DENIED` si carece del scope).
- **Parámetros de consulta (validados con `whitelist` y `forbidNonWhitelisted`):**
  - `kind`: `laboratory` | `library` | `study_room` (opcional).
  - `campus`: filtro de texto opcional por sede/campus (coincidencia insensible a mayúsculas, máximo 128 caracteres, sin caracteres de control ni esquemas URL).
  - `capability`: filtro de texto opcional por capacidad/equipamiento (coincidencia insensible a mayúsculas, máximo 128 caracteres, sin caracteres de control ni esquemas URL).
  - `limit`: entero entre `1` y `100` (opcional, por defecto `20`).
  - `cursor`: cursor opaco HMAC-SHA256 vinculado a los filtros activos y al orden determinístico `(name ASC, id ASC)`. Un cursor manipulado o reutilizado con filtros distintos responde `400 BAD_REQUEST` (`application/problem+json`).
- **Respuesta (`200 OK`, sobre `{ data: { items, page: { nextCursor } }, meta }`):**
  - Cada recurso incluye `resourceId`, `kind`, `name`, `campus`, `location`, `capacity` (si existe), `capabilities`, `weeklyWindows` (horarios ordinarios en zona `America/Caracas`), `conditions`, `requiresOnSiteConfirmation: true`, `knownExceptions` y `source` (`sourceId`, `title`, `documentId`, `version`, `reviewedAt`, `validFrom`, `validUntil`, `validationScope`).
  - Una consulta sin coincidencias devuelve `200 OK` con `items: []`, `page: { nextCursor: null }` y `meta.completeness: "complete"`.
  - Si un recurso carece de fuente verificada, `meta.warnings` incluye `UNVERIFIED_SOURCE`, `meta.missingFields` incluye `"source"` y `meta.completeness` pasa a `"partial"`.
- **Migración y seed:** la migración `20261228160000_add_institutional_resource_catalog_fields` amplía `institutional_resources` y `resource_availability` conservando valores por defecto compatibles, y `prisma/seed.mjs` carga fixtures sintéticos de biblioteca, laboratorio y sala de estudio.
- **Alcance y límites de `CHAT-11 / AUR-73`:** esta rama implementa recursos institucionales orientativos (sin reservas ni disponibilidad en tiempo real); migración, seed y recorrido con base real siguen pendientes de verificar. Las rutas de **agenda académica** (`SA-10`) y **evaluaciones** (`SA-12`) no están disponibles/verificadas en este checkout. `SA-12` figura Done en Linear: comprobar su entrega antes de duplicarla. `SA-14` corresponde a recursos y sigue Todo en Linear: contrastar sus criterios con esta implementación. Ver [estado y correspondencia](../../docs/ESTADO_IMPLEMENTACION.md).

---

## 9. SyncAcademia: mantenimiento de recursos (`SA-13` / `AUR-38`)

Un administrador crea o actualiza laboratorios, bibliotecas y salas de estudio. Los cambios se ven en
`GET /api/v1/syncacademia/recursos`.

- **Ruta:** `PUT /api/v1/syncacademia/referencias/:referenceId`
  (`operationId: syncacademia_mantener_referencia`). Solo acepta `kind: "resource"`; las evaluaciones y
  fechas académicas responden `422`.
- **Autorización:** scope `syncacademia:admin`. Un estudiante recibe `403` y no cambia ningún dato. En
  desarrollo (`G1_AUTH_MODE=local_double`) se usa `Authorization: Bearer local-admin-001`.
- **Cabeceras obligatorias:** `Idempotency-Key` y `X-Confirmation-Id`.
- **Versión:** `expectedVersion: 0` crea el recurso; para actualizar se envía la versión actual. Una
  versión atrasada responde `409` sin sobrescribir ni dejar fuentes huérfanas.
- **Idempotencia:** repetir la misma solicitud con la misma clave devuelve el primer resultado durante la
  vigencia de la clave; reutilizarla con otro contenido responde `409`.
- **Identificador:** un recurso nuevo conserva el `referenceId` enviado como `resourceId`. Los recursos
  del seed se actualizan con el `resourceId` que devuelve el listado.
- **Seed:** `prisma/seed.mjs` no sobrescribe los recursos que un administrador ya modificó.
- **Límite actual:** `syncacademia` sigue usando el doble local en `local_double` y falla cerrado en
  `integrated`. El verificador reutilizable real contra `chat-api` ya está disponible en
  `src/common/confirmation/` (`ConfirmationModule` + `ChatApiConfirmationVerifierAdapter`, `CHAT-18` /
  `AUR-83`) y aplicado al retiro de material en `SyncNotes`.

---

## 10. Verificador reutilizable de confirmaciones (`CHAT-18` / `AUR-83`)

- **Módulo compartido:** `src/common/confirmation/` (`ConfirmationModule`, `CONFIRMATION_VERIFIER_PORT`,
  `ChatApiConfirmationVerifierAdapter` y `computeConfirmationParametersHash`).
- **Configuración:** `AURA_DELEGATED_TOKEN_SECRET`, `CHAT_API_INTERNAL_URL` y
  `G1_CONFIRMATION_VERIFY_TIMEOUT_MS` (por defecto `3000`, rango `500..10000`).
- **Uso actual:** `DELETE /api/v1/syncnotes/materials/:materialId` verifica el código contra
  `chat-api` antes de cualquier escritura. Una versión desactualizada responde `409` sin gastar el código (`403` inválido/ajeno/sin aprobar, `409` ya usado,
  `410` vencido, `503` servicio no disponible). Reutilizable directamente por `SA-09`.

---

## 11. SyncAcademia: eventos académicos versionados (`SA-16` / `AUR-41`)

Cada cambio persistido se anuncia con una referencia y su versión, según
[grupo1.asyncapi.json](../../contracts/grupo1/grupo1.asyncapi.json).

| Evento | Se registra al | `resourceId` | `ownerId` / `operationId` |
| --- | --- | --- | --- |
| `syncacademia.carga.actualizada.v1` | Confirmar un horario | `loadId` | Estudiante / importación confirmada |
| `syncacademia.evaluacion.actualizada.v1` | Crear o corregir una evaluación | `evaluationId` | `null` / `null` |
| `syncacademia.calendario.actualizado.v1` | Crear o corregir una fecha académica | `academicDateId` | `null` / `null` |
| `syncacademia.recurso.actualizado.v1` | Crear o corregir un recurso | `resourceId` | `null` / `null` |

- **Registro:** el evento se guarda en `academic_event_outbox` dentro de la misma transacción que el
  cambio. Si el cambio se rechaza o se repite con la misma clave de idempotencia, no hay evento nuevo.
- **Envío:** ocurre después de confirmar la transacción y fuera de la petición HTTP. Si el broker falla,
  se reintenta durante 24 horas con el mismo `eventId`; luego queda `FAILED`. El registro se borra a los 7 días.
- **Consumo:** la entrega es "al menos una vez". El consumidor descarta los `eventId` repetidos y, por
  cada `type` y `resourceId`, las versiones menores que la última vista. Cada carga nueva tiene su propio
  `loadId`, así que su versión no se compara con la de la carga anterior.
- **ChronoStudy:** el evento solo marca su copia como desactualizada; los datos se vuelven a pedir por HTTP
  con autorización. No ordena recalcular el plan.
- **Privacidad:** solo viajan identificadores. Un `X-Correlation-Id` con aspecto de credencial se reemplaza.
- **Transporte:** `ACADEMIC_EVENT_TRANSPORT_PORT` usa Redis Streams si existe `REDIS_URL`. Es una propuesta
  local: broker, permisos y bindings siguen pendientes de plataforma y G3, y las pruebas usan mensajes sintéticos.

### Cambios que todavía no generan evento

La sincronización de Canvas y los planes de evaluación personales cambian la agenda del estudiante, pero el
contrato no declara un evento para ellos y sus registros no guardan versión. Publicarlos como
`evaluacion.actualizada` sería incorrecto, porque ese evento apunta a una evaluación consultable en
`GET /evaluaciones/{evaluationId}`. Hasta acordarlo con G3, ChronoStudy debe consultar la agenda antes de
recalcular. La propuesta mínima es un evento por estudiante y sincronización, con una versión que aumente en
cada una, `ownerId` del estudiante y `operationId` de la sincronización.

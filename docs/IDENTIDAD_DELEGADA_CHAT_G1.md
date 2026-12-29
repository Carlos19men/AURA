# Identidad verificable delegada entre `chat-api` y Grupo 1 (`grupo1-api`)

**Tarea:** `CHAT-09` (`AUR-72`)  
**Versión:** 1.0  
**Estado:** Acordado e implementado en `apps/chat-api` y `services/grupo1-api`  
**Relación con OpenAPI:** Resuelve el pendiente `x-auth-integration` y concreta el esquema `platformBearer` declarado en `contracts/grupo1/syncacademia.openapi.json` y `contracts/grupo1/syncnotes.openapi.json` sin alterar los contratos existentes.

---

## 1. Propósito y frontera de confianza

En AURA existen tres flujos de seguridad distintos que **nunca se mezclan**:

1. **Autenticación del estudiante en AURA (`chat-web` ↔ `chat-api`):** Google OIDC (`CHAT-04`) + cookie opaca `HttpOnly` `aura_session` validada en base de datos (`CHAT-05`).
2. **Identidad delegada verificable entre plataforma y servicios (`chat-api` → `grupo1-api`):** Este documento (`CHAT-09`). `chat-api` emite una credencial firmada de vida corta que representa al estudiante ya autenticado y la propaga en `Authorization: Bearer <token>`.
3. **Autorización OAuth a terceros (Canvas, Google Calendar, Notion, Google Docs):** Custodiada por el servicio responsable, nunca expuesta al navegador ni al modelo LLM.

Reglas de seguridad obligatorias:

- Una cabecera libre del navegador (`x-owner-id`, `x-scopes`, `x-syncnotes-scope`) o un parámetro `ownerId` en query/body **nunca sustituye** una credencial verificable.
- El modelo LLM (Gemini) **nunca recibe** el secreto de firma ni el token delegado.
- En modo integrado (`G1_AUTH_MODE=integrated`), `grupo1-api` rechaza toda llamada sin un JWT delegado válido, incluidos tokens sintéticos locales (`local-student-001`, `local-actor:...`) y solicitudes que solo envían `x-owner-id`.

---

## 2. Especificación de la credencial delegada

| Campo / Propiedad | Valor acordado | Regla de validación |
| --- | --- | --- |
| Transporte HTTP | `Authorization: Bearer <jwt>` | Obligatorio en modo integrado. |
| Formato | JWT Compact JWS (RFC 7519 / RFC 7515) | Exactamente 3 segmentos Base64URL (`header.payload.signature`). |
| Algoritmo (`alg`) | `HS256` (HMAC-SHA256) | Obligatorio; cualquier otro algoritmo (`none`, `HS512`, `RS256`, etc.) se rechaza. Comparación en tiempo constante (`timingSafeEqual`). |
| Tipo (`typ`) | `JWT` | Obligatorio. |
| Identificador de clave (`kid`) | `aura-delegated-v1` (configurable con `AURA_DELEGATED_TOKEN_KEY_ID`) | Permite rotación controlada de clave compartida. |
| Emisor (`iss`) | `aura.chat-api` (configurable con `AURA_DELEGATED_TOKEN_ISSUER`) | Debe coincidir exactamente con el emisor esperado por G1. |
| Audiencia (`aud`) | `g1.syncacademia` o `g1.syncnotes` | Exacta por servicio destino (`x-service-id`). Un token para `g1.syncacademia` es rechazado por `g1.syncnotes` y viceversa. |
| ID interno (`sub`) | UUID interno del usuario en `chat-api` (`users.id`) | Nunca correo electrónico ni valor elegido por el cliente o el modelo. En G1 se resuelve contra `Owner.externalId` (o `Owner.id` si coincide el UUID). |
| Componente llamante (`azp`) | `aura.chat-api` | Identifica al servicio emisor autorizado de plataforma. |
| Rol (`role`) | `USER` \| `ADMIN` | Proveniente de la sesión autenticada en `chat-api`. |
| Permisos (`scope`) | Lista separada por espacios (ej. `syncnotes:read syncnotes:write`) | Verificado contra matriz permitida por audiencia y rol. |
| Emisión y vigencia (`iat`, `nbf`, `exp`) | TTL por defecto: **120 s** (rango permitido: `30`–`300` s) | `exp` obligatorio y no vencido; `nbf` (si presente) vigente. Tolerancia de reloj por defecto: `5` s (`AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS`). |
| Identificador único (`jti`) | UUID v4 | Trazabilidad y correlación en logs sin exponer el token. |

---

## 3. Matriz de audiencias y permisos (`scope`)

| Audiencia (`aud`) | Permisos para `USER` | Permisos adicionales para `ADMIN` |
| --- | --- | --- |
| `g1.syncacademia` | `syncacademia:read`, `syncacademia:write` | `syncacademia:admin` |
| `g1.syncnotes` | `syncnotes:read`, `syncnotes:write` | `syncnotes:admin` |

Reglas de emisión y verificación:

- `chat-api` rechaza con `403` (`DELEGATED_SCOPE_FORBIDDEN`) cualquier intento de emitir un scope fuera de la audiencia solicitada o un scope `*:admin` para un usuario con rol `USER`.
- `grupo1-api` exige por operación el scope correspondiente:
  - SyncAcademia `POST /api/v1/syncacademia/importaciones/horario`: `syncacademia:write`.
  - SyncAcademia `GET /api/v1/syncacademia/operaciones/:operationId`: `syncacademia:read`.
  - SyncNotes lecturas (`GET /materials`, `GET /materials/:id`, `GET /materials/:id/content`, `POST /consultas`, `GET /operations/:id`): `syncnotes:read`.
  - SyncNotes escrituras (`POST /materials/import`, `DELETE /materials/:id`): `syncnotes:write`.

---

## 4. Variables de entorno

### En `apps/chat-api`

- `AURA_DELEGATED_TOKEN_SECRET`: secreto HMAC-SHA256 compartido (mínimo 32 caracteres). Nunca se versiona en `.env` ni se expone al navegador.
- `AURA_DELEGATED_TOKEN_ISSUER`: opcional, por defecto `aura.chat-api`.
- `AURA_DELEGATED_TOKEN_TTL_SECONDS`: opcional, entero entre `30` y `300`, por defecto `120`.
- `AURA_DELEGATED_TOKEN_KEY_ID`: opcional, por defecto `aura-delegated-v1`.

### En `services/grupo1-api`

- `G1_AUTH_MODE`:
  - `integrated` (o `platform_auth`): modo integrado estricto. Exige JWT delegado válido en `Authorization: Bearer <token>`. Rechaza `x-owner-id` solo y tokens sintéticos locales.
  - `local_double` (por defecto cuando no se define): reservado exclusivamente para desarrollo aislado y pruebas unitarias locales de G1.
- `AURA_DELEGATED_TOKEN_SECRET`: mismo secreto HMAC-SHA256 configurado en `chat-api` (mínimo 32 caracteres).
- `AURA_DELEGATED_TOKEN_ISSUER`: opcional, por defecto `aura.chat-api`.
- `AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS`: opcional, entero entre `0` y `60`, por defecto `5`.

---

## 5. Comportamiento de `x-owner-id` y aislamiento en modo integrado

| Caso | Resultado en `grupo1-api` (`G1_AUTH_MODE=integrated`) |
| --- | --- |
| Token Bearer válido de Estudiante A (sin `x-owner-id`) | `200`/`202` — G1 identifica a Estudiante A por `claims.sub` y autoriza solo sus recursos. |
| Token Bearer válido de Estudiante A sobre recurso de Estudiante B | `403 Forbidden` — Aislamiento estricto por propietario/permiso. |
| Token Bearer válido de Estudiante A + `x-owner-id: <Estudiante B>` | `403 Forbidden` — Conflicto de identidad rechazado. |
| Solo `x-owner-id: <Estudiante A>` sin `Authorization: Bearer` | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`) — Cabecera libre no concede acceso. |
| Token ausente | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`). |
| Token vencido (`exp` en el pasado) | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`). |
| Token mal firmado o manipulado | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`). |
| Token de otra audiencia (ej. `g1.syncacademia` enviado a `g1.syncnotes`) | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`). |
| Token sintético local (`Bearer local-student-001`) | `401 Unauthorized` (`AUTHENTICATION_REQUIRED`). |
| Token válido sin el scope requerido (ej. solo `syncnotes:read` en `DELETE`) | `403 Forbidden`. |

### Lectura interna de apuntes PDF/XLSX

SyncNotes lee los bytes privados por `GET /internal/documents/:documentId/content` de
`chat-api`, no por la ruta pública protegida por cookie. G1 firma `documentId`,
`Owner.externalId` (UUID de `users.id`) y marca de tiempo en milisegundos con
`AURA_DELEGATED_TOKEN_SECRET` y contexto HMAC exclusivo para documentos. `chat-api`
verifica la firma y su antigüedad (30 segundos), recupera el archivo únicamente
por `documentId` **y** propietario, exige finalidad de estudio y comprueba tamaño
y SHA-256 antes de devolverlo. G1 contrasta formato y tamaño con la referencia
persistida y verifica el checksum de los bytes con el anunciado por `chat-api`;
un documento ajeno, vencido, ausente o alterado no se indexa.

En Docker Compose, `grupo1-api` usa
`CHAT_API_INTERNAL_URL=http://chat-api:3001`; si `chat-api` corre en el host y
solo G1 está en Docker Desktop, usar
`CHAT_API_INTERNAL_URL=http://host.docker.internal:3001`. En otra topología hay
que configurar una dirección alcanzable solo por los servicios. Los archivos
permanecen en `CHAT_DOCUMENT_STORAGE_DIR` de `chat-api`; el flujo Compose monta
allí el volumen persistente `chat-document-data`, que debe conservarse al
reiniciar o mover el servicio.

---

## 6. Ejemplo de payload JWT y solicitud HTTP

### Header decodificado

```json
{
  "alg": "HS256",
  "typ": "JWT",
  "kid": "aura-delegated-v1"
}
```

### Payload decodificado

```json
{
  "iss": "aura.chat-api",
  "sub": "550e8400-e29b-41d4-a716-446655440000",
  "aud": "g1.syncnotes",
  "azp": "aura.chat-api",
  "role": "USER",
  "scope": "syncnotes:read syncnotes:write",
  "iat": 1798401600,
  "nbf": 1798401600,
  "exp": 1798401720,
  "jti": "c9bf9e57-1685-4c89-bafb-ff5af830be8a"
}
```

### Ejemplo exitoso (propagación autorizada desde `chat-api` hacia G1)

```http
GET /api/v1/syncnotes/materials HTTP/1.1
Host: localhost:3000
Authorization: Bearer <jwt-firmado-para-g1.syncnotes>
X-Request-Id: req-chat-09-example
```

### Ejemplo negativo (solo `x-owner-id` en modo integrado)

```http
GET /api/v1/syncnotes/materials HTTP/1.1
Host: localhost:3000
x-owner-id: 550e8400-e29b-41d4-a716-446655440000
```

Respuesta esperada: `401 Unauthorized` con `code: "AUTHENTICATION_REQUIRED"`.

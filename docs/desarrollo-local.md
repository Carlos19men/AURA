# Desarrollo local

Guía reproducible para levantar en local los cinco contenedores del flujo integrado de AURA (`postgres`, `chat-postgres`, `grupo1-api`, `chat-api` y `chat-web`) definidos en [compose.yaml](../infra/docker/compose.yaml).

## Requisitos

- Node.js 22 o superior.
- npm 10 o superior.
- Docker Desktop con Docker Compose disponible.

## Primer arranque

1. Copia [.env.example](../.env.example) a `.env` en la raíz del repositorio y genera los tres secretos obligatorios que exige [compose.yaml](../infra/docker/compose.yaml) (`AURA_DELEGATED_TOKEN_SECRET`, `SYNCACADEMIA_CURSOR_SECRET` y `SYNCNOTES_CURSOR_SECRET`). Puedes generar cada valor con:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

2. Copia [apps/chat-api/.env.example](../apps/chat-api/.env.example) a `apps/chat-api/.env`. Coloca el **mismo** `AURA_DELEGATED_TOKEN_SECRET` que en `.env` de la raíz y verifica:

   - `GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback`
   - `CHAT_WEB_URL=http://localhost:5173`

   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GEMINI_API_KEY` son necesarios para el inicio de sesión con cuenta UCAB y respuestas reales de Gemini, pero dejarlos vacíos no impide levantar los cinco contenedores.

3. Instala las dependencias del monorepo desde la raíz:

   ```powershell
   npm install
   ```

4. Valida la estructura del workspace (ejecuta [check-workspace.mjs](../tools/check-workspace.mjs)):

   ```powershell
   npm run check:workspace
   ```

5. Construye y levanta los cinco contenedores:

   ```powershell
   docker compose --env-file .env -f infra/docker/compose.yaml up -d --build
   ```

6. Comprueba que los cinco servicios estén activos:

   ```powershell
   docker compose --env-file .env -f infra/docker/compose.yaml ps
   ```

### Puertos y persistencia

El flujo completo publica en `127.0.0.1`:

- `chat-web`: `http://localhost:5173`
- `chat-api`: `http://localhost:3001`
- `grupo1-api`: `http://localhost:3000` (Swagger en `/docs`)
- `postgres`: `127.0.0.1:5432` (configurable con `POSTGRES_PORT`)

`postgres` y `chat-postgres` conservan sus datos en volúmenes separados (`postgres-data` y `chat-postgres-data`). Los documentos privados de `chat-api` se guardan en el volumen `chat-document-data`, por lo que persisten al reiniciar los contenedores.

Para detener los servicios sin borrar volúmenes:

```powershell
docker compose --env-file .env -f infra/docker/compose.yaml stop
```

Para levantar o detener únicamente la base de datos de Grupo 1 (`postgres`), existen los atajos `npm run infra:up` y `npm run infra:down` definidos en [package.json](../package.json).

## Datos iniciales (migraciones, seed y fixtures)

Al arrancar con Docker Compose ([compose.yaml](../infra/docker/compose.yaml)):

- **`grupo1-api`** ejecuta automáticamente `npm run prisma:migrate:deploy --workspace grupo1-api` (aplica [services/grupo1-api/prisma/migrations/](../services/grupo1-api/prisma/migrations/)) y luego `npm run prisma:seed --workspace grupo1-api` ([seed.mjs](../services/grupo1-api/prisma/seed.mjs)) antes de iniciar la API.
- **`chat-api`** ejecuta automáticamente `npm run prisma:migrate:deploy --workspace chat-api` (aplica [apps/chat-api/prisma/migrations/](../apps/chat-api/prisma/migrations/)) antes de iniciar la API.

### Qué carga el seed de Grupo 1

[seed.mjs](../services/grupo1-api/prisma/seed.mjs) es idempotente y carga exclusivamente datos sintéticos de desarrollo (sin datos reales de estudiantes):

- **SyncNotes:** propietario `fixture-owner-001` y material privado *Apuntes sintéticos de Cálculo I* (`subject-calculo-1`, `period-2026-1`).
- **SyncAcademia (académico):** estudiante `fixture-student-001`, período activo `period-2026-1` y evento de clase *Cálculo I*.
- **SyncAcademia (catálogo orientativo de recursos):** sede `Guayana` con *Biblioteca Central*, *Laboratorio de Computación 1*, *Sala de Estudio Grupal A* y una *Sala de Estudio Histórica (Vencida)* para pruebas de vigencia. El seed no sobrescribe recursos que ya hayan sido modificados por un administrador (`version > 1`).

### Ejecución manual fuera de Docker

Si ejecutas `grupo1-api` directamente en el host contra PostgreSQL (ver [services/grupo1-api/README.md](../services/grupo1-api/README.md)), aplica migraciones y seed desde `services/grupo1-api`:

```powershell
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```

### Archivos ficticios para pruebas manuales

Para ensayar manualmente la carga de archivos privados, incorporación de apuntes y citas, consulta los archivos sintéticos y recorridos de [fixtures/juan-perez/README.md](fixtures/juan-perez/README.md).

## Configuración y alcance local

Las plantillas de variables están en [.env.example](../.env.example), [apps/chat-api/.env.example](../apps/chat-api/.env.example) y [services/grupo1-api/.env.example](../services/grupo1-api/.env.example). Los archivos `.env` son locales y nunca deben versionarse. No uses datos reales de estudiantes en la base de desarrollo.

La verificación con Google OAuth real requiere una cuenta UCAB y credenciales válidas. Los servicios de G2–G4 y las capacidades listadas en [Trabajo futuro](ESTADO_IMPLEMENTACION.md#trabajo-futuro) (Canvas, Google Calendar, PDF escaneados, audio, guías, Notion, Google Docs, compartir apuntes y eventos entre servicios) quedan fuera de este flujo local.

## Archivos privados subidos

- **Dónde se guardan**: con Docker Compose, en el volumen `chat-document-data`
  montado en `/app/data/documents`; sin Docker, en `apps/chat-api/.data/documents`
  por defecto (configurable con `CHAT_DOCUMENT_STORAGE_DIR`). Cada documento se
  almacena como dos archivos (`<id>.pdf` o `<id>.xlsx`, y `<id>.meta.json`) y
  PostgreSQL guarda solo sus metadatos. Git ignora `apps/chat-api/.data/`.
- **Límite de tamaño**: `CHAT_MAX_DOCUMENT_BYTES` (`20971520` bytes = 20 MiB
  por defecto). Un archivo del tamaño exacto del límite se acepta.
- **Cuánto duran**: `CHAT_DOCUMENT_RETENTION_DAYS` (`30` días por defecto). La
  fecha de vencimiento se fija al subir el archivo, por lo que cambiar la
  variable no altera documentos ya subidos. Al vencer dejan de estar
  disponibles (`404` en metadatos y `410` en contenido), pero **no hay borrado
  automático**: los bytes permanecen en el volumen hasta que el dueño los
  elimina.
- **Cómo se eliminan**: `DELETE /documents/:documentId` con la sesión del dueño
  responde `204` y borra el archivo, el `.meta.json` y la fila en PostgreSQL
  (las lecturas posteriores devuelven `404`). Otra cuenta recibe `404` sin
  alterar el documento.
  - Advertencia: `docker compose --env-file .env -f infra/docker/compose.yaml down -v`
    borra **todos** los volúmenes, incluidas las bases de datos.
  - Advertencia: borrar un usuario directamente en la base de datos elimina la
    fila del documento, pero no borra los bytes en disco.

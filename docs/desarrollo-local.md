# Desarrollo local

Esta guía corresponde a la base inicial del repositorio. Se ampliará cuando el
cliente y el backend tengan comandos de desarrollo propios.

## Requisitos

- Node.js 22 o superior.
- npm 10 o superior.
- Docker Desktop con Docker Compose disponible.

## Primer arranque

1. Copia `.env.example` a `.env` y cambia los valores por credenciales locales.
2. Copia `apps/chat-api/.env.example` a `apps/chat-api/.env` y completa Google
   OAuth y Gemini. Configura `GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback`
   y `CHAT_WEB_URL=http://localhost:5173`.
3. Ejecuta `npm install` en la raíz del repositorio.
4. Valida el workspace con `npm run check:workspace`.
5. Inicia el flujo completo con
   `docker compose --env-file .env -f infra/docker/compose.yaml up -d --build`,
   o solo PostgreSQL con `npm run infra:up`.
6. Comprueba el estado con `docker compose --env-file .env -f infra/docker/compose.yaml ps`.

El flujo completo publica `chat-web` en `localhost:5173`, `chat-api` en
`localhost:3001` y `grupo1-api` en `localhost:3000`. PostgreSQL y
`chat-postgres` conservan sus datos en volúmenes separados; los documentos
privados se guardan en el volumen `chat-document-data`, por lo que se mantienen
al reiniciar los contenedores. Para detener los servicios sin borrar volúmenes,
usa `docker compose --env-file .env -f infra/docker/compose.yaml stop` o
`npm run infra:down` para detener solo PostgreSQL.

La verificación con Google OAuth real requiere una cuenta UCAB y credenciales
válidas; G2–G4, brokers, nube, Canvas y funciones sociales quedan fuera de este
flujo local.

## Configuración

Las variables de ejemplo están en `.env.example`. `.env` es local y no debe
versionarse. No uses datos reales de estudiantes en la base de desarrollo.

La API web, las migraciones y el resto de servicios se documentarán aquí cuando
se incorporen. No se debe asumir que la base PostgreSQL ya contiene esquemas de
negocio.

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

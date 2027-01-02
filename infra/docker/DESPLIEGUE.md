# Despliegue de AURA

Estado: las imágenes se construyen y el sistema corre completo con Docker Compose. **No hay despliegue en la nube**: falta elegir proveedor y cuenta.

## Base vectorial

Los embeddings de los apuntes se guardan en PostgreSQL con `pgvector` (columna `content_blocks.embedding`). `compose.yaml` construye esa imagen; si usas un PostgreSQL propio para `grupo1-api`, necesita la extensión instalada (por ejemplo, la imagen `pgvector/pgvector:pg17`).

## Arrancar en un servidor con Docker

```bash
cp .env.example .env
cp apps/chat-api/.env.example apps/chat-api/.env
docker compose -f infra/docker/compose.yaml --env-file .env up -d --build
```

Las migraciones y el seed corren solos al iniciar cada API.

## Qué cambiar respecto al entorno local

| Variable | Valor en producción |
|---|---|
| `CHAT_WEB_URL` | `https://<dominio>` |
| `GEMINI_API_KEY` en el `.env` raíz | Búsqueda por significado en SyncNotes; sin ella busca solo por palabras |
| `GOOGLE_REDIRECT_URI`, `GOOGLE_CALENDAR_REDIRECT_URI` | URL pública de `chat-api`, registrada en Google Cloud |
| `POSTGRES_PASSWORD`, `CHAT_DB_PASSWORD` y los secretos | Valores nuevos; nunca los de ejemplo |

Los puertos se publican solo en `127.0.0.1`: hace falta un proxy inverso con TLS delante del puerto 5173 (y del 3001 para los retornos de Google).

## Imágenes publicadas

Cada push validado a `develop` o `main` publica las tres imágenes en GitHub Container Registry. Para usarlas sin construir:

```bash
export AURA_IMAGE_PREFIX=ghcr.io/carlos19men/aura AURA_IMAGE_TAG=develop
docker compose -f infra/docker/compose.yaml --env-file .env pull
docker compose -f infra/docker/compose.yaml --env-file .env up -d --no-build
```

## Documentos en almacenamiento de objetos (opcional)

Por defecto los documentos van a un volumen local. Con `S3_BUCKET` definido, `chat-api` usa cualquier servicio compatible con S3 (`S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`). Para probarlo gratis con SeaweedFS:

```bash
docker compose -f infra/docker/compose.yaml -f infra/docker/compose.s3.yaml --env-file .env up -d --build
```

Activarlo no copia los documentos que ya estaban en el volumen.

## Límites conocidos

- La cola de transcripciones (Redis) sobrevive reinicios, pero el audio pendiente está en un volumen local: varias instancias de `chat-api` deben compartirlo.
- Con varias instancias de `chat-api`, activar el almacenamiento de objetos.
- Las grabaciones de hasta 200 MB exigen que el proxy inverso acepte ese tamaño.

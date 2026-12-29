# AURA

Plataforma académica colaborativa del Proyecto 2 de Computación en la Nube.

## Estructura

- `apps/chat-web`: cliente del chat.
- `apps/chat-api`: API común y orquestación del agente.
- `services/grupo1` a `services/grupo4`: APIs de los grupos.
- `packages`: código compartido cuando exista una necesidad concreta.
- `contracts`: contratos vigentes de integración entre servicios.
- `infra/docker`: configuración del entorno local.
- `docs`: alcance, backlogs, decisiones y guías del proyecto.

Las guías enlazadas abajo pueden versionarse y compartirse con los
colaboradores. Los borradores restantes de `docs/` se mantienen locales mediante
`.gitignore`; para publicar uno, primero se revisa y se habilita expresamente.
No se deben subir credenciales, datos personales ni archivos de prueba sensibles.

## Documentación del equipo

- [Estado de implementación y numeración vigente](docs/ESTADO_IMPLEMENTACION.md):
  correspondencia con Linear, evidencia, límites y pendientes de integración.
- [Política de contribución](docs/CONTRIBUTING.md): ramas, cambios y revisiones.
- [Desarrollo local](docs/desarrollo-local.md): requisitos y arranque local.
- [Contratos y servicios](docs/politicas/contratos-y-servicios.md): límites y
  cambios de interfaces entre grupos.

El alcance, backlog y decisiones vigentes se publicarán en `docs/` una vez
consolidados y aprobados por sus responsables. Los borradores deben identificarse
como tales; no son contratos ni acuerdos ratificados.

## Preparación local

Requisitos: Node.js 22 o superior, npm 10 o superior y Docker Desktop con
Docker Compose.

1. Copia `.env.example` a `.env` y establece credenciales locales.
2. Copia `apps/chat-api/.env.example` a `apps/chat-api/.env` y completa las
   credenciales de Google OAuth y Gemini; para el flujo OAuth usa
   `GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback` y
   `CHAT_WEB_URL=http://localhost:5173`.
3. Ejecuta `npm install`.
4. Inicia PostgreSQL con `npm run infra:up` o levanta el flujo completo con
   `docker compose --env-file .env -f infra/docker/compose.yaml up -d --build`.
5. Comprueba el workspace con `npm run check:workspace`.

Al invocar Compose directamente, incluye `--env-file .env` desde la raíz
(`docker compose --env-file .env -f infra/docker/compose.yaml ...`). El archivo
`infra/docker/compose.yaml` requiere el secreto delegado y los secretos de
cursores del `.env` raíz para iniciar G1 en modo integrado; los mismos valores
delegados deben configurarse en los `.env` locales de ambos backends.
`chat-api` usa la base separada `aura_chat` en el servicio `chat-postgres` y
persiste los documentos privados en el volumen `chat-document-data`.

No subas `.env`, claves, datos reales de estudiantes ni documentos privados.
El adaptador Gemini ya existe en `chat-api`; las claves reales se configuran solo
en el backend y su verificación con el proveedor real sigue pendiente.

## Ramas

Se usan `main`, `develop`, `chat` y `api/grupo1` a `api/grupo4`.
Cada equipo abre su PR hacia `develop`; `@Carlos19men` revisa y fusiona.
Solo `@Carlos19men` promueve cambios desde `develop` a `main`. Consulta
[la política completa](docs/CONTRIBUTING.md) antes de abrir una PR.
La [configuración de protección en GitHub](docs/politicas/configuracion-github.md)
debe aplicarse para que estas reglas se hagan cumplir en el servidor.

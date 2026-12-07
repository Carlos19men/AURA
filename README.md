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

Los documentos de `docs/` y `contracts/` forman parte del repositorio y se
comparten con los colaboradores. `.gitignore` no excluye esas carpetas. Antes de
subir documentación, revisa que esté aprobada para compartir y que no contenga
credenciales, datos personales ni archivos de prueba sensibles.

## Documentación del equipo

- [Política de contribución](CONTRIBUTING.md): ramas, cambios y revisiones.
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
2. Ejecuta `npm install`.
3. Inicia PostgreSQL con `npm run infra:up`.
4. Comprueba el workspace con `npm run check:workspace`.

No subas `.env`, claves, datos reales de estudiantes ni documentos privados.
Gemini se configurará en el backend cuando se implemente su adaptador.

## Ramas

La propuesta inicial contempla `main`, `develop`, `chat` y `api/grupo1` a
`api/grupo4`. El flujo se considera provisional hasta que el equipo lo ratifique.
Las ramas ordenan cambios; las carpetas y contratos delimitan responsabilidades.

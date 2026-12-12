# Desarrollo local

Esta guía corresponde a la base inicial del repositorio. Se ampliará cuando el
cliente y el backend tengan comandos de desarrollo propios.

## Requisitos

- Node.js 22 o superior.
- npm 10 o superior.
- Docker Desktop con Docker Compose disponible.

## Primer arranque

1. Copia `.env.example` a `.env` y cambia los valores por credenciales locales.
2. Ejecuta `npm install` en la raíz del repositorio.
3. Valida el workspace con `npm run check:workspace`.
4. Inicia PostgreSQL con `npm run infra:up`.
5. Comprueba el estado con `docker compose -f infra/docker/compose.yaml ps`.

La base se publica solo en la interfaz local y conserva sus datos en un volumen
de Docker. Para detener PostgreSQL sin borrar el volumen, ejecuta
`npm run infra:down`.

## Configuración

Las variables de ejemplo están en `.env.example`. `.env` es local y no debe
versionarse. No uses datos reales de estudiantes en la base de desarrollo.

La API web, las migraciones y el resto de servicios se documentarán aquí cuando
se incorporen. No se debe asumir que la base PostgreSQL ya contiene esquemas de
negocio.

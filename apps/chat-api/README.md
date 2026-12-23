# Chat API (`apps/chat-api`)

Base del servicio de chat de AURA construida con NestJS 12 (ESM).

## Requisitos

- Node.js 22 o superior
- npm (workspaces desde la raíz del monorepo)

## Instalación

Desde la raíz del repositorio:

```powershell
npm install
```

## Variables de entorno

No se requiere ningún archivo `.env` ni credenciales para arrancar en desarrollo. Puedes copiar
`.env.example` a `.env` si necesitas personalizar alguna variable:

- `PORT`: puerto HTTP (opcional, entero entre `1` y `65535`, por defecto `3001`).
- `GOOGLE_CLIENT_ID`: opcional, sin uso por ahora.
- `GOOGLE_CLIENT_SECRET`: opcional, sin uso por ahora.
- `GEMINI_API_KEY`: opcional, sin uso por ahora.

## Ejecución

Desde `apps/chat-api`:

```powershell
# Desarrollo con recarga automática
npm run start:dev

# Compilar y ejecutar producción
npm run build
npm run start:prod
```

El endpoint de salud queda disponible en `GET http://localhost:3001/health`.

## Pruebas y verificación

Desde `apps/chat-api`:

```powershell
npm run build
npm run lint
npm test
npm run test:e2e
```

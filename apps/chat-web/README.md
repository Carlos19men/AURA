# Chat Web (`apps/chat-web`)

Aplicación web de chat de AURA construida con React 19, TypeScript y Vite.

## Requisitos

- Node.js 22 o superior
- npm (workspaces desde la raíz del monorepo)

## Instalación

Desde la raíz del repositorio:

```powershell
npm install
```

## Variables de entorno

No se requiere ningún archivo `.env` para arrancar en desarrollo. Puedes copiar `.env.example` a
`.env` si necesitas cambiar la URL base del servicio `chat-api`:

- `VITE_CHAT_API_URL`: URL base HTTP/HTTPS de `chat-api` (por defecto `http://localhost:3001`).

## Ejecución

Desde `apps/chat-web`:

```powershell
# Desarrollo (puerto fijo 5173)
npm run dev

# Compilar y verificar tipos
npm run build

# Previsualizar build de producción
npm run preview
```

## Pruebas y verificación

Desde `apps/chat-web`:

```powershell
npm run build
npm run lint
npm test
```

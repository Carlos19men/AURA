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
`.env` si necesitas cambiar la URL de `chat-api`:

- `VITE_CHAT_API_URL`: URL base HTTP/HTTPS de `chat-api` (por defecto `http://localhost:3001`).
  Se utiliza como destino del proxy `/api` de Vite y como base del enlace de inicio de sesión
  con Google OAuth (`/auth/google`).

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

## Conexión con `chat-api` (CHAT-07)

La vista `/conversation` consume los endpoints reales de `chat-api` (CHAT-05 y CHAT-06):

- **Proxy de mismo origen (`/api`)**: el navegador llama a rutas relativas `/api/...` con
  `credentials: 'same-origin'`, y el servidor de Vite (`server.proxy` y `preview.proxy`) reenvía
  hacia `VITE_CHAT_API_URL` eliminando el prefijo `/api`. Esto evita cambios de CORS y permite
  enviar la cookie `HttpOnly` `aura_session` emitida en `localhost`.
- **Inicio de sesión**: la vista de acceso enlaza a `<VITE_CHAT_API_URL>/auth/google`. Tras
  completar el flujo OAuth con Google UCAB en `chat-api`, vuelve a `http://localhost:5173/conversation`.
- **Continuidad tras recarga**: al abrir `/conversation`, se consulta `GET /conversations`
  (ordenadas por `updatedAt` descendente) y se carga el detalle de la conversación más reciente
  con `GET /conversations/:conversationId`. Si no existe ninguna conversación, se crea con
  `POST /conversations` al enviar el primer mensaje.
- **Prevención de duplicados y reconciliación**: durante un envío en curso se mantiene un candado
  síncrono (`ref`), se deshabilita el botón y el campo pasa a solo lectura. Ante un error de red,
  timeout o respuesta `5xx`, la interfaz consulta nuevamente la conversación para comprobar si el
  mensaje quedó persistido antes de mostrar error. Si no quedó persistido, el borrador se conserva
  íntegro para reintentar.
- **Sesión expirada**: cualquier `401` muestra una alerta con enlace de inicio de sesión (en
  pestaña nueva para no perder el borrador redactado) y opción de reintentar al cargar.

### Verificación manual con API real

1. Asegurar PostgreSQL activo y `apps/chat-api/.env` configurado.
2. Arrancar `chat-api` (`npm run start:dev` en `apps/chat-api`) y `chat-web` (`npm run dev` en
   `apps/chat-web`).
3. Iniciar sesión en `http://localhost:3001/auth/google` con cuenta `@est.ucab.edu.ve`.
4. Abrir `http://localhost:5173/conversation`, enviar un mensaje y comprobar que aparece en la lista.
5. Recargar la página (`F5`) y verificar que el mensaje enviado vuelve a mostrarse.
6. Probar doble clic rápido en **Enviar**: solo debe persistirse una vez.
7. **Casos negativos**:
   - Detener `chat-api` e intentar enviar: debe mostrarse la alerta de error conservando el texto.
   - Ejecutar `POST http://localhost:3001/auth/logout` o eliminar la cookie `aura_session` y
     reintentar/enviar: debe mostrarse el aviso de sesión expirada conservando el texto redactado.

## Pruebas y verificación

Desde `apps/chat-web`:

```powershell
npm run build
npm run lint
npm test
npx prettier --check "src/**/*.{ts,tsx,css}" vite.config.ts
```

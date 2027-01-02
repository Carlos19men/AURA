# Cómo contribuir a AURA

Este archivo describe el flujo de trabajo acordado para el repositorio. La
protección técnica de las ramas se configura en GitHub por el administrador.

## Antes de empezar

1. Revisa el README, el alcance vigente, el backlog de tu grupo y el contrato del
   servicio que vas a modificar.
2. Confirma con el responsable del servicio si el cambio altera entradas,
   respuestas, eventos, permisos, errores o compatibilidad.
3. Trabaja solo sobre el área asignada y conserva los cambios de otras personas.

Para tareas `CHAT-*`/`SA-*`/`SN-*`, identifica primero el issue `AUR-*` vigente
en Linear y lee sus criterios y archivos permitidos; consulta la
[correspondencia del repositorio](ESTADO_IMPLEMENTACION.md). Los planes históricos
no asignan trabajo. Registra por separado commit, pruebas y evidencia real: un
commit no equivale a un issue aceptado o marcado Done.

## Ramas

`main` contiene las entregas integradas que promociona el administrador.
`develop` recibe las contribuciones revisadas. `chat` corresponde a la
plataforma común y `api/grupo1` a `api/grupo4` a cada equipo proveedor.

Cada grupo abre su PR desde `api/grupoN` hacia `develop`. El trabajo del chat
abre PR desde `chat` hacia `develop`. Solo el administrador del proyecto,
`@Carlos19men`, da la aprobación requerida y fusiona PR en `develop`. Los demás
colaboradores pueden proponer cambios y comentar; sus revisiones no sustituyen
la aprobación del administrador. Nadie debe hacer push directo a `develop` o
`main`.

Solo `@Carlos19men` propone y fusiona el paso de `develop` a `main`. Los demás
equipos no deben abrir PR con base `main`. Si un PR apunta a la rama equivocada,
su autor debe cambiar la base antes de la revisión.

Una rama no aísla por sí misma los archivos de otros equipos. Respeta las rutas
de responsabilidad y coordina cualquier cambio compartido mediante revisión.

## Cambios y revisión

- Mantén cada cambio enfocado y explica su propósito en la descripción del PR.
- Incluye cómo se comprobó el cambio y qué contrato o tarea satisface.
- Actualiza la documentación y los ejemplos si cambia un comportamiento visible.
- Etiqueta a los responsables del área y consumidores afectados para que puedan
  comentar. La aceptación final corresponde a `@Carlos19men`.
- No integres cambios que rompan un contrato sin acordar y documentar la versión,
  transición y actualización de los consumidores.

## Commits

Usa mensajes breves que describan el cambio. Se propone Conventional Commits
(por ejemplo, `feat(chat-api): agregar estado de conversación`); confirmar con el
equipo si será una regla obligatoria.

## Secretos y datos

- Nunca agregues `.env`, tokens, claves privadas, contraseñas o credenciales.
- Usa `.env.example` con valores ficticios y explica las variables necesarias.
- Usa datos sintéticos para pruebas. No publiques horarios, apuntes ni archivos
  que identifiquen estudiantes.
- Revisa `git diff` y los archivos preparados antes de crear un commit.

## Antes de solicitar integración

Ejecuta las comprobaciones documentadas para el área que cambiaste, verifica que
la configuración local siga funcionando y confirma que no incluiste archivos
locales, secretos ni cambios ajenos al objetivo.

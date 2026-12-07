# Cómo contribuir a AURA

Este archivo describe la propuesta inicial de trabajo. Las reglas marcadas como
propuestas requieren ratificación del equipo antes de considerarse obligatorias.

## Antes de empezar

1. Revisa el README, el alcance vigente, el backlog de tu grupo y el contrato del
   servicio que vas a modificar.
2. Confirma con el responsable del servicio si el cambio altera entradas,
   respuestas, eventos, permisos, errores o compatibilidad.
3. Trabaja solo sobre el área asignada y conserva los cambios de otras personas.

## Ramas

La propuesta es usar `main` para entregas integradas, `develop` para integración
continua, `chat` para la plataforma común y `api/grupo1` a `api/grupo4` para el
trabajo de cada grupo. Los nombres y las reglas de fusión deben aprobarse antes
de aplicarse al equipo. No publiques cambios directamente en `main`.

Una rama no aísla por sí misma los archivos de otros equipos. Respeta las rutas
de responsabilidad y coordina cualquier cambio compartido mediante revisión.

## Cambios y revisión

- Mantén cada cambio enfocado y explica su propósito en la descripción del PR.
- Incluye cómo se comprobó el cambio y qué contrato o tarea satisface.
- Actualiza la documentación y los ejemplos si cambia un comportamiento visible.
- Solicita revisión al responsable del área y a los consumidores afectados cuando
  cambie una interfaz compartida.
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

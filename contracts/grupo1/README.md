# Contratos publicables de Grupo 1

Esta carpeta es el índice que debe acompañar la PR de `api/grupo1`. La versión
actual es **0.1.1 — Interfaz declarada**: permite que los grupos construyan
adaptadores y dobles, pero no autoriza todavía una integración real.

## Archivos canónicos

Durante esta revisión, los contratos completos se conservan en
`docs/contratos/grupo1/`:

- `SYNCACADEMIA.md` y `syncacademia.openapi.json`.
- `SYNCNOTES.md` y `syncnotes.openapi.json`.
- `grupo1.asyncapi.json`.

La PR debe copiar esos archivos a esta carpeta manteniendo los mismos nombres,
o moverlos aquí si el equipo decide que `contracts/` será la única ubicación
canónica. No deben existir dos versiones divergentes.

## Dependencia con G3

SyncAcademia conserva la propiedad de horarios, evaluaciones y recursos.
ChronoStudy consulta mediante HTTP autorizado. Los eventos solo notifican una
versión actualizada y no sustituyen la consulta ni transportan documentos o
datos privados. La autoridad de pertenencias, los identificadores académicos,
los campos de planificación y los bindings del broker quedan pendientes hasta
la revisión conjunta con G3 y plataforma.

## Alcance habilitado para desarrollo paralelo

G1 puede implementar importación PDF, agenda, evaluaciones, recursos, referencias,
apuntes privados, evidencia, permisos, persistencia, Docker, trabajos asíncronos,
errores e idempotencia. La conexión real con ChronoStudy y los eventos consumidos
por G3 permanecen reservados hasta aprobar el contrato de ambos lados.

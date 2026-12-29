# Persistencia de SyncNotes (SN-03)

El esquema pertenece exclusivamente a SyncNotes. No contiene relaciones con
SyncAcademia ni con las tablas de la plataforma común.

## Entidades y relaciones

- `Owner` identifica al propietario mediante `externalId` único y posee muchos
  `StudyMaterial`.
- `StudyMaterial` pertenece a un `Owner`, es `PRIVATE` por defecto y contiene
  versiones, operaciones, fuentes y permisos.
- `MaterialVersion` pertenece a un material. La combinación
  `materialId + versionNumber` es única.
- `ContentBlock` pertenece a una versión. `sourceLocator` es JSONB obligatorio
  y conserva la página, celda u otro localizador de origen. La combinación
  `versionId + ordinal` es única.
- `ProcessingOperation` pertenece a un material y puede asociarse a una versión.
  `idempotencyKey` es única cuando se proporciona.
- `MaterialPermission` vincula un material con un `Owner` destinatario. La
  combinación `materialId + granteeId` es única. El propietario siempre conserva
  acceso por la relación `StudyMaterial.ownerId`; el material privado no obtiene
  audiencia adicional automáticamente.
- `Source` conserva tipo, referencia, etiqueta y metadatos de procedencia por
  material.

## Índices y privacidad

Hay índices para propietario/estado, propietario/visibilidad, material/estado
de operación, versión y destinatario. Las consultas de lectura deben filtrar
por `StudyMaterial.ownerId` o por una fila explícita de `MaterialPermission`;
conocer un UUID no concede acceso. La retención se almacena en
`retentionUntil`; esta tarea no ejecuta purgas.

## Uso local

Definir `DATABASE_URL` en el entorno, sin guardar credenciales en el repositorio:

```bash
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```

La migración se ejecuta sobre una base PostgreSQL vacía y el seed usa únicamente
datos sintéticos privados.

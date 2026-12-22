# Política de implementación AURA

## Flujo obligatorio

1. Leer la tarea asignada y sus criterios de aceptación.
2. Trabajar únicamente en una tarea por ciclo.
3. No tomar la siguiente tarea hasta validar la actual.
4. Respetar la lista de archivos permitidos.
5. No modificar contratos, Docker o dependencias salvo que la tarea lo indique.
6. Ejecutar las validaciones antes de crear un commit.
7. No hacer push, merge ni cerrar tareas automáticamente.

## Validaciones de Grupo 1

Desde `services/grupo1-api` ejecutar, cuando apliquen:

```powershell
npx prisma validate
npx prisma generate
npm run build
npm run lint
npm test
```

Para tareas de persistencia, ejecutar también las migraciones y el seed cuando PostgreSQL esté disponible.

## Regla de commit

Solo crear un commit si todas las validaciones obligatorias pasan.

Usar Conventional Commits e incluir el identificador de la tarea:

```text
feat(syncacademia): implementar modelo académico

Refs: SA-03
```

Si falla una validación, no crear commit ni avanzar a otra tarea. Informar el comando fallido y conservar los cambios para revisión.

## Staging selectivo

No usar `git add -A` ni `git commit -a`. Agregar únicamente los archivos incluidos en la allowlist.

## Archivos prohibidos

Nunca versionar `.env`, `dist/`, `coverage/`, `*.tsbuildinfo`, archivos temporales ni credenciales.

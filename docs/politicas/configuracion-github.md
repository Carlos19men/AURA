# Configuración de ramas en GitHub

**Responsable:** `@Carlos19men`. **Estado:** pendiente de aplicar y comprobar en
GitHub. La política del equipo está en [CONTRIBUTING](../CONTRIBUTING.md).

## Preparación

1. Crear `develop` desde la versión actual de `main` y establecerla como rama
   predeterminada. Así, los PR nuevos se orientan a `develop` por defecto.
2. Crear `chat` y `api/grupo1` a `api/grupo4` desde `develop` cuando cada equipo
   comience a trabajar. Los equipos solo necesitan escritura en su rama o
   pueden trabajar mediante forks si no se les concede escritura al repositorio.
3. Conservar `.github/CODEOWNERS` en la rama base para solicitar revisión de
   `@Carlos19men` sobre todos los archivos.

## Protección de develop

En Settings → Rules → Rulesets o Settings → Branches, crear una regla para
`develop` que exija PR, al menos una aprobación y aprobación de code owner.
Descartar aprobaciones anteriores tras nuevos commits, bloquear force pushes y
eliminación de la rama. Impedir el bypass de administradores si GitHub y el plan
del repositorio permiten que el propio administrador cumpla el flujo de revisión.

## Protección de main

Exigir PR, bloquear force pushes y eliminación. Mantener el paso de `develop` a
`main` bajo control de `@Carlos19men`. Si GitHub exige una aprobación ajena para
un PR que él mismo abre, usar una configuración específica de `main` compatible
con una sola persona autorizada; no afirmar que una aprobación propia cumple la
revisión requerida. Comprobar el resultado con un PR de ensayo sin fusionarlo.

## Límite de la plataforma

El nombre de la rama base no puede restringirse solo por texto en un README:
alguien puede abrir un PR hacia `main`. La protección controla si ese PR puede
fusionarse. En un repositorio personal, la opción de restringir quién puede
hacer push a una rama puede no estar disponible según el plan y visibilidad;
si ocurre, dar acceso de lectura a los equipos y hacer que contribuyan desde
forks es la forma más clara de reservar los merges al propietario.

Una revisión de otro colaborador puede aparecer como “Approved” en GitHub;
la regla de code owner hace que no sustituya la aprobación requerida de
`@Carlos19men` para `develop`.

## Comprobación final

- [ ] `develop` existe y es la rama predeterminada.
- [ ] Un PR de grupo usa base `develop` por defecto.
- [ ] Un colaborador no puede hacer push directo ni fusionar en `develop` o
      `main`.
- [ ] Un PR a `develop` requiere la aprobación de `@Carlos19men`.
- [ ] Solo `@Carlos19men` puede completar la promoción a `main`.

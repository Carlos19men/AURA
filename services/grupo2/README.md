# grupo2-api

API del Grupo 2. Un solo proceso NestJS con dos módulos de negocio: RefCheck, que verifica referencias, y Boomerang, que organiza intercambios de tutorías.

**Estado de H0.** API-03 y API-05 aportan el arranque y los controles. API-04 incorpora las dos consultas de trabajos de los [contratos](../../contracts/grupo2/) y RC-01, el inicio de auditorías. BM-01 añade el perfil y los temas de Boomerang. Las otras 28 operaciones se incorporan en sus fichas. Consultar las decisiones de API-02 y [seguridad](SEGURIDAD.md).

## Arranque local

Requiere Node.js 22 o superior y npm 10 o superior. Desde la raíz del monorepo:

```sh
npm ci
npm run build -w grupo2-api
GRUPO2_MODE=local npm start -w grupo2-api
curl http://127.0.0.1:3002/health
```

En PowerShell, definir antes la variable con `$env:GRUPO2_MODE = 'local'`.

## Configuración

| Variable | Obligatoria | Valor por defecto | Ejemplo ficticio |
| --- | --- | --- | --- |
| `GRUPO2_MODE` | No | `integrated` | `local` |
| `HOST` | No. En modo local solo admite la propia máquina | `127.0.0.1` | `0.0.0.0` en un contenedor |
| `PORT` | No | `3002`, por acordar con plataforma | `3002` |
| `DATABASE_URL` | Sí, salvo con `GRUPO2_MODE=local` | — | `postgresql://usuario:clave@localhost:5432/ejemplo` |
| `AURA_DELEGATED_TOKEN_SECRET` | Sí, salvo con `GRUPO2_MODE=local`, que la ignora | — | Mínimo 32 bytes, entregada por plataforma |
| `AURA_DELEGATED_TOKEN_ISSUER` | No | `aura.chat-api` | `aura.chat-api` |

El proceso no arranca si la configuración es inválida. Indica todas las variables con problemas y nunca muestra sus valores. El modo por defecto es `integrated` para que un despliegue sin configurar falle en lugar de activar dobles de prueba.

Sin base de datos en local se mantienen los dobles de API-05. Las consultas de trabajos responden 404 si no hay registro y el alta de un trabajo sin almacén persistente responde 503. La conexión de Prisma es diferida. Una base inaccesible no se sustituye por memoria. `GET /health` solo indica que el proceso responde.

## Base de datos

El [procedimiento de migración](prisma/README.md) requiere PostgreSQL. Con una base de prueba vacía y `DATABASE_URL` definida con `?schema=grupo2`, ejecutar desde la raíz:

```sh
npm ci
npm run prisma:generate -w grupo2-api
npm run prisma:deploy -w grupo2-api
npm run check -w grupo2-api
npm run test:db -w grupo2-api
```

`test:db` necesita además `G2_TEST_DATABASE_URL`, con una base desechable cuyo nombre termine en `_test`. Ejecutarla sin otros consumidores.

## Admisión de auditorías (RC-01)

`POST /api/v1/refcheck/auditorias` acepta una lista pegada y crea un trabajo. El propio proceso lo ejecuta en segundo plano y el estudiante lo sigue en `statusUrl`.

| Regla | Respuesta |
| --- | --- |
| Más de 200 000 caracteres | 413 |
| Lista en blanco | 422 |
| Otra auditoría del estudiante en curso | 409 `STATE_CONFLICT` |
| Sexto inicio en 60 minutos | 429 con `Retry-After` |
| Google Docs, hasta RC-05 | 503 |
| Ninguna entrada reconocible o más de 300 | El trabajo falla con `NO_PARSEABLE_REFERENCES` o `TOO_MANY_REFERENCES` |

- **Segmentación provisional.** Cada párrafo es una entrada, como define el contrato. Una lista copiada de un PDF con líneas partidas genera entradas de más. Solo se descarta el encabezado; lo que no parece una referencia se conserva para el informe.
- **Texto pegado.** Se guarda en `audit_inputs` hasta que termina el trabajo. Después solo quedan las entradas, en `audit_references`.
- **Un trabajo a la vez por proceso.** Una auditoría lenta retrasa las siguientes. Al cerrar, el proceso espera a que termine la actual. Revisarlo al conectar proveedores reales en RC-07.

### Relevo a Ángel · RC-02

1. Implementar `ReferenceAnalyzer` (`src/refcheck/intake/analyzer.ts`) y registrarlo en `refcheck.module.ts`. El doble actual no comprueba nada y solo existe en modo local. En modo integrado el inicio responde 503 hasta que haya un analizador real.
2. Llamar a `report` con margen antes de 30 segundos. Si un ejecutor se detiene, otro repite el análisis desde la primera entrada.
3. Ampliar el valor que devuelve `analyze` con los diagnósticos y guardarlos en la función de publicación de `intake.ts`, con las columnas que falten en `audits` y `audit_references`.
4. Sustituir `segment` si la segmentación lo requiere.

## Comprobaciones

Desde la raíz, cada una por separado o todas en secuencia con `check`:

```sh
npm run typecheck -w grupo2-api
npm run lint -w grupo2-api
npm run build -w grupo2-api
npm test -w grupo2-api
npm run check -w grupo2-api
```

Los contratos se verifican aparte, según [su informe](../../contracts/grupo2/verificacion/INFORME.md). No hay flujo de integración continua compartido; añadirlo en `.github/workflows/` requiere coordinación con el responsable de la raíz.

`npm run check:workspace` falla desde antes de este servicio porque exige `services/grupo1` y la carpeta se llama `services/grupo1-api`. Es un defecto común, ajeno a G2.

## Casos para el Grupo 3

Desde la raíz, `npm run test:contracts -w grupo2-api` ejecuta [los escenarios A-03 y A-04](test/contracts/README.md) sin servidores ni credenciales.

## Añadir una operación

1. Crear el controlador en su módulo y marcar el método con `@Operation('<operationId>')`. Sin esa marca, la ruta responde 403.
2. Leer la entrada ya validada con `@CurrentCall()`. No usar la petición original ni un propietario enviado por el cliente.
3. Devolver solo `data`; el sobre `meta` se añade después. Con fuentes incompletas, devolver `PartialResult`; las escrituras no lo admiten.
4. En las escrituras, usar siempre `WriteExecutor.execute`: es quien exige la confirmación. `apply` comprueba al propietario y cambia los datos; `authorizeReplay` vuelve a comprobar el acceso antes de repetir una respuesta.
5. En los listados, filtrar por el actor y después leer el cursor con `decodeCursor`. El control común no detecta un cursor alterado.
6. Quitar la operación de `PENDING` en `test/http/matrix.spec.ts` y añadir sus pruebas.

Los esquemas se leen de `contracts/grupo2/` al arrancar. Una imagen de contenedor debe incluir esa carpeta.

## Perfil y temas de Boomerang · BM-01

| Ruta | Quién | Resultado |
| --- | --- | --- |
| `GET /api/v1/boomerang/perfil` | El estudiante, `boomerang:read` | Su perfil con elegibilidad, o 404 si no lo ha creado |
| `PUT /api/v1/boomerang/perfil` | El estudiante, `boomerang:write` con confirmación | Reemplazo completo. `expectedVersion: 0` crea. Una versión antigua da 409 |
| `GET /api/v1/boomerang/temas?subjectId=` | Cualquier identidad con `boomerang:read` | Temas activos por nombre, sin distinguir tildes ni mayúsculas |
| `PUT /api/v1/boomerang/temas/{topicId}` | Administración, `boomerang:admin` con confirmación | Tema con la versión nueva |

- **Elegibilidad.** Se calcula en cada lectura y no se guarda. Un perfil no elegible responde 200 con todos sus motivos.
- **Tema retirado.** La oferta se conserva. Deja de contar cuando todos sus temas están retirados o la asignatura sale del catálogo común. El estudiante puede reenviar los temas retirados que ya tenía, pero no añadir otros.
- **Asignatura de un tema.** No se puede cambiar, porque arrastraría las ofertas existentes. Hay que retirar el tema y crear otro.
- **Identificador visible.** `participantId` es aleatorio. La identidad del estudiante solo está en `profiles.owner`.
- **Dobles locales.** Asignaturas `subject-example-01` a `04`, sedes `campus-example-01` y `02`. Solo `student-a` tiene el calendario conectado. En modo integrado las escrituras responden 503 hasta tener el catálogo común (D03) y nadie figura con calendario (D04).

**Relevo a Ángel · BM-02.** Exponer desde `Profiles` una lectura de estado, modalidades, sedes y duración para el calculador de ventanas. La conexión llega por `CalendarConnections` (`src/boomerang/calendar.ts`).

**Relevo a BM-04 y BM-05.** `profiles.queue_priority` ya existe y el reemplazo del perfil no la modifica; la escribe la ronda. BM-05 debe contar los intercambios de la semana en `Profiles.present`, que hoy usa cero porque todavía no pueden existir.

## Componentes y fronteras

La base técnica incluye el proceso, la migración y el ejecutor. Los adaptadores externos siguen pendientes.

| Componente | Responsabilidad | Motivo | Llega con |
| --- | --- | --- | --- |
| Proceso NestJS modular | `src/refcheck` y `src/boomerang` no se importan entre sí; lo común vive en `src/shared` | Un despliegue cuesta menos que dos, y la frontera permite separarlos después | API-03 |
| PostgreSQL con Prisma | Datos de G2, sin tablas compartidas con otros grupos | Mismo motor y herramienta que G1 y G3 | API-04 |
| Ejecutor recuperable | Trabajos largos fuera de la solicitud HTTP | Los contratos responden 202 y permiten consultar el estado | API-04 |
| Adaptador de GROBID | Segmentar referencias en un proceso externo | Aísla una dependencia pesada; exige alternativa local | RC-06 |
| Adaptador de OR-Tools | Optimizar rondas con datos seudónimos | Aísla el cálculo y su runtime | BM-06 |

Dependencias externas previstas, todas sin conectar: identidad de plataforma, Google Docs y Calendar, Crossref, OpenAlex y el catálogo de la Biblioteca UCAB. Puerto, esquema de base de datos, imagen de contenedor y coste de despliegue están por acordar con plataforma.

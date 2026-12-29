# grupo2-api

API del Grupo 2. Un solo proceso NestJS con dos módulos de negocio: RefCheck, que verifica referencias, y Boomerang, que organiza intercambios de tutorías.

**Estado de H0.** API-03 y API-05 aportan el arranque y los controles. API-04 incorpora las dos consultas de trabajos de los [contratos](../../contracts/grupo2/) y RC-01, el inicio de auditorías. RC-04 añade la resolución y la exportación. RC-05 añade el cruce de citas. Las otras 29 operaciones se incorporan en sus fichas. Consultar las decisiones de API-02 y [seguridad](SEGURIDAD.md).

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
| Documento fuera de la selección local | 403. En modo integrado el analizador sigue desactivado (503) |
| Ninguna entrada reconocible o más de 300 | El trabajo falla con `NO_PARSEABLE_REFERENCES` o `TOO_MANY_REFERENCES` |

- **Segmentación provisional.** Cada párrafo es una entrada, como define el contrato. Una lista copiada de un PDF con líneas partidas genera entradas de más. Solo se descarta el encabezado; lo que no parece una referencia se conserva para el informe.
- **Texto pegado.** Se guarda en `audit_inputs` hasta que termina el trabajo. Después solo quedan las entradas, en `audit_references`.
- **Un trabajo a la vez por proceso.** Una auditoría lenta retrasa las siguientes. Al cerrar, el proceso espera a que termine la actual. Revisarlo al conectar proveedores reales en RC-07.

### Análisis de referencias · RC-02

El analizador local usa ejemplos inventados de Crossref, OpenAlex y SIB. No establece que una obra real exista o respalde una afirmación. En modo integrado no se registran los dobles y el inicio devuelve 503.

Cada entrada conserva su posición, ID y texto. Se interpretan hasta 4096 caracteres por entrada. La regla `synthetic-v1` pondera título (68 %), autores (22 %) y año (10 %). Un DOI o ISBN coincidente y compatible con el título prima sobre la puntuación textual. El umbral de aceptación es 0,90 y el de duda 0,55. Empates a menos de 0,05 entre obras distintas requieren revisión. Son reglas de prueba pendientes de calibración.

Un DOI erróneo tiene prioridad sobre duplicidad. Solo un candidato inequívoco puede establecer un duplicado. Le siguen falta de coincidencia, duda y discrepancia frente a verificación. Una entrada sin campos útiles queda fuera de cobertura. La caída de una fuente obligatoria interrumpe el análisis. El índice local puede quedar indisponible.

### Cruce de citas local · RC-05

Enviar al POST existente como `student-a` con `refcheck:write` y una clave de idempotencia nueva en una base de prueba local.

```json
{
  "label": "Prueba IEEE",
  "styleHint": "auto",
  "source": { "kind": "google_docs", "connectionId": "demo-local", "externalDocumentId": "demo-ieee" }
}
```

Sondear `statusUrl`. Con el ID de auditoría en `resultRefs` y permiso `refcheck:read`, consultar `GET /api/v1/refcheck/auditorias/{auditId}/citas`. Se espera `[3]` dos veces y la segunda referencia sin citar. Una lista pegada devuelve `applicable=false`. El lector solo simula una selección. Faltan Picker, el custodio de credenciales de plataforma, la lectura de Google y la compartición de RC-06.

Se reconocen marcadores IEEE individuales por posición y APA simples por primer apellido y año. Un marcador ambiguo queda sin vincular. A los 5000 se indica truncamiento y el resultado es parcial. No se conservan párrafos del cuerpo. El lector rechaza más de un millón de caracteres o la ausencia de una sección de referencias.

### Decisiones y exportación local · RC-04

La resolución y la bibliografía usan las filas de RC-02. No dependen de las rutas de consulta de RC-03 para las pruebas. La interfaz necesitará esas rutas para mostrar las versiones y los candidatos.

| Acción | Condiciones | Resultado |
| --- | --- | --- |
| `PUT /api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}/resolucion` | Propietario, `refcheck:write`, `Idempotency-Key` y `X-Confirmation-Id` confirmado para la ruta, decisión y versión | `ReferenceResult` actualizado. Solo acepta referencias dudosas o resueltas antes por el estudiante. |
| `GET /api/v1/refcheck/auditorias/{auditId}/bibliografia?style=apa` | Propietario, `refcheck:read` y estilo obligatorio `apa` o `ieee` | `Bibliography` con versión, entradas, texto y duplicados omitidos. |

Ejemplo de decisión. Usar la versión y el ID de candidato de la referencia que se muestra al propietario.

```json
{"expectedVersion":1,"decision":{"kind":"select_candidate","candidateId":"crossref-10.9999/datos-a"}}
```

Para descartar todos los candidatos se envía `{"expectedVersion":2,"decision":{"kind":"no_candidate_matches"}}` con la versión que corresponda y una confirmación nueva. Una versión desactualizada da 409. Una opción ajena a la referencia da 422. La transacción bloquea la auditoría, actualiza el diagnóstico y vuelve a calcular los conteos. La auditoría y la referencia incrementan su versión solo al confirmar un cambio. La prueba de integración emite permisos locales con `LocalConfirmations`. No hay una ruta que permita al cliente autoconfirmarse.

`test/refcheck/resolution.test.mjs` fija los ejemplos Pérez, entrada sin resolver, Díaz y duplicado. Los perfiles locales `g2-apa7-es-v1` y `g2-ieee-es-v1` usan campos CSL-JSON y producen texto plano. El primero ordena alfabéticamente en español y el segundo respeta la posición original. Los registros verificados o elegidos aportan sus metadatos. Para el resto se usan los campos escritos o la línea original si no pudo extraerse título. Ninguna salida modifica el documento.

**Pendiente de validación con Grupo 3 y plataforma.** Los perfiles locales cubren los campos de `BibRecord`. Faltan las hojas CSL oficiales y su motor, la ratificación de edición y orden, la vista previa y descarga en la interfaz, la autorización integrada y la lectura compartida de RC-06. Las auditorías antiguas de RC-01 sin diagnóstico requieren repetir el análisis.

### Relevo a Ricardo · RC-03

1. Aplicar las cuatro migraciones de G2 en orden y ejecutar `npm run check -w grupo2-api` sin `DATABASE_URL` para las pruebas sin base. Para `test:db` utilizar exclusivamente la base desechable indicada arriba. `npm run test:analysis -w grupo2-api` permite repetir la muestra tras compilar.
2. Leer `audits.analysis` con `summary`, `detectedStyle`, `scoring` y `sourceCoverage`. Los conteos de citas se guardan en las columnas de RC-01 y el detalle en `audits.citations`. Las auditorías previas tienen diagnóstico nulo. No presentar esos nulos como verificaciones correctas.
3. Para cada fila de `audit_references` combinar `diagnosis` con `id` como `referenceId`, `raw_text` como `rawText` y `position`. Ordenar por posición, conservar la versión y validar propietario y vencimiento antes de paginar. Reservar para RC-03 las rutas de historial, detalle y referencias. Después de una resolución, devolver la versión nueva de la auditoría y de la referencia, el resumen y el diagnóstico actualizado. Una segunda página no debe mezclar versiones.
4. Para revertir, detener nuevas admisiones y vaciar la cola de documentos antes de volver al ejecutor de RC-01, que requiere texto. Conservar copia de las columnas nuevas. Quitarlas perdería diagnósticos y marcadores.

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

## Añadir una operación

1. Crear el controlador en su módulo y marcar el método con `@Operation('<operationId>')`. Sin esa marca, la ruta responde 403.
2. Leer la entrada ya validada con `@CurrentCall()`. No usar la petición original ni un propietario enviado por el cliente.
3. Devolver solo `data`; el sobre `meta` se añade después. Con fuentes incompletas, devolver `PartialResult`; las escrituras no lo admiten.
4. En las escrituras, usar siempre `WriteExecutor.execute`: es quien exige la confirmación. `apply` comprueba al propietario y cambia los datos; `authorizeReplay` vuelve a comprobar el acceso antes de repetir una respuesta.
5. En los listados, filtrar por el actor y después leer el cursor con `decodeCursor`. El control común no detecta un cursor alterado.
6. Quitar la operación de `PENDING` en `test/http/matrix.spec.ts` y añadir sus pruebas.

Los esquemas se leen de `contracts/grupo2/` al arrancar. Una imagen de contenedor debe incluir esa carpeta.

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

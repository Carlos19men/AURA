# grupo2-api

API del Grupo 2. Un solo proceso NestJS con dos módulos de negocio: RefCheck, que verifica referencias, y Boomerang, que organiza intercambios de tutorías.

**Estado de H0.** API-03 y API-05 aportan el arranque y los controles. API-04 incorpora las dos consultas de trabajos de los [contratos](../../contracts/grupo2/). Las otras 33 operaciones se incorporan en sus fichas. Consultar las decisiones de API-02 y [seguridad](SEGURIDAD.md).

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

## Relevo a Ricardo · RC-01

Partir de API-05 con API-02, API-04 y API-06 aplicadas. Antes de implementar la primera escritura probar el [procedimiento de migración](prisma/README.md) en un PostgreSQL aislado. Desde la raíz, después de configurar la URL y con una base de prueba vacía, ejecutar lo siguiente.

```sh
npm ci
npm run prisma:generate -w grupo2-api
npm run prisma:deploy -w grupo2-api
npm run check -w grupo2-api
npm run test:db -w grupo2-api
```

Para el último comando definir `G2_TEST_DATABASE_URL` con una base desechable cuyo nombre termine en `_test` y `?schema=grupo2`. La prueba genera trabajos sintéticos y adelanta su reloj para comprobar la purga. Ejecutarla sin otros consumidores.

1. Añadir el POST de auditorías en RefCheck con `@Operation('refcheck_iniciar_auditoria')`, `@HttpCode(202)` y `@CurrentCall()`. Inyectar `Jobs` y devolver `jobs.enqueue(call, null, prepare)`. Este método ya pasa por WriteExecutor. En `prepare(db, id)` aplicar el cupo y enlazar la entrada mínima al ID dentro de la misma transacción. Nunca copiar el texto de Docs a la cola ni a un recibo.
2. Implementar el consumidor del dominio fuera de la petición con `jobs.runOne('refcheck_iniciar_auditoria', processJob)`. Renovar con `jobs.renew(lease, avance, total)` antes de 30 segundos. Si devuelve falso, abandonar el cálculo. El procesador devuelve una función que persiste el resultado con el cliente transaccional recibido y devuelve su ID. Puede lanzar un problema de dependencia o entrada inválida. Las excepciones imprevistas no se exponen.
3. El GET de `/operaciones/{operationId}` ya existe en ambos prefijos. Sondear cada 2 s en RefCheck y 5 s en Boomerang. Probar acceso ajeno, desconexión y un único resultado. Registrar los consumidores y mantenimiento periódico antes del despliegue. No hay productores de dominio ni integración externa activa todavía.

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

# grupo2-api

API del Grupo 2. Un solo proceso NestJS con dos módulos de negocio: RefCheck, que verifica referencias, y Boomerang, que organiza intercambios de tutorías.

**Estado de H0.** API-03 y API-05 aportan el arranque y los controles. API-04 incorpora las dos consultas de trabajos de los [contratos](../../contracts/grupo2/) y RC-01, el inicio de auditorías. RC-04 añade la resolución y la exportación. RC-05 añade el cruce de citas. RC-07 incorpora fuentes, búsqueda y mantenimiento del catálogo. BM-01 añade perfil y temas, y BM-02 la consulta de disponibilidad. RC-03 incorpora historial, detalle y referencias. BM-04 y BM-05 cubren rondas e intercambios. BM-08 incorpora las valoraciones y las consultas de balance y puntos. Hay 29 de 35 operaciones con controlador. Consultar las decisiones de API-02 y [seguridad](SEGURIDAD.md).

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
| `GRUPO2_WEEKLY_ROUND` | No | Desactivado | `1@08:00` (lunes, hora de Caracas) |
| `GRUPO2_ORTOOLS_PYTHON` | No | Selector de referencia | Ruta absoluta del intérprete Python con OR-Tools |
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

`test:db` necesita además `G2_TEST_DATABASE_URL`, con una base desechable cuyo nombre termine en `_test`. Ejecutarla sin otros consumidores. Cada suite limpia las confirmaciones que emitió. Ejecutar `test:db` dos veces consecutivas para comprobar el aislamiento.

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

El analizador local usa ejemplos inventados de Crossref y OpenAlex. El tercer paso consulta las fichas activas del proyecto. El SIB sintético solo se usa en pruebas unitarias. No establece que una obra real exista o respalde una afirmación. En modo integrado no se registran los dobles y el inicio devuelve 503.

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

Sondear `statusUrl`. Con el ID de auditoría en `resultRefs` y permiso `refcheck:read`, consultar `GET /api/v1/refcheck/auditorias/{auditId}/citas`. Se espera `[3]` dos veces y la segunda referencia sin citar. Una lista pegada devuelve `applicable=false`. El modo local sigue usando una selección simulada.

El adaptador [GoogleDocuments](src/refcheck/documents/google.ts) recibe de plataforma una función que verifica el propietario, la conexión y el archivo seleccionado mediante Picker. El permiso incluye vigencia, señal de revocación y transporte autorizado. El adaptador solicita el documento por ID en Google Docs, sin redirecciones ni sugerencias, y recorre las pestañas, tablas y párrafos en memoria. Limita el JSON a 16 MiB y el texto a un millón de caracteres. Una segunda sección de referencias se rechaza por ambigüedad. El lector integrado queda desactivado hasta conectar Picker y el custodio de credenciales. RC-08 cubre la compartición.

Se reconocen listas y rangos IEEE (`[1, 2]`, `[1–3]`, `[1]–[3]`), grupos APA separados por punto y coma, coautores y páginas. Las posiciones de un rango cuentan para el tope de 5000. Una lista IEEE con una o más posiciones ausentes se informa una vez por aparición, tal como está escrita. En APA se compara primero autor y año y luego se distinguen los coautores. Si solo se extrajo un autor y la coincidencia es única, se señala como provisional. Un marcador ambiguo queda sin vincular. El cruce devuelve `meta.completeness=partial` si encuentra ambigüedades, formatos que no puede resolver, truncamiento o un análisis de documento anterior a esta versión. No se conservan párrafos del cuerpo. El lector rechaza más de un millón de caracteres o la ausencia de una sección de referencias.

### Decisiones y exportación local · RC-04

La resolución y la bibliografía usan las filas de RC-02. La interfaz obtiene las versiones y los candidatos con las consultas de RC-03.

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

**Pendiente de validación con Grupo 3 y plataforma.** Los perfiles locales cubren los campos de `BibRecord`. Faltan las hojas CSL oficiales y su motor, la ratificación de edición y orden, la vista previa y descarga en la interfaz, la autorización integrada y la lectura compartida de RC-08. Las auditorías antiguas de RC-01 sin diagnóstico requieren repetir el análisis.

### Catálogo local y tesis · RC-07

1. Registrar un archivo MARCXML individual en el flujo autorizado de documentos. Con el servicio compilado, ejecutar en `services/grupo2` el ejemplo siguiente usando la ruta y el identificador asignados. La vista previa trabaja sin red y sin escrituras.

   ```sh
   node dist/refcheck/catalog/preview.js 223667 doc-sib-223667 ./bib-223667.marcxml
   ```

2. Revisar la identidad, título, autores, tutores, año, institución, cota y alertas. Conservar `evidence` con el archivo en el mecanismo documental. Ahí están la fecha de extracción y la huella de los bytes. La vinculación automática al archivo de plataforma queda pendiente. El servicio conserva la referencia declarada, URL canónica, identificador remoto, huella de la ficha revisada, revisor y fecha de revisión del servidor. No interpreta un `documentId` como certificación.
3. Para publicar, enviar únicamente `draft` corregido a `PUT /api/v1/refcheck/catalogo-local/{recordId}` con `refcheck:admin`, confirmación vinculada a ruta y contenido, y clave de idempotencia. Las fichas SIB usan `sib-<biblionumber>` y la URL de la ficha como nota. La importación de archivo requiere `library_export` y `documentId`. La transcripción usa `manual_entry` y una referencia de origen. Solo se acepta `project_review`. Para editar o retirar usar la versión vigente en `expectedVersion`. Un 409 exige cotejar la corrección anterior. La revisión institucional sigue pendiente de D05.
4. Probar `GET /api/v1/refcheck/fuentes` y `GET /api/v1/refcheck/catalogo-local?q=botanica&kind=thesis&year=2021&limit=20` con `refcheck:read`. El cursor exige los mismos filtros, tamaño y versión del catálogo. Ante un 422 por actualización, repetir desde la primera página. Una carga manual siempre tiene cobertura parcial. Un índice sin configurar o inaccesible devuelve una página vacía con un aviso. Los cambios no recalculan auditorías terminadas.
5. `SibProvider` está desactivado por defecto. Solo admite identificadores previamente seleccionados y una vía explícita. Para habilitarlo hace falta comprobar desde AURA la exportación y REST separadamente. Ninguna lectura del estudiante llama a Koha. No hay sincronización automática. Los cinco controles reducidos corresponden a las fichas públicas indicadas en `test/refcheck/marc-fixtures.mjs`.

### Boomerang e integración con otros grupos

| Componente probado | Qué debe integrarse después |
| --- | --- |
| BM-02 calcula disponibilidad desde horarios y ocupaciones, con límite local de diez consultas por minuto | Conectado al perfil de BM-01. Faltan Calendar, horarios acordados y cuota compartida entre procesos |
| BM-03 genera parejas, tríos y cadenas con horarios. BM-04 y BM-06 comparten la ejecución de rondas manuales y semanales, con selección opcional mediante CP-SAT, y permiten consultar rondas e intercambios propios. BM-05 recoge respuestas y cancelaciones, vence propuestas y simula la agenda | Quedan la aprobación de D08, los adaptadores de producción y Google Calendar (D04) |
| BM-08 cierra sesiones, recoge valoraciones y publica el balance y el libro local de puntos | Falta acordar la regla real de puntos (D08) |
| INT-01 contrasta el simulador con el lector de VeritasAcademia por HTTP local | Rige el primer vencimiento entre permiso, operación terminada y auditoría. Para ampliar la vigencia haría falta un comprobante verificable acordado con AURA |
| A-04 comprueba por HTTP, con el lector y el planificador de ChronoStudy, las consultas, respuestas y cancelaciones de intercambios | Falta que G3 compare `X-Occupancy-Version` en su lector y repetir con disponibilidad completa de Calendar |

Tras compilar, `npm run postcheck -w grupo2-api` ejecuta análisis, catálogo, Boomerang y A-03. Para las rutas con persistencia, aplicar las migraciones pendientes y ejecutar `npm run test:db -w grupo2-api` en una base desechable sin otros consumidores.

### Rondas manuales e intercambios · BM-04

Las rutas están bajo `/api/v1/boomerang`. Aplicar primero la [octava migración](prisma/migrations/202612300001_boomerang_rounds/migration.sql), también para el cómputo del cupo semanal del perfil.

- `GET /rondas` y `GET /rondas/{roundId}` requieren lectura. Se muestra primero la próxima ronda programada. Para ver estadísticas, además de lectura, se necesita rol administrativo y permiso de administración o coordinación.
- `GET /intercambios` y `GET /intercambios/{exchangeId}` muestran solo las sesiones del solicitante. El listado admite `state`, `limit` y `cursor`. El cursor queda vinculado al titular y al filtro. Cada página del listado trae `X-Occupancy-Version`, una huella de todos los intercambios `confirmed` y `scheduled` del titular, tomada en la misma sentencia que la página y sin depender del filtro. Las consultas de un intercambio ajeno y uno inexistente devuelven 404. Los nombres son alias provisionales.
- `POST /rondas` exige administración, confirmación, clave de idempotencia y un cuerpo como `{"note":null}`. Mientras falten los adaptadores de admisión, devuelve `409 STATE_CONFLICT` sin crear un trabajo. Con ellos, devuelve 202 y una URL de seguimiento. Una clave repetida recupera la operación. Otra ronda activa impide un segundo inicio.

El modo local usa calendario y catálogo simulados. La admisión conserva hasta 500 identificadores opacos y sus versiones. Se usan 14 días de horizonte y, provisionalmente, 48 horas de respuesta y dos horas adicionales de margen. El ejecutor comprueba disponibilidad por sede, descuenta reservas y vuelve a validar cambios de perfil, cupos, temas y cruces al publicar. Una caída individual cuenta en `skippedCalendarUnavailable`. Si fallan todas las lecturas, falla el trabajo. Una búsqueda válida sin coincidencias crea una ronda completada con cero propuestas.

El [ejecutor](src/boomerang/rounds/worker.ts) renueva su reserva durante la selección. Al agotar el tiempo, el selector distingue solución factible de ausencia de solución conocida. Guarda la ronda, cada intercambio completo con sus sesiones y respuestas pendientes, los avisos por destinatario y el resultado del trabajo en la misma transacción. Los avisos esperan el transporte de INT-03. Tras reconectar, la interfaz debe volver a consultar el listado desde la primera página y releer el detalle antes de responder.

### Programación semanal y optimización · BM-06

**Programación.** Hasta que G2 acuerde el horario en D08, dejar `GRUPO2_WEEKLY_ROUND` sin definir. El formato es `D@HH:mm`, de 1 (lunes) a 7 (domingo) en America/Caracas. Usar el mismo valor en todas las réplicas y cambiarlo con la cola vacía. El servicio necesita PostgreSQL, catálogo y conexiones de Calendar. Los adaptadores locales sirven para las pruebas. El ejemplo de las 08:00 equivale a las 12:00 UTC.

El ejecutor consulta la hora al arrancar y cada minuto. Si hay una ronda manual activa o el servicio estuvo apagado, recupera el disparo pendiente durante la misma semana. Ambas vías comparten bloqueo de admisión, captura, ejecutor y publicación. La identidad interna no admite acceso por token delegado. La clave `weekly-AAAA-MM-DD` usa el lunes local e impide repetir la ronda incluso tras un fallo terminal o reinicio. Un fallo antes de confirmar la admisión permite reintentar. Una ronda manual adicional sigue requiriendo confirmación.

Con la programación habilitada, `GET /rondas` presenta primero la próxima ronda y `GET /rondas/{roundId}` permite consultarla con el mismo identificador al finalizar. La hora prevista se conserva aunque la ejecución empiece tarde. El horizonte efectivo de 14 días comienza al admitir el trabajo. Para ver nuevos estados hay que volver a la primera página.

**Selector.** El [adaptador](src/boomerang/rounds/optimizer.ts) usa un proceso local aislado. Conservar [solve.py](src/boomerang/rounds/solve.py) en esa ruta junto al árbol compilado. Recibe por entrada estándar índices de participantes y alternativas, cupos, prioridad, intervalos y puntuaciones enteras. El proceso Nest valida la respuesta y vuelve a comprobar perfiles, ocupación y cupos antes de guardar. Si se configura un intérprete que falla, la ronda falla sin publicar propuestas.

Cada decisión de CP-SAT toma el ciclo o la cadena completos. Solo se admite un horario por intercambio, sin solapamientos y con un cargo por participante y semana afectada. El objetivo provisional maximiza en orden personas distintas, personas con prioridad y suma de calidad. Los empates favorecen la primera lista ordenada de identificadores. Se usa un hilo y semilla 0. `optimal` acredita optimalidad sobre las opciones recibidas. Una solución válida sin prueba completa por tiempo produce `feasible_time_limit`. Agotar el plazo sin una solución utilizable falla. Una entrada sin alternativas viables termina con cero propuestas.

El presupuesto de optimización es de 600 s para todos los componentes juntos. Se reservan 5 s para iniciar Python y devolver el resultado. El evento `round.plan` mide lectura y revalidación de calendarios, generación, optimización y escritura con reloj monotónico. A los 600 s exactos el indicador `optimizationUnder600s` es falso. La prueba de carga mide además el flujo desde la solicitud manual hasta la confirmación en PostgreSQL, con límite de 1 800 s.

El selector agrupa las alternativas que comparten participantes o una clave de intercambio. Primero prepara una selección válida por grupo en orden de identificador, mientras quede tiempo. Luego procesa los grupos independientes de menor a mayor número de alternativas. En cada turno divide el tiempo restante entre los grupos pendientes. Si CP-SAT agota su parte, conserva la mejor selección válida entre la inicial y la encontrada, y continúa con los demás grupos. Basta que un grupo quede sin prueba de optimalidad para que la ronda se marque como `feasible_time_limit`.

**Reproducción.** Desde la raíz, con las dependencias del servicio instaladas y una base desechable migrada en `G2_TEST_DATABASE_URL`, ejecutar en PowerShell con Python 3.12. Mantener el entorno virtual fuera del repositorio.

```powershell
python -m venv "$env:TEMP/aura-bm06"
$python = "$env:TEMP/aura-bm06/Scripts/python.exe"
& $python -m pip install ortools==9.14.6206
$env:GRUPO2_BENCHMARK_PYTHON = $python
& $python -I -B services/grupo2/test/boomerang/solver_test.py
npm run build -w grupo2-api
npm run test:boomerang -w grupo2-api
npm run test:db -w grupo2-api
```

La variable de prueba habilita la comparación con BM-04 y los casos de carga. Para usar CP-SAT en el servicio, definir `GRUPO2_ORTOOLS_PYTHON` con esa ruta antes de arrancar. Sin esa variable sigue disponible el selector de referencia. Para desactivar el disparo automático, quitar la configuración semanal y reiniciar las réplicas. Los trabajos ya admitidos conservan sus reservas.

**Medición local reproducible.** Windows x64, Core i7-10610U, 16 GiB, Node 26.13.1, Python 3.12.10 y OR-Tools 9.14.6206 con semilla 0 y un hilo. El tiempo de optimización incluye el arranque del proceso y la validación del resultado. Los datos de prueba son sintéticos.

| Prueba | Perfiles y opciones | Resultado óptimo | Optimización | Tiempo total |
| --- | --- | --- | --- | --- |
| Selector, un grupo de 20 | 20 y 528 | 20 personas, 50 intercambios, 18 750 puntos | 5,91 / 6,05 / 6,39 s en tres ejecuciones | Solo selector |
| Selector, 25 grupos de 20 | 500 y 13 200 | 500 personas, 1 250 intercambios, 468 750 puntos | 50,55 s | Generación adicional de 6,41 s |
| Desde HTTP hasta PostgreSQL, 250 parejas independientes | 500 y 1 500 | 500 personas, 250 ciclos, 93 750 puntos | 7,31 s | 11,66 s |

La prueba completa usó Nest, PostgreSQL 18.7 con adaptador de prueba, catálogo y calendarios simulados. Midió 0,46 s de calendarios, 0,49 s de generación y 2,87 s de persistencia. Verificó 500 sesiones, cero solapamientos y 500 avisos en la cola. Estos resultados dependen de la carga y de la distribución de opciones. Queda por repetir la medición con Prisma, el catálogo y Calendar de producción.

### Ciclos y cadenas · BM-03

[`CycleMatcher`](src/boomerang/matching/matcher.ts) implementa `RoundMatcher.generate`. Recibe perfiles, ventanas por sede y cupos, y devuelve opciones completas. No escribe en la base.

1. **Aristas.** A puede enseñar a B si ofrece una asignatura que B necesita, con temas en común, la misma duración y una modalidad compartida. En presencial se exige una sede común. Una lista de temas vacía equivale a toda la asignatura. Además, ambos deben tener una hora común con cupo. Entre dos personas se usa la asignatura con mejor puntuación a la hora en que termina la sesión.
2. **Intercambios.** Parejas, tríos y cadenas de dos o tres personas que comienzan en un tutor voluntario. Las rotaciones de un ciclo son el mismo intercambio. Las dos orientaciones de un trío son intercambios distintos.
3. **Horarios.** Hasta seis alternativas por intercambio, en múltiplos de 15 minutos. Se reparten primero entre días distintos y, dentro de cada día, se toman el primer inicio, el último y los que encadenan intercambios sin huecos. Se encadena primero alrededor de los intercambios con menos margen que comparten alguna persona. Si quedan lugares, se completan con los más separados. Si dos órdenes terminan a la vez, se elige el de mayor calidad. Dos sesiones del mismo intercambio nunca se solapan. Cada sesión respeta el margen tras el plazo de respuesta, el horizonte y el cupo de la semana de Caracas en la que empieza. No se calcula el traslado entre sedes.
4. **Orden.** El `id` lleva la posición. Primero van intercambios que no comparten personas, para que una búsqueda interrumpida cubra a más participantes.

**Puntuación provisional (D08).** De 0 a 1000, promedio de las sesiones. Urgencia 50 %, afinidad 30 % y reputación 20 %. La urgencia crece al acercarse `neededBy` y vale cero si la sesión termina después de ese día. Una sesión posterior a la fecha sigue siendo posible. Con menos de tres valoraciones, la reputación se trata como dato ausente y su peso se reparte entre los otros dos componentes. `components` conserva el desglose en memoria para depurar. No se guarda ni se muestra a otros participantes.

**Rondas grandes.** Para buscar tríos y cadenas de tres se usan las 24 mejores aristas de cada persona al enseñar y al aprender. Cada participante conserva hasta 12 intercambios, y más solo si alguien quedaría sin opciones. Al recortar se registra una advertencia. En ese caso `optimal` significa óptimo entre las opciones recibidas por el selector.

[matching.spec.ts](test/boomerang/matching.spec.ts) compara el resultado con una búsqueda independiente en 200 grupos pequeños. [matching.db.spec.ts](test/boomerang/matching.db.spec.ts) ejecuta una ronda completa con el algoritmo real. [publication.db.spec.ts](test/boomerang/publication.db.spec.ts) sustituye el generador.

### Respuestas, cancelación y agenda · BM-05

Aplicar primero la [novena migración](prisma/migrations/202612300002_exchange_decisions/migration.sql). Solo añade columnas opcionales, así que la versión anterior sigue funcionando con ellas.

| Ruta | Condiciones | Resultado |
| --- | --- | --- |
| `POST /api/v1/boomerang/intercambios/{exchangeId}/respuesta` | Integrante con respuesta pendiente, antes del plazo | `accept` suma una aceptación y la última confirma. `reject` disuelve el intercambio |
| `POST /api/v1/boomerang/intercambios/{exchangeId}/cancelacion` | Integrante de un intercambio confirmado, agendado o propuesto que ya aceptó | Disuelve el intercambio completo |

Ambas exigen `boomerang:write`, `Idempotency-Key`, `X-Confirmation-Id` y `expectedVersion`. Cada respuesta aumenta la versión, por lo que los demás deben releer antes de decidir. Primero se comprueba el estado y después la versión. Responder dos veces da `STATE_CONFLICT`.

| Desde | Actor y acción | Hasta y motivo | Versión | Efecto |
| --- | --- | --- | --- | --- |
| `proposed` | Integrante acepta y faltan respuestas | `proposed` | +1 | Sin aviso ni agenda |
| `proposed` | Último integrante acepta | `confirmed` | +1 | Avisa a todos y pide agendar una vez |
| `proposed` | Integrante rechaza | `cancelled` · `rejected` | +1 | Prioridad a quienes habían aceptado |
| `proposed` | Ejecutor, al llegar el plazo | `cancelled` · `response_expired` | +1 | Prioridad a quienes habían aceptado |
| `proposed` ya aceptada, `confirmed` o `scheduled` | Integrante cancela | `cancelled` · `cancelled_by_participant` | +1 | Prioridad a los demás. Retira los eventos si los pudo haber |
| `confirmed` | Ejecutor crea todos los eventos | `scheduled` | +1 | Avisa a todos. Sesiones en `scheduled` y enlace visible si son virtuales |
| `confirmed` | Ejecutor falla antes del límite | `confirmed` | Igual | Reintenta al minuto |
| `confirmed` | Ejecutor llega al límite | `cancelled` · `scheduling_failed` | +1 | Prioridad a todos y retirada de eventos parciales |
| Cualquiera | Versión antigua, respuesta repetida o fuera de plazo | Sin cambios | Igual | 409. Hay que releer y confirmar de nuevo |
| `cancelled` | Agenda en curso o reintento | `cancelled` | Igual | Se descarta. Nunca se reactiva |

Toda cancelación avisa a cada integrante. Cancela las sesiones que no llegaron a agendarse, sea cual sea su hora, y las agendadas que no han terminado.

- **Prioridad.** Se gasta al recibir una propuesta nueva. Quien no fue emparejado la conserva. No hay penalización por cancelar varias veces, porque D08 no la define.
- **Transacción única.** El [cambio de estado](src/boomerang/exchanges/transitions.ts) actualiza el intercambio, sus sesiones, la prioridad y un aviso por integrante. Una aceptación parcial no genera aviso.
- **Motivo.** Se guarda junto a quien canceló. Ninguna lectura ni aviso lo muestra.
- **Trabajo en segundo plano.** El [ejecutor](src/boomerang/scheduling/worker.ts) vence las propuestas y pasa los intercambios de `confirmed` a `scheduled`. Si el calendario falla, reintenta cada minuto. Desiste a las 24 horas de la confirmación o dos horas antes de la primera sesión, lo que ocurra primero. Después de ese límite no reintenta, aunque el calendario se recupere. El primer intento se hace siempre que no haya empezado ninguna sesión.
- **Eventos huérfanos.** Al cancelar un intercambio confirmado o agendado se retiran sus eventos, con reintentos. Si había un intento en curso, la retirada espera a que termine.
- **Calendario.** `Meetings` es el punto de conexión para Google (D04). El doble local devuelve enlaces de un dominio reservado. En modo integrado no hay adaptador y no se crean eventos. El adaptador real debe usar un identificador por sesión y respetar la señal de cancelación.
- **Antes de conectar Google.** El ejecutor hace una tarea de calendario por vez, con un máximo de 20 segundos. Una caída con muchos intercambios pendientes retrasaría también los vencimientos, así que habrá que separarlos. La retirada de eventos se repite sin límite y necesitará uno.

Pruebas: [exchanges.db.spec.ts](test/boomerang/exchanges.db.spec.ts) para las decisiones y [scheduling.db.spec.ts](test/boomerang/scheduling.db.spec.ts) para vencimientos y agenda.

### Eventos recuperables · INT-03

La sexta migración registra el evento terminal de RefCheck junto al trabajo, también ante un fallo o vencimiento. `recordChange` ya registra una propuesta por destinatario en BM-04. BM-05 registra confirmación, agenda y cancelación. BM-08 registra el cierre de cada sesión y del intercambio en la misma transacción. `Outbox.deliverOne` reserva una fila, confirma la reserva y entrega fuera de la transacción. El adaptador debe respetar la señal de cancelación y confirmar la entrega. No hay transporte, temporizador de envío ni suscripción configurados.

La entrega admite repeticiones. Conservar el `eventId` y la última versión por tipo, recurso y destinatario. La prueba local cubre fallos, duplicados, reordenamiento, dos destinatarios y validación contra AsyncAPI. La política provisional reintenta con espera creciente hasta 24 horas y purga los registros a los siete días. `metrics()` expone pendientes, vencidos, reintentos pendientes y fecha más antigua. Si se pierde un aviso, consultar la URL autorizada del trabajo antes de su vencimiento. Tras vencer, consultar el historial de RC-03 con autorización del propietario y verificar que la auditoría siga vigente.

Para revertir, parar trabajadores y entregas y respaldar el catálogo y los eventos pendientes. Desactivar el disparador `record_audit_terminal` solo al retirar la captura de eventos. Mantener las tablas y la columna opcional `jobs.request_id` mientras existan datos que reconciliar.

### Cierre, valoración y balance · BM-08

Aplicar la [migración de valoraciones](prisma/migrations/202701020003_session_ratings/migration.sql) antes de arrancar el servicio. El [ejecutor de sesiones](src/boomerang/sessions/worker.ts) cierra las sesiones agendadas al alcanzar `endAt`, sin esperar las operaciones de Calendar. Si llega una valoración antes de que pase el ejecutor, la misma transacción puede cerrar la sesión. Se bloquea primero el intercambio para serializar el cierre con la cancelación y las demás respuestas.

El cierre guarda un aviso por cada persona de la sesión. Al terminar la última sesión, el intercambio pasa a `completed` y se avisa a todos sus integrantes. Si ya estaba cancelado, sigue cancelado y solo se contabilizan las sesiones que habían terminado antes de la cancelación. El cupo semanal de BM-04 sigue excluyendo los intercambios cancelados.

| Ruta bajo `/api/v1/boomerang` | Comportamiento |
|---|---|
| `POST /sesiones/{sessionId}/valoracion` | Requiere `boomerang:write`, `Idempotency-Key` y `X-Confirmation-Id`. Solo docente y aprendiz pueden responder. Desde `endAt` hasta antes de que transcurran siete días se admite una respuesta por persona. Una segunda escritura da 409. El reintento con la misma clave y entrada recupera el resultado si se conserva el acceso. |
| `GET /balance` | Horas decimales enseñadas y recibidas, diferencia y número de sesiones. La reputación usa la nota de la contraparte. El promedio permanece en `null` con menos de tres valoraciones. |
| `GET /puntos` | El saldo es la suma de los movimientos propios. Se devuelve la regla vigente y se mantienen deshabilitados el material y las transferencias. |
| `GET /puntos/movimientos` | Movimientos del titular, del más reciente al más antiguo. `limit` y `cursor` permiten continuar incluso cuando coinciden fechas. El cursor se vincula al titular y a la operación. |

Las tres consultas requieren `boomerang:read` y un perfil existente. En el listado y el detalle de intercambios, `myRating` muestra solo la respuesta propia. Si `held=true`, la nota es un entero del 1 al 5. Si `held=false`, debe ser `null`. Un solo reporte negativo marca `not_held` y retira la sesión del balance, la reputación y los créditos, independientemente del orden de las respuestas.

**Decisión provisional D08.** El [simulador](src/boomerang/settlement/settle.ts) y el [libro local](src/boomerang/points/points.ts) acreditan al docente cuando el aprendiz confirma o al vencer los siete días sin reporte negativo. La regla `simulation-v1` asigna un punto de prueba por minuto enseñado. La fecha del movimiento corresponde a la confirmación o al vencimiento, aunque el proceso se retrase. Si llega un reporte negativo dentro del plazo, la vista `earned_points` excluye la sesión del saldo y del listado. La fila original se conserva para conciliación sin emitir débitos. Una clave única por sesión y docente impide duplicaciones. El modo integrado usa `disabled-d08`, sin acreditaciones y sin exponer el saldo simulado. Acordar con los consumidores cómo tratar una contradicción y qué importe aplicar antes de activar puntos reales. No reutilizar la base de pruebas en producción.

**Verificación.** Con una base `_test` desechable y migrada, ejecutar desde la raíz `npm run check -w grupo2-api` y dos veces `npm run test:db -w grupo2-api`. [Las pruebas](test/boomerang/sessions.db.spec.ts) usan reloj controlado, una sesión de 45 minutos y un trío. Verifican las dos versiones de una contradicción, los avisos, la privacidad, la conciliación y la concurrencia. Para volver a BM-05, detener los ejecutores antes de cambiar de versión y conservar la migración y los registros. La versión anterior no registra nuevas valoraciones ni cierra sesiones.

### Historial, detalle y referencias · RC-03

Cuatro consultas del propietario con `refcheck:read`. Una auditoría ajena o vencida responde 404.

| Ruta | Orden y comportamiento |
| --- | --- |
| `GET /api/v1/refcheck/auditorias` | Última actualización primero. Una auditoría que cambia pasa al principio, así que conviene volver a pedir la primera página para verla. |
| `GET /api/v1/refcheck/auditorias/{auditId}` | Resumen guardado. Cuando el índice local es manual o no está disponible, tanto en historial como en detalle `meta.completeness` es `partial` con un aviso. |
| `GET /api/v1/refcheck/auditorias/{auditId}/referencias` | Por posición. Los filtros `status` y `needsManualReview` se combinan. |
| `GET /api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}` | Diagnóstico actual. Su `version` es la que se envía al resolver. |

- **Cambio entre páginas.** El cursor de referencias lleva la versión de la auditoría. Si el estudiante resuelve una referencia entre dos páginas, la siguiente responde 422 y hay que volver a la primera. Así una lectura nunca mezcla versiones.
- **Cursor ajeno.** Un cursor de otro estudiante, otra auditoría u otros filtros responde 422.
- **Auditorías de RC-01 sin diagnóstico.** El historial las omite y lo avisa. El detalle y las referencias responden 503, igual que la exportación. Solo existen en bases locales anteriores a RC-02.

**Pendiente de RC-08.** `relation=shared_with_me` devuelve una página vacía `partial` con un aviso. `shares` es siempre `[]` y `access` siempre `owner`. Las cuatro consultas filtran por propietario en `src/refcheck/audits/audits.ts`. Ahí se añade la lectura del destinatario.

**Revertir RC-02 y RC-05.** Detener nuevas admisiones y vaciar la cola de documentos antes de volver al ejecutor de RC-01, que requiere texto. Conservar copia de las columnas nuevas. Quitarlas perdería diagnósticos y marcadores.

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

Para repetir INT-01, compilar G2 y el lector de G3 en dos copias separadas del repositorio. Usar la base desechable de G2 ya migrada con `G2_TEST_DATABASE_URL`, sin otros consumidores. Desde la raíz de G2, sustituir la ruta del último argumento por el archivo compilado local de G3.

```sh
node services/grupo2/test/integration/a03/interop.mjs ../AURA-G3/services/grupo3/dist/veritas/refcheck.js
```

El ensayo inicia Nest en la interfaz local, crea una auditoría sintética y compara las lecturas de 50 y 1 referencias. Se espera un solo vínculo, sin la referencia con discrepancia de año. Un DOI repetido, un cambio de versión o la revocación impiden reutilizarlo. La prueba limpia los datos de su usuario temporal y simula el consentimiento. El comando `npm run test:reuse -w grupo2-api` cubre además la expiración del trabajo y los límites de lectura sin necesitar G3.

**Vigencia de A-03.** El adaptador entrega titular, borrador, finalidad, permiso, operación, auditoría y versión. Usa el menor de los tres `expiresAt` devueltos durante toda la lectura y el análisis. Revalida el permiso y la versión al entregar. Aunque la auditoría siga disponible hasta 90 días, al vencer la operación a los siete días se descarta el vínculo. Una revisión independiente requiere nueva confirmación.

**Ensayo de A-04 con ChronoStudy.** Usar la misma copia compilada de G3 que para INT-01. Desde la raíz de G2 ejecutar el comando siguiente, ajustando la ruta a G3.

```sh
node services/grupo2/test/integration/a04/interop.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js
```

El primer ensayo usa ejemplos de API-06 sin base de datos. Comprueba `confirmed`, `scheduled`, reconfirmación, ocupación personal, disponibilidad parcial y revocación.

El segundo ensayo requiere G2 compilado y `G2_TEST_DATABASE_URL` sobre una base aislada terminada en `_test`, migrada con `?schema=grupo2`, sin intercambios pendientes ni consumidores concurrentes. Ejecutar desde la raíz del repositorio.

```sh
node services/grupo2/test/integration/a04/http.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js
```

El lector y el planificador de ChronoStudy consultan la API real de Boomerang. Las respuestas y cancelaciones pasan por las rutas de BM-05. Se simulan la identidad, las confirmaciones, el calendario y las propuestas que publicaría una ronda.

| Caso | Resultado esperado |
| --- | --- |
| Meta de 80 min, ventana de 3 h, clase del minuto 30 al 120 y tutoría del 120 al 180 | 80 min con la propuesta, 30 al confirmar, 30 al agendar y 80 al cancelar. El plan anterior no cambia |
| Cambio de estado o cancelación después de la vista previa | `409 RECONFIRM_TUTORING` |
| Paso de confirmado a agendado entre páginas | `409 RECONFIRM_TUTORING`. Si la tutoría aparece en ambas listas, `503 MANUAL_ENTRY_AVAILABLE`. La siguiente lectura es correcta |
| Sesiones terminadas o canceladas, o tutoría a la misma hora que la clase | No restan tiempo de nuevo |
| Sin ventanas sugeridas | Se conserva el horario personal. El plan manual de 31 días no consulta Boomerang |
| Cancelación o última aceptación antes de cualquiera de las consultas, al revalidar una vista aprobada | `409 RECONFIRM_TUTORING`. Tras cancelar, la vista nueva libera la tutoría y conserva la clase |
| Aceptación con hora anterior a otros 50 cambios y guardada después, antes de cada consulta | `409 RECONFIRM_TUTORING`. La vista nueva deja 30 min |
| Permiso vencido durante cada consulta o antes de entregar | `403 TUTORING_ACCESS_DENIED`, sin más páginas |
| Confirmación y agenda en dos momentos cualesquiera de la revalidación, con o sin otra tutoría ya agendada | `409 RECONFIRM_TUTORING`, o `503` si el lector ve la tutoría en sus dos listas. La vista nueva deja 30 min |
| Boomerang no responde o no envía la cabecera | `503 MANUAL_ENTRY_AVAILABLE` |
| Permiso retirado durante la lectura | `403` y ninguna consulta más |

**Comprobación final del ensayo.** Las consultas del lector no forman una sola instantánea, y releer páginas no lo resuelve: `updated` no sigue el orden en que se guardan los cambios, así que uno tardío puede quedar en una página ya leída. Por eso el adaptador del ensayo compara `X-Occupancy-Version` en todas las páginas que recibió el lector, sin consultas adicionales:

- **Todas iguales.** Juntas son lo que Boomerang tenía en la última consulta.
- **Alguna distinta.** Algo cambió durante la lectura: `409 RECONFIRM_TUTORING`.
- **Falta la cabecera.** No se puede comprobar: `503 MANUAL_ENTRY_AVAILABLE`.

El permiso se comprueba antes y después de cada consulta y al entregar la vista. Si venció, responde `403 TUTORING_ACCESS_DENIED` y no pide más páginas.

**Qué garantiza cada parte.**

| | Ensayo de G2 | Lector real de G3 (`e97823a`) |
| --- | --- | --- |
| Lectura coherente de las ocupaciones | Sí, hasta la última consulta | No. Lee `confirmed` y después `scheduled`, y acepta la huella anterior si algo se confirma entre ambas |
| Cambio guardado después de la última consulta | Se detecta en la siguiente revalidación | Igual |

**Por acordar con G3.** La cabecera ya figura en [el contrato](../../contracts/grupo2/BOOMERANG.md). Falta que G3 la compare en su lector. Hasta entonces, la compara el adaptador del ensayo.

Solo salen del lector los intervalos, su estado y una huella. Leer 51 intercambios en dos páginas tarda menos de 0,1 s en local, lejos del límite de 5 s, por lo que no hace falta una proyección reducida.

**Pendiente de D04.** Boomerang marca como parcial la disponibilidad simulada y ChronoStudy la rechaza, como debe. El ensayo la declara completa para continuar. Hay que repetirlo con Google Calendar.

Para revisar el resto con `npm run test:db -w grupo2-api`, comprobar en `audits.db.spec.ts` el recorrido por HTTP desde la selección de candidato hasta APA e IEEE, en `intake.db.spec.ts` la ausencia del texto centinela de Docs en los registros y en `catalog.db.spec.ts` las cinco muestras MARCXML reducidas del SIB. Una importación con versión anterior debe devolver 409 y el retiro de una ficha debe conservar el diagnóstico de la auditoría anterior.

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

**Disponibilidad propia · BM-02.** `GET /api/v1/boomerang/disponibilidad?from=2026-12-29T12:00:00Z&to=2026-12-29T19:00:00Z` requiere `boomerang:read` y un perfil propio. Ajustar las fechas al horizonte vigente. `Profiles.forAvailability` solo lee estado, modalidades, sedes y duración. La conexión llega por `CalendarConnections`. El modo local declara cobertura parcial y utiliza horarios de prueba diarios de Caracas. La primera sede abre de 08 a 11, la segunda de 13 a 17 y la modalidad en línea de 08 a 18. La ocupación simulada va de 09:00 a 10:15. En integrado no se usan estas muestras. Las respuestas privadas no se almacenan en caché.

**Prioridad.** El perfil cuenta cada intercambio vigente una vez por semana de Caracas. El reemplazo de perfil conserva `profiles.queue_priority`, que solo cambian BM-04 y BM-05.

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

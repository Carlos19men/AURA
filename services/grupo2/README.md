# grupo2-api

API del Grupo 2. Un solo proceso NestJS con dos módulos de negocio: RefCheck, que verifica referencias, y Boomerang, que organiza intercambios de tutorías.

**Estado de H0.** API-03 y API-05 aportan el arranque y los controles. API-04 incorpora las dos consultas de trabajos de los [contratos](../../contracts/grupo2/) y RC-01, el inicio de auditorías. RC-04 añade la resolución y la exportación. RC-05 añade el cruce de citas. RC-07 incorpora fuentes, búsqueda y mantenimiento del catálogo. BM-01 añade perfil y temas, y BM-02 la consulta de disponibilidad. RC-03 incorpora historial, detalle y referencias. BM-04 y BM-05 cubren rondas e intercambios. BM-08 incorpora las valoraciones y las consultas de balance y puntos. RC-08 añade la compartición con el tutor y los borrados. Hay 33 de 35 operaciones con controlador. Consultar las decisiones de API-02 y [seguridad](SEGURIDAD.md).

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
| `REFCHECK_PROVIDERS` | No | `off` | `public` consulta Crossref y OpenAlex reales |
| `CROSSREF_MAILTO` | No, pero recomendada con `public` | — | `equipo@example.org`. Crossref la recibe en cada consulta |
| `OPENALEX_API_KEY` | No, pero recomendada con `public` | — | Clave gratuita del equipo |
| `GROBID_URL` | No | — | `http://localhost:8070/`, con la barra final |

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
- **Un trabajo a la vez por proceso.** Una auditoría lenta retrasa las siguientes. Al cerrar, el proceso espera a que termine la actual. Crossref y OpenAlex limitan la suma de todos los procesos, así que no conviene añadir más.

### Análisis de referencias · RC-02

El analizador local usa ejemplos inventados de Crossref y OpenAlex. El tercer paso consulta las fichas activas del proyecto. El SIB sintético solo se usa en pruebas unitarias. No establece que una obra real exista o respalde una afirmación. En modo integrado no se registran los dobles. Sin `REFCHECK_PROVIDERS=public`, el inicio devuelve 503.

Cada entrada conserva su posición, ID y texto. Se interpretan hasta 4096 caracteres por entrada. La regla `synthetic-v1` pondera título (68 %), autores (22 %) y año (10 %). Un DOI o ISBN coincidente y compatible con el título prima sobre la puntuación textual. El umbral de aceptación es 0,90 y el de duda 0,55. Empates a menos de 0,05 entre obras distintas requieren revisión. Son reglas de prueba pendientes de calibración.

Un DOI erróneo tiene prioridad sobre duplicidad. Solo un candidato inequívoco puede establecer un duplicado. Le siguen falta de coincidencia, duda y discrepancia frente a verificación. Una entrada sin campos útiles queda fuera de cobertura. La caída de una fuente obligatoria interrumpe el análisis. El índice local puede quedar indisponible.

### Crossref, OpenAlex y GROBID · RC-06

Con `REFCHECK_PROVIDERS=public` el análisis consulta índices reales. Aplicar antes la [migración de la caché](prisma/migrations/202701020010_lookup_cache/migration.sql). Cada referencia sigue estos pasos:

1. **Campos.** GROBID recibe solo esa referencia y se le pide no consultar a terceros. Si falta, falla o devuelve un título que no está en el texto, se usa el intérprete propio. Tras un fallo descansa cinco minutos.
2. **Crossref.** Busca por DOI. Si no hay DOI, no existe o lleva a otra obra, busca por título, dos apellidos y año. Se entiende que lleva a otra obra si el título no coincide o si solo se parece y además difieren los autores y el año. Los nombres completos y las iniciales compatibles cuentan como el mismo autor. Una entrada con solo ISBN se busca por ISBN.
3. **OpenAlex.** No busca por ISBN, así que en ese caso figura como `not_queried`. Se omite si Crossref confirma el identificador o si coinciden exactamente título, autores y año.
4. **Catálogo local.** Con la misma regla.

- **Datos enviados.** El DOI, el ISBN o el título, los apellidos y el año. De un enlace se envía solo el identificador de su ruta, sin los parámetros ni el fragmento. Nunca el documento ni la identidad del estudiante. Cada línea pegada se trata como una referencia: si alguien pega otro texto, sus primeras palabras pueden enviarse como título.
- **Caché.** La tabla `lookup_cache` guarda metadatos públicos bajo un hash de la consulta. Una obra encontrada dura 30 días. Una ausencia, o unos resultados que no se parecen a la entrada, un día. `retrievedAt` es la fecha de la consulta original.
- **Fallos.** Hasta cuatro intentos por consulta, de 10 s cada uno, con espera creciente. Ante un 429 o un `Retry-After` se detienen todas las consultas a ese índice. Si pide más de 60 s, las auditorías fallan enseguida, sin volver a llamar hasta que pase ese tiempo, con un máximo de 24 h. Si el índice sigue caído, el trabajo falla con `DEPENDENCY_UNAVAILABLE` y no se publica ningún diagnóstico. Solo un 404 al buscar por DOI o una lista vacía significan que no hay coincidencia. Un elemento sin identificador, con el identificador en blanco o con un título de otro tipo cuenta como fallo y no se guarda. Lo mismo ocurre con cualquier otro dato que llegue con una forma inesperada, porque leerlo como ausente mostraría una discrepancia falsa. Una obra registrada sin título sí es válida.
- **ISBN.** Un ISBN-10 válido equivale al ISBN-13 que empieza por 978. Cualquier otra diferencia se informa con el valor del índice.
- **Estado.** `GET /fuentes` informa de la última consulta de este proceso y no gasta cuota.

| Proveedor | Límite aplicado | Cuota |
| --- | --- | --- |
| [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/) | 3 por segundo y 3 a la vez con `CROSSREF_MAILTO`. Sin ella, 1 y 1 | Sin tope diario publicado |
| [OpenAlex](https://developers.openalex.org/guides/authentication) | 5 por segundo y 3 a la vez | 1 USD al día con clave y 0,10 sin ella. Una búsqueda costó 0,001 |

**Prueba real, 2 de enero de 2027, sin dirección ni clave.** Se consultaron ocho referencias: siete públicas y una inventada. Seis se identificaron, una quedó en `doubtful` con candidatos y la inventada, en `not_found`. Hubo 13 peticiones en 15 s. Una búsqueda en Crossref tardó unos 2,5 s. A ese ritmo, sin `CROSSREF_MAILTO` una lista de más de unas 200 obras nuevas supera los 600 s y el trabajo vence. GROBID solo se probó con respuestas simuladas según el formato de la versión 0.9.1.

**Límites conocidos.** El puntaje sigue siendo `synthetic-v1`. Una lista abreviada con «et al.» aparece como discrepancia de autores. Un DOI que no esté en ninguno de los dos índices, como algunos de DataCite, se informa como `wrong_doi` y requiere revisión. Lo mismo ocurre si el índice registra el DOI sin título. No hay un tope de consultas por trabajo: lo limitan los 600 s y las 300 referencias.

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

El adaptador [GoogleDocuments](src/refcheck/documents/google.ts) recibe de plataforma una función que verifica el propietario, la conexión y el archivo seleccionado mediante Picker. El permiso incluye vigencia, señal de revocación y transporte autorizado. El adaptador solicita el documento por ID en Google Docs, sin redirecciones ni sugerencias, y recorre las pestañas, tablas y párrafos en memoria. Limita el JSON a 16 MiB y el texto a un millón de caracteres. Una segunda sección de referencias se rechaza por ambigüedad. El lector integrado queda desactivado hasta conectar Picker y el custodio de credenciales. La compartición se describe en RC-08.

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

**Pendiente de validación con Grupo 3 y plataforma.** Los perfiles locales cubren los campos de `BibRecord`. Faltan las hojas CSL oficiales y su motor, la ratificación de edición y orden, la vista previa y descarga en la interfaz y la autorización integrada. Las auditorías antiguas de RC-01 sin diagnóstico requieren repetir el análisis.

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
| BM-03 genera parejas, tríos y cadenas con horarios. BM-04 y BM-06 comparten la ejecución de rondas manuales y semanales, con selección opcional mediante CP-SAT, y permiten consultar rondas e intercambios propios. BM-05 recoge respuestas y cancelaciones, vence propuestas y simula la agenda | Quedan la aprobación de D08, los adaptadores de producción y la cuenta real de Google (D04) |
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
- **Eventos huérfanos.** Al cancelar un intercambio confirmado o agendado se retiran sus eventos, con reintentos durante 24 horas. Si había un intento en curso, la retirada espera a que termine.
- **Calendario.** `Meetings` es el punto de conexión con Google y se describe en BM-07. El doble local devuelve enlaces de un dominio reservado.

Pruebas: [exchanges.db.spec.ts](test/boomerang/exchanges.db.spec.ts) para las decisiones y [scheduling.db.spec.ts](test/boomerang/scheduling.db.spec.ts) para vencimientos y agenda.

### Google Calendar y Meet · BM-07

Aplicar primero la [décima](prisma/migrations/202701020001_calendar_events/migration.sql), la [undécima](prisma/migrations/202701020002_removal_start/migration.sql) y la [duodécima migración](prisma/migrations/202701020004_event_sent/migration.sql). Solo añaden columnas opcionales: el identificador, el estado y el envío del evento de cada sesión, y el inicio de la retirada.

**Si el entorno ya agendó con una versión anterior de BM-07**, detener sus trabajadores antes de aplicar la duodécima migración. Después, y antes de iniciar los nuevos, contar las sesiones heredadas:

```sql
SELECT count(*) AS pendientes_previos
FROM grupo2.sessions
WHERE event_state = 'requested' AND event_id IS NOT NULL AND event_sent_at IS NULL;
```

Esas filas no dicen si la invitación salió, y el trabajador nuevo las trataría como nunca enviadas. Si hay alguna, preparar una migración de datos revisada que las marque como enviadas, con `coalesce(exchanges.confirmed_at, CURRENT_TIMESTAMP)` como fecha estimada. No rellenar las que cree el trabajador nuevo. Una instalación sin actividad anterior no necesita este paso.

**Sin conexión real hasta resolver D04.** El modo local conserva los dobles y el integrado responde 503. El servicio no guarda credenciales. Los adaptadores de [`src/boomerang/providers`](src/boomerang/providers) reciben de la plataforma cuentas prestadas con permiso, vencimiento y señal de revocación.

| Adaptador | Cuenta | Permiso | Uso |
| --- | --- | --- | --- |
| `GoogleFreeBusy`, en `FREE_BUSY` | La del propio estudiante | `calendar.freebusy` | Horas ocupadas, sin títulos ni invitados |
| `GoogleMeetings`, en `MEETINGS` | La organizadora dedicada | `calendar.events.owned` | Crear, buscar y retirar eventos |

Para conectarlos, plataforma debe entregar la cuenta de cada estudiante, la organizadora con su calendario y el correo institucional de cada integrante. También debe implementar `CalendarConnections`. Un permiso que figure como `revoked` impide agendar.

**Al agendar**, en cada intento:

1. Se guarda el identificador de cada evento antes de llamar a Google.
2. Se busca cada evento por su identificador. Así se recupera el que se creó aunque se perdiera la respuesta. Un evento con otra hora, otros invitados o cancelado no se acepta.
3. Se crean los que faltan. Google envía las invitaciones, que muestran el correo de ambos.
4. El intercambio pasa a `scheduled` cuando existen todos los eventos y todos los enlaces de Meet. Google puede tardar en crear un enlace.

**Comprobación previa.** Se repite al empezar, justo antes de cada cambio en Google y antes de publicar los enlaces. Exige que:

- el intercambio siga `confirmed`, este ejecutor conserve el turno y no haya vencido el plazo;
- todos los integrantes conserven el permiso, lo que se prueba leyendo su calendario. El estado local del permiso se mira otra vez después de esas lecturas y, al crear un evento, también después de anotar el envío, porque esa escritura puede esperar por otra transacción. Si falla, la anotación se deshace;
- las sesiones sin evento sigan libres. Si alguien ocupó la hora, no se crea nada más ni se mueve la sesión.

Al publicar, con el intercambio ya bloqueado, se vuelve a mirar el estado local del permiso, sin llamar a Google. Si alguien lo retiró, los enlaces no se muestran y los eventos se retiran al vencer el plazo.

Un calendario ilegible también impide publicar, aunque ya existan los eventos. Lo que ocurra con una petición en curso se corrige después retirando el evento.

Los límites y la cancelación son los de BM-05. Los vencimientos de propuestas tienen un ciclo aparte y no esperan a Google.

| `sessions.event_state` | Significado |
| --- | --- |
| `requested` | Se pidió o se iba a pedir. Si `event_sent_at` tiene valor, el evento puede existir o aparecer después |
| `created` | Google confirmó el evento |
| `removed` | Retirado, o nunca existió |
| `remove_failed` | No se pudo retirar, o no se pudo confirmar, en 24 h desde el primer intento. Requiere conciliación |

**Creación incierta.** Justo antes de enviar cada invitación se comprueban en una misma sentencia el estado y el turno, y se anota el envío en `event_sent_at`. Una cancelación guardada antes impide el envío. Si llega después, encuentra la anotación:

- **No se envió, o Google la rechazó.** Basta una búsqueda.
- **Se envió y no hubo respuesta clara.** La invitación puede aparecer más tarde, así que no encontrarla no prueba nada. Se sigue buscando durante 24 h, con las pausas de abajo.

**Conciliación.** Las pausas entre intentos de retirada crecen desde un minuto. El último intento es a las 24 h del primero y, si falla, registra un error con el intercambio y el motivo. El motivo `UNCONFIRMED` indica que nunca se encontró: conviene buscarla a mano en el calendario organizador. Una vez resuelta la causa, pedir un nuevo intento:

```sql
UPDATE grupo2.exchanges SET next_attempt_at = now(), removal_started_at = NULL
WHERE state = 'cancelled' AND id IN (SELECT exchange_id FROM grupo2.sessions WHERE event_state = 'remove_failed');
```

**Errores de Google.** Un permiso retirado o insuficiente da `EXTERNAL_AUTHORIZATION_REQUIRED`. Una caída o un límite dan `DEPENDENCY_UNAVAILABLE` tras dos reintentos breves. Un calendario ilegible nunca cuenta como libre. Si Google no reconoce un evento que había confirmado, no se da por retirado. Por eso no se debe cambiar el calendario organizador mientras haya tutorías agendadas. Crear un evento o pedir su enlace nunca se repite de inmediato, tampoco ante un límite de cuota. El siguiente intento vuelve a comprobarlo todo. Un evento movido a mano en Google impide agendar y se retira al vencer el plazo.

**Pendiente.** El evento indica la sede por su identificador. Faltan su nombre, que depende del catálogo común (D03), y el aula, que ningún flujo asigna. Los avisos por correo con enlaces de un uso (RF-CS-09) esperan el canal y la página pública de D04. Falta probar con una cuenta autorizada. [google.db.spec.ts](test/boomerang/google.db.spec.ts) usa un [Google simulado](test/boomerang/google-fake.ts) con sus respuestas documentadas.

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

Cuatro consultas con `refcheck:read` para el propietario o un destinatario con acceso vigente. Cualquier otra auditoría responde 404.

| Ruta | Orden y comportamiento |
| --- | --- |
| `GET /api/v1/refcheck/auditorias` | Última actualización primero. Una auditoría que cambia pasa al principio, así que conviene volver a pedir la primera página para verla. |
| `GET /api/v1/refcheck/auditorias/{auditId}` | Resumen guardado. Cuando el índice local es manual o no está disponible, tanto en historial como en detalle `meta.completeness` es `partial` con un aviso. |
| `GET /api/v1/refcheck/auditorias/{auditId}/referencias` | Por posición. Los filtros `status` y `needsManualReview` se combinan. |
| `GET /api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}` | Diagnóstico actual. Su `version` es la que se envía al resolver. |

- **Cambio entre páginas.** El cursor de referencias lleva la versión de la auditoría. Si el estudiante resuelve una referencia entre dos páginas, la siguiente responde 422 y hay que volver a la primera. Así una lectura nunca mezcla versiones.
- **Cursor ajeno.** Un cursor de otro estudiante, otra auditoría u otros filtros responde 422.
- **Auditorías de RC-01 sin diagnóstico.** El historial las omite y lo avisa. El detalle y las referencias responden 503, igual que la exportación. Solo existen en bases locales anteriores a RC-02.

**Revertir RC-02 y RC-05.** Detener nuevas admisiones y vaciar la cola de documentos antes de volver al ejecutor de RC-01, que requiere texto. Conservar copia de las columnas nuevas. Quitarlas perdería diagnósticos y marcadores.

### Compartir, revocar y eliminar · RC-08

Aplicar antes las migraciones [`audit_shares`](prisma/migrations/202701020020_audit_shares/migration.sql) y [`deletion_log`](prisma/migrations/202701020021_deletion_log/migration.sql). Solo añaden objetos nuevos.

| Ruta bajo `/api/v1/refcheck` | Comportamiento |
| --- | --- |
| `POST /auditorias/{auditId}/comparticiones` | Concede lectura a un correo `@ucab.edu.ve` o `@est.ucab.edu.ve` entre 1 y 90 días, sin pasar del vencimiento de la auditoría. |
| `DELETE /auditorias/{auditId}/comparticiones/{shareId}` | Retira el acceso desde la lectura siguiente. Si ya había terminado, devuelve su estado. |
| `DELETE /auditorias/{auditId}?expectedVersion=1` | Borra la auditoría, sus comparticiones y los recibos que copian su contenido. |
| `DELETE /auditorias` | Borra todo lo anterior, detiene la auditoría en curso e intenta retirar los permisos de documentos. Hasta cinco por hora. |

Las cuatro exigen ser propietario, `Idempotency-Key` y `X-Confirmation-Id`.

**Quién lee.** La función `grupo2.readable_audits` contiene la única regla de acceso, y las seis consultas se unen a ella. El destinatario ve el informe al día, con las correcciones posteriores, pero nunca a los demás destinatarios. `relation=shared_with_me` lista lo que recibió.

- **El enlace no da acceso.** Hay que iniciar sesión con el correo que recibió la concesión. El servicio no envía correos: el estudiante entrega el enlace.
- **Cinco destinatarios activos.** Compartir con el mismo correo renueva la concesión y conserva su ID, también cuando ya hay cinco. Reactivar una revocada o vencida necesita un lugar libre. El sexto recibe 409.
- **Versión.** Compartir o revocar no cambia la versión de la auditoría.

**El borrado es inmediato e irreversible.** No hay papelera. Restaurar una copia de seguridad recuperaría lo borrado, así que después habría que repetir los borrados.

- **Auditoría en curso.** Su trabajo termina `failed` con `STATE_CONFLICT` y ya no puede publicar. Los trabajos conservan identificadores y estado durante sus siete días.
- **Permisos de documentos.** Se retiran después de borrar los datos. `externalAuthorizationsRevoked` es `true` solo si el custodio lo confirma en 1,5 s. Si no, es `false` y se reintenta cada hora durante 30 días, empezando por quien lleva más tiempo esperando y hasta diez segundos por pasada. Después se registra un error. El custodio recibe la fecha del borrado para no retirar permisos posteriores.
- **Repetir la misma clave.** No borra nada más y da siempre la misma respuesta. Si se repite mientras se consulta al custodio, espera su resultado hasta 2 s. Si la primera llamada se interrumpió, queda en `false`. Una confirmación posterior se anota en `deletion_log` y no cambia esa respuesta.
- **Repetir el inicio de una auditoría borrada.** Con la misma clave, durante 24 horas, devuelve la operación original y no crea otra auditoría. Ese recibo no guarda texto ni destinatarios.
- **Qué queda.** `deletion_log` guarda durante 30 días el tipo, la solicitud, la fecha y los conteos. El identificador del estudiante solo permanece mientras falte confirmar la retirada de permisos. Los recibos mínimos del borrado y de los inicios duran 24 horas.

**Limpieza cada hora.** El ejecutor de auditorías borra las vencidas, el correo de los destinatarios 30 días después de terminar su acceso y los registros de borrado de más de 30 días. Si un paso falla, se registra y los demás continúan.

**Pendiente de plataforma**

- **Correo verificado (D02).** La credencial no lo trae. `VERIFIED_EMAILS` es el punto de conexión. En modo integrado está vacío: compartir responde 503 y nadie lee como destinatario. Si el servicio de correos falla o tarda más de 1,5 s, el propietario lee sus auditorías, pero cualquier otra responde 503, incluida una propia ya borrada. En local, `tutor-a` tiene `tutor.demo@ucab.edu.ve`.
- **Custodio de Google (D04).** `DOCUMENT_CUSTODIAN` también está vacío en modo integrado: el borrado total devuelve `externalAuthorizationsRevoked: false` y no queda nada por reintentar. El doble local ignora la fecha: tras borrar los datos de `student-a`, su documento de demostración responde 403 hasta reiniciar el servicio.
- **Informe visual.** Falta comprobarlo con las cuentas del estudiante y del tutor, y acordar si se exporta el informe además de la bibliografía.

Pruebas: [shares.db.spec.ts](test/refcheck/shares.db.spec.ts) y [retention.db.spec.ts](test/refcheck/retention.db.spec.ts).

**Revertir.** La versión anterior ignora ambas tablas, pero no limpia los datos vencidos. Para retirar los objetos, detener antes el servicio y eliminar `deletion_log`, `readable_audits` y `audit_shares`, en ese orden. Se pierden las concesiones y los permisos pendientes de retirar.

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

Desde la raíz, `npm run test:contracts -w grupo2-api` prueba [A-03 y A-04](test/contracts/README.md) sin servidores ni credenciales. Para repetir los ensayos con los lectores reales, usar dos copias de confianza del repositorio. La referencia de G3 probada es [3e26e23](https://github.com/Carlos19men/AURA/commit/3e26e236820b2234bb9370bff63fd19e9c3bb5c3) de `api/grupo3`.

1. En la raíz de la copia de G3, aquí `../AURA-G3`, ejecutar `npm ci` y `npm run build -w grupo3-api`. Los comandos de abajo cargan módulos de esa copia.
2. En la raíz de G2 ejecutar `npm ci`, `npm run prisma:generate -w grupo2-api` y `npm run build -w grupo2-api`.
3. Para A-03 y A-04 por HTTP, apuntar `DATABASE_URL` y `G2_TEST_DATABASE_URL` a la misma base desechable terminada en `_test`, con `?schema=grupo2`, sin otros consumidores ni intercambios pendientes. Ejecutar `npm run prisma:deploy -w grupo2-api`. Los ensayos levantan Nest en la interfaz local y usan PostgreSQL. La identidad y el consentimiento se simulan.

### A-03 · RefCheck y VeritasAcademia

```sh
node services/grupo2/test/integration/a03/interop.mjs ../AURA-G3/services/grupo3/dist/veritas/refcheck.js
```

El lector recorre 50 + 1 referencias y conserva un DOI único verificado. Se comprueban discrepancias, duplicados, versión, revocación y el instante exacto en que vence primero el consentimiento, la operación completada o la auditoría. `npm run test:reuse -w grupo2-api` permite probar la reutilización sin G3.

Una segunda auditoría compara ambas exportaciones con el mismo ejemplo y metadatos externos simulados. Díaz precede a Vega en APA 7 y Vega a Díaz en IEEE. RefCheck conserva «Notas inéditas» como `as_written` y enumera el duplicado omitido. VeritasAcademia indica las omisiones y exporta las dos referencias completas. Ver [criterios de reutilización](../../contracts/grupo2/REFCHECK.md#51-reutilización-autorizada-por-veritasacademia-a-03).

### A-04 · Boomerang y ChronoStudy

El primer comando usa datos sintéticos en memoria. El segundo comprueba por HTTP la [cabecera de Boomerang](../../contracts/grupo2/BOOMERANG.md) en las rutas de BM-05. Las propuestas, las confirmaciones de plataforma y el calendario se simulan. Se comprueba el rechazo de disponibilidad parcial y se simula cobertura completa para las demás pruebas. D04 requiere repetirlas con Google Calendar real.

```sh
node services/grupo2/test/integration/a04/interop.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js
node services/grupo2/test/integration/a04/http.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js
```

**Prueba del proveedor.** En el ensayo HTTP el adaptador de G2 compara las versiones al terminar la lectura. Si el lector anterior detecta la misma tutoría en dos listas antes de comparar versiones, puede ofrecer entrada manual. Pasar este ensayo solo acredita el comportamiento con el adaptador.

**Aceptación del lector.** Los dos comandos siguientes exigen que ChronoStudy compare las cabeceras por sí mismo y detenga la lectura en la primera diferencia. En `3e26e23` el lector acepta dos listas vacías con versiones distintas. La prueba estricta detecta ese caso. Repetir ambos comandos tras actualizar el lector y la propagación del conflicto en G3.

```sh
node services/grupo2/test/integration/a04/interop.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js --require-reader
node services/grupo2/test/integration/a04/http.mjs ../AURA-G3/services/grupo3/dist/chronostudy/boomerang-reader.js --require-reader
```

| Caso | Resultado esperado del lector |
| --- | --- |
| Meta de 80 min, ventana de 3 h, clase del minuto 30 al 120 y tutoría del 120 al 180 | 80 min con la propuesta, 30 al confirmar, 30 al agendar y 80 al cancelar. El plan anterior no cambia. |
| Sesiones terminadas, canceladas o solapadas con la clase | No restan tiempo de nuevo. Sin ventanas sugeridas se mantiene el horario personal. |
| Cambia `X-Occupancy-Version` entre páginas de `confirmed` o `scheduled`, incluso vacías | Descartar la lectura y pedir `409 RECONFIRM_TUTORING`. Incluye confirmaciones tardías, cambios de estado y cancelaciones durante la paginación. |
| Cabecera ausente, repetida o inválida, proveedor caído o disponibilidad parcial | `503 MANUAL_ENTRY_AVAILABLE`. Conservar el plan previo. |
| Revocación o vencimiento antes de entregar | `403 TUTORING_ACCESS_DENIED` sin más consultas. |

Comparar la versión solo dentro de una lectura del mismo titular, sin consultas adicionales. Una actualización posterior a la última consulta se comprueba al revalidar la vista previa mediante su sello. El lector solo entrega intervalos, estado y huella. El plan manual de 31 días no consulta Boomerang.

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
| Adaptador de GROBID | Separar los campos de cada referencia en un proceso externo | Aísla una dependencia pesada. Si falta, se usa el intérprete propio | RC-06 |
| Adaptador de OR-Tools | Optimizar rondas con datos seudónimos | Aísla el cálculo y su runtime | BM-06 |

Dependencias externas previstas, todas sin conectar: identidad de plataforma, Google Docs y Calendar, Crossref, OpenAlex y el catálogo de la Biblioteca UCAB. Puerto, esquema de base de datos, imagen de contenedor y coste de despliegue están por acordar con plataforma.

# Backlog SyncAcademia para Linear

**Versión:** 0.1 - 2026-12-11  
**Estado:** propuesta para validar con el equipo de G1.  
**Destino:** proyecto AURA / servicio `g1.syncacademia`.  
**Modalidad:** delegación a desarrolladores humanos.

Este documento está preparado para convertir cada ficha en una issue de Linear.
Los responsables y las fechas son editables. Mientras se asignan los nombres
reales, se usan `Desarrollador A` y `Desarrollador B`.

## Convención para Linear

- **Estados iniciales:** `Backlog`, `En progreso`, `En revisión`, `Bloqueado`, `Hecho`.
- **Prioridades:** `Urgente`, `Alta`, `Media`, `Baja`.
- **Responsables:** reemplazar `Desarrollador A/B` por las cuentas reales.
- **Fechas objetivo:** propuestas editables; no son compromisos de calendario.
- **Proyecto:** `AURA - G1 - SyncAcademia`.
- **Etiquetas:** `syncacademia`, `grupo-1`, `mvp`, `contrato`, `integracion`.

## Alcance de la primera fase

SyncAcademia recibirá referencias autorizadas a horarios PDF, generará un
borrador de carga académica, permitirá que el estudiante lo revise y confirme,
y expondrá agenda, evaluaciones, fechas y recursos universitarios con fuente,
versión y advertencias de cobertura.

El archivo lo recibe inicialmente la plataforma común. SyncAcademia recibe un
`documentId` autorizado y procesa la referencia. La API puede coexistir con
SyncNotes dentro de `grupo1-api`, pero sus módulos, rutas y datos permanecen
separados.

ChronoStudy puede consultar agenda, evaluaciones y recursos mediante HTTP
autorizado. La integración real, los eventos consumidos, los identificadores
académicos compartidos y la autoridad de pertenencias quedan pendientes hasta
la aprobación conjunta con G3.

Quedan fuera de esta fase la sincronización real con Canvas o Secretaría, la
escritura en Google Calendar, OCR avanzado sin corpus aprobado, reservas reales
de espacios y el cálculo de esfuerzo o planificación de ChronoStudy.

## Resumen de tareas

| ID | Tarea | Responsable | Prioridad | Estado | Fecha objetivo | Depende de |
|---|---|---|---|---|---|---|
| SA-01 | Confirmar alcance y fuentes de SyncAcademia | PM + G1 | Alta | Backlog | Editable | — |
| SA-02 | Crear módulo SyncAcademia en `grupo1-api` | Desarrollador A | Alta | Backlog | Editable | SA-01 |
| SA-03 | Definir modelo académico y migraciones | Desarrollador A | Alta | Backlog | Editable | SA-02 |
| SA-04 | Definir recepción de horarios mediante `documentId` | Desarrollador A | Alta | Backlog | Editable | SA-01, SA-02 |
| SA-05 | Validar PDF y metadatos del período | Desarrollador A | Alta | Backlog | Editable | SA-04 |
| SA-06 | Crear trabajo asíncrono de importación | Desarrollador A | Alta | Backlog | Editable | SA-03, SA-05 |
| SA-07 | Extraer clases desde PDF digital | Desarrollador B | Alta | Backlog | Editable | SA-06 |
| SA-08 | Representar ambigüedades y solicitar revisión | Desarrollador B | Alta | Backlog | Editable | SA-07 |
| SA-09 | Confirmar carga personal con versión | Desarrollador A | Alta | Backlog | Editable | SA-08 |
| SA-10 | Consultar agenda y ocurrencias | Desarrollador B | Alta | Backlog | Editable | SA-03, SA-09 |
| SA-11 | Mantener evaluaciones y fechas académicas | Desarrollador A | Alta | Backlog | Editable | SA-03 |
| SA-12 | Consultar evaluaciones con cobertura y fuente | Desarrollador B | Alta | Backlog | Editable | SA-11 |
| SA-13 | Mantener catálogo orientativo de recursos | Desarrollador A | Media | Backlog | Editable | SA-03 |
| SA-14 | Consultar laboratorios y biblioteca | Desarrollador B | Media | Backlog | Editable | SA-13 |
| SA-15 | Aplicar permisos, idempotencia y errores | Desarrollador A | Alta | Backlog | Editable | SA-06, SA-09, SA-11 |
| SA-16 | Publicar eventos académicos versionados | Desarrollador A | Media | Backlog | Editable | SA-09, SA-11, SA-13 |
| SA-17 | Preparar frontera de consulta para ChronoStudy | PM + G1 | Media | Backlog | Editable | SA-10, SA-12, SA-14 |
| SA-18 | Ejecutar recorrido integrado y documentar entrega | Desarrolladores A y B | Alta | Backlog | Editable | SA-10, SA-12, SA-14, SA-15 |

## Fichas para crear como issues

### SA-01 — Confirmar alcance y fuentes de SyncAcademia

**Objetivo:** cerrar qué información académica se procesará en la primera fase.  
**Responsable:** PM + G1. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** horario PDF, carga personal, agenda, evaluaciones, fechas y recursos
orientativos. **No incluye:** Canvas, Secretaría, Calendar ni reservas reales.

**Criterios de aceptación:**

- Se identifica la fuente de cada dato.
- Se distingue información oficial, documento cargado por el estudiante y dato personal.
- Se confirma que horarios y recursos pueden ser parciales o estar desactualizados.
- Se documentan advertencias que verá el estudiante.

**Evidencia:** decisión registrada y contrato actualizado.

### SA-02 — Crear módulo SyncAcademia en `grupo1-api`

**Objetivo:** disponer del módulo académico dentro de la aplicación de G1.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** módulo, rutas `/api/v1/syncacademia`, configuración y salud.  
**No incluye:** lógica de SyncNotes ni frontend.

**Criterios de aceptación:**

- `grupo1-api` arranca con SyncAcademia y SyncNotes separados.
- Las rutas académicas no mezclan datos de apuntes.
- La configuración se recibe por entorno.
- La salud no expone secretos.

**Dependencia:** SA-01. **Evidencia:** arranque local y petición HTTP de salud.

### SA-03 — Definir modelo académico y migraciones

**Objetivo:** persistir cargas, clases, evaluaciones, fechas, recursos y fuentes.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** propietario, período, curso, sección cuando exista, versión,
procedencia, cobertura y advertencias. **No incluye:** tablas de ChronoStudy ni del chat.

**Criterios de aceptación:**

- Las migraciones son repetibles.
- Una carga personal se distingue de una referencia académica compartida.
- Cada dato mantiene fuente y versión.
- Reiniciar el contenedor conserva registros.

**Dependencia:** SA-02. **Evidencia:** migración sobre base vacía y prueba de reinicio.

### SA-04 — Definir recepción de horarios mediante `documentId`

**Objetivo:** obtener horarios desde el almacenamiento autorizado de la plataforma.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** referencia al documento, período, usuario representado y finalidad.  
**No incluye:** carga multipart directa ni descarga de URLs arbitrarias.

**Criterios de aceptación:**

- La API acepta una referencia autorizada a un PDF.
- Rechaza documentos ajenos o sin finalidad válida.
- Conserva el formato y los metadatos recibidos.
- No usa un `studentId` escogido por el modelo.

**Dependencias:** SA-01, SA-02. **Evidencia:** peticiones válidas y rechazadas.

### SA-05 — Validar PDF y metadatos del período

**Objetivo:** impedir importaciones ambiguas o inválidas.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** MIME, tamaño, páginas, período, propietario y formato PDF.  
**No incluye:** OCR avanzado ni certificación de que el documento sea oficial.

**Criterios de aceptación:**

- Un PDF digital válido pasa a procesamiento.
- Un archivo corrupto, protegido o fuera de límite produce un error claro.
- El período faltante genera rechazo o `needs_input` definido por contrato.
- La carga del archivo no se presenta como fuente institucional certificada.

**Dependencia:** SA-04. **Evidencia:** matriz de archivos válidos e inválidos.

### SA-06 — Crear trabajo asíncrono de importación

**Objetivo:** procesar horarios sin bloquear el chat.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** `operationId`, `statusUrl`, `queued`, `processing`, `needs_input`,
`succeeded` y `failed`. **No incluye:** cancelación si el proveedor no puede ejecutarla.

**Criterios de aceptación:**

- La importación devuelve HTTP 202.
- El estado se recupera después de una desconexión.
- Un PDF ambiguo genera revisión explícita.
- Un fallo no aparece como carga confirmada.

**Dependencias:** SA-03, SA-05. **Evidencia:** casos exitoso, ambiguo y fallido.

### SA-07 — Extraer clases desde PDF digital

**Objetivo:** producir un borrador de horario con datos trazables.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** materia, curso, sección si aparece, día, hora, período, aula y docente cuando existan.  
**No incluye:** inventar campos ausentes ni resolver automáticamente conflictos desconocidos.

**Criterios de aceptación:**

- El corpus de prueba produce las clases esperadas.
- Cada campo conserva página o localizador.
- Campos ilegibles aparecen como issues.
- Los horarios conservan zona `America/Caracas` cuando corresponda.

**Dependencia:** SA-06. **Evidencia:** corpus sintético y resultado comparado.

### SA-08 — Representar ambigüedades y solicitar revisión

**Objetivo:** evitar que una extracción incompleta se trate como cierta.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** campos faltantes, conflictos, valores inciertos y `needs_input`.  
**No incluye:** completar datos con inferencias del modelo.

**Criterios de aceptación:**

- Un PDF ambiguo devuelve los campos que requieren revisión.
- El estudiante puede distinguir borrador de carga confirmada.
- No se publica agenda confirmada mientras existan bloqueos obligatorios.

**Dependencia:** SA-07. **Evidencia:** PDF con sección o período ambiguo.

### SA-09 — Confirmar carga personal con versión

**Objetivo:** permitir que el estudiante revise y confirme su horario.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** confirmación explícita, correcciones del borrador, `expectedVersion` e idempotencia.  
**No incluye:** modificar el horario personal de otro usuario.

**Criterios de aceptación:**

- La confirmación crea una sola carga personal.
- Repetirla no duplica clases.
- Una versión antigua produce conflicto sin sobrescribir datos nuevos.
- Una nueva carga del período informa cómo sustituye la anterior.

**Dependencias:** SA-08. **Evidencia:** confirmación, reintento y conflicto de versión.

### SA-10 — Consultar agenda y ocurrencias

**Objetivo:** devolver clases y fechas aplicables a un intervalo.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** período, intervalo, ocurrencias concretas, orden, cobertura y advertencias.  
**No incluye:** esfuerzo, disponibilidad total ni planificación de estudio.

**Criterios de aceptación:**

- Un intervalo válido devuelve ocurrencias ordenadas.
- Un intervalo sin eventos devuelve resultado vacío válido.
- La respuesta distingue datos parciales de ausencia de datos.
- No se filtran cargas o evaluaciones de otro usuario.

**Dependencia:** SA-03, SA-09. **Evidencia:** consultas con eventos, sin eventos y cobertura parcial.

### SA-11 — Mantener evaluaciones y fechas académicas

**Objetivo:** registrar referencias académicas con fuente y versión.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** evaluación, fecha, curso, sección cuando exista, período, fuente y vigencia.  
**No incluye:** afirmar que una carga manual es certificación institucional.

**Criterios de aceptación:**

- Solo un administrador autorizado puede mantener referencias compartidas.
- Una actualización requiere la versión esperada.
- La respuesta conserva fuente, vigencia y campos faltantes.
- Una fuente no verificada se muestra con advertencia.

**Dependencia:** SA-03. **Evidencia:** alta, actualización autorizada y acceso denegado.

### SA-12 — Consultar evaluaciones con cobertura y fuente

**Objetivo:** permitir consultas seguras de evaluaciones.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** filtros por período, curso, sección y rango de fechas; fuente y cobertura.  
**No incluye:** reconstruir evaluaciones desde Canvas sin contrato o acceso aprobado.

**Criterios de aceptación:**

- El usuario solo ve evaluaciones aplicables a su contexto autorizado.
- La respuesta distingue ausencia de evaluación de fuente no disponible.
- La información parcial incluye advertencias y campos faltantes.

**Dependencia:** SA-11. **Evidencia:** consultas autorizadas y rechazadas.

### SA-13 — Mantener catálogo orientativo de recursos

**Objetivo:** registrar laboratorios y biblioteca con horarios y capacidades conocidas.  
**Responsable:** Desarrollador A. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** recurso, campus, capacidad, franja habilitada, fuente y vigencia.  
**No incluye:** reservas, ocupación en tiempo real ni garantía de disponibilidad.

**Criterios de aceptación:**

- Solo un administrador autorizado puede actualizar el catálogo.
- Cada recurso conserva fuente y vigencia.
- Se marca que la información requiere confirmación presencial cuando aplique.
- Una referencia vencida no se muestra como disponibilidad garantizada.

**Dependencia:** SA-03. **Evidencia:** alta, actualización y recurso vencido.

### SA-14 — Consultar laboratorios y biblioteca

**Objetivo:** entregar recursos filtrados como orientación académica.  
**Responsable:** Desarrollador B. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** filtros, paginación, fuente, vigencia y advertencias.  
**No incluye:** reservar un laboratorio o asegurar una plaza disponible.

**Criterios de aceptación:**

- Los filtros combinados tienen semántica definida.
- La respuesta devuelve `items`, `nextCursor` y `hasMore` cuando corresponda.
- Se indica que la disponibilidad no contempla actividades extraordinarias desconocidas.
- Los resultados vencidos o incompletos se advierten.

**Dependencia:** SA-13. **Evidencia:** consulta paginada y caso de fuente vencida.

### SA-15 — Aplicar permisos, idempotencia y errores

**Objetivo:** proteger operaciones personales y administrativas.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** contexto verificable, scopes, confirmaciones, claves idempotentes,
errores estructurados y retención. **No incluye:** implementar el login del chat.

**Criterios de aceptación:**

- Cada operación valida actor, servicio y recurso.
- No se acepta un identificador de estudiante elegido por el modelo.
- Reintentar una escritura no duplica efectos.
- Los errores distinguen autenticación, permiso, conflicto, validación y dependencia caída.

**Dependencias:** SA-06, SA-09, SA-11. **Evidencia:** matriz de permisos y reintentos.

### SA-16 — Publicar eventos académicos versionados

**Objetivo:** avisar cambios que ChronoStudy pueda consultar posteriormente.  
**Responsable:** Desarrollador A. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** carga actualizada, evaluación actualizada, recurso actualizado y
calendario actualizado con `eventId`, recurso, versión y correlación.  
**No incluye:** configurar consumidores de G3 ni transportar PDFs, listas o tokens.

**Criterios de aceptación:**

- Los eventos se emiten después de persistir el cambio.
- Un consumidor puede detectar duplicados.
- El mensaje contiene referencia y versión, no información privada innecesaria.
- El transporte y bindings se mantienen detrás del contrato AsyncAPI.

**Dependencia:** SA-09, SA-11, SA-13. **Pendiente:** broker y acuerdo con plataforma/G3.

### SA-17 — Preparar frontera de consulta para ChronoStudy

**Objetivo:** dejar documentado qué datos puede consultar G3.  
**Responsable:** PM + G1. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** operaciones de lectura, permisos, campos mínimos, versiones,
identificadores académicos y eventos candidatos.  
**No incluye:** calcular esfuerzo, crear planes o modificar fuentes de G1.

**Criterios de aceptación:**

- G1 queda identificado como propietario de horarios, evaluaciones y recursos.
- G3 consulta por HTTP autorizado y no accede a la base de G1.
- Los campos pendientes aparecen explícitamente.
- La integración no se marca como verificada antes de la revisión de G3.

**Dependencias:** SA-10, SA-12, SA-14. **Evidencia:** documento de frontera revisado por G1 y G3.

### SA-18 — Ejecutar recorrido integrado y documentar entrega

**Objetivo:** demostrar la primera fase de SyncAcademia.  
**Responsable:** Desarrolladores A y B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Criterios de aceptación:**

- Un PDF válido genera un borrador de horario.
- Un PDF ambiguo solicita revisión.
- Una carga confirmada aparece en la agenda sin duplicados.
- Una evaluación y un recurso se consultan con fuente y advertencias.
- Otro usuario no puede consultar datos personales.
- Reiniciar el contenedor conserva la información.
- Se documenta qué sigue simulado o pendiente de G3.

**Dependencias:** SA-10, SA-12, SA-14, SA-15. **Evidencia:** demostración reproducible con datos sintéticos.

## Distribución sugerida

### Desarrollador A: base, escritura y gobierno de datos

SA-02, SA-03, SA-04, SA-05, SA-06, SA-09, SA-11, SA-13, SA-15 y SA-16.

### Desarrollador B: extracción y consultas

SA-07, SA-08, SA-10, SA-12 y SA-14.

### Trabajo conjunto y coordinación

SA-01, SA-17 y SA-18 requieren decisiones del PM y revisión de ambos
desarrolladores. No conviene asignar SA-17 como integración real hasta que G3
entregue su contrato de ChronoStudy.

## Decisiones pendientes antes de iniciar

- Nombres reales de los dos desarrolladores.
- Fechas objetivo y orden de trabajo acordado.
- Corpus de horarios PDF de prueba.
- Catálogo inicial de materias y períodos.
- Límites finales de archivo y retención.
- Forma de confirmar la carga personal.
- Proveedor de pertenencias académicas.
- Mecanismo común de identidad y delegación.
- Broker y bindings de eventos.
- Contrato final de ChronoStudy.

Estas decisiones no bloquean el módulo, la persistencia, la extracción local ni
las consultas privadas. Sí bloquean la integración real con G3, la publicación
de eventos consumidos por ChronoStudy y cualquier afirmación de sincronización
institucional.

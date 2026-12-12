# Backlog SyncNotes para Linear

**Versión:** 0.1 - 2026-12-11  
**Estado:** propuesta para validar con el equipo de G1.  
**Destino:** proyecto AURA / servicio `g1.syncnotes`.  
**Modalidad:** delegación a desarrolladores humanos.

Este documento está preparado para convertir cada ficha en una issue de Linear.
Los responsables y las fechas son editables. No se inventan nombres ni fechas
reales: mientras se asignan, se usan `Desarrollador A` y `Desarrollador B`.

## Convención para Linear

- **Estados iniciales:** `Backlog`, `En progreso`, `En revisión`, `Bloqueado`, `Hecho`.
- **Prioridades:** `Urgente`, `Alta`, `Media`, `Baja`.
- **Responsables:** reemplazar `Desarrollador A/B` por las cuentas reales.
- **Fechas objetivo:** son propuestas editables y no representan compromisos.
- **Proyecto:** `AURA - G1 - SyncNotes`.
- **Etiquetas:** `syncnotes`, `grupo-1`, `mvp`, `contrato`, `integracion`.

## Alcance de la primera fase

SyncNotes incorporará archivos PDF y Excel como material académico privado,
extraerá contenido consultable, conservará sus fuentes y responderá preguntas
con citas o con una declaración explícita de evidencia insuficiente.

El archivo lo recibe inicialmente la plataforma común. SyncNotes recibe un
`documentId` autorizado y procesa la referencia. La API de G1 puede coexistir
en un mismo contenedor con SyncAcademia, pero los módulos, rutas y datos deben
mantenerse separados.

Quedan fuera de esta fase la publicación en Google Docs o Notion, la
transcripción de audio, la compartición real por curso/sección/grupo y la
integración definitiva con ChronoStudy. Esas capacidades necesitan decisiones
de permisos, conectores o contratos posteriores.

## Resumen de tareas

| ID | Tarea | Responsable | Prioridad | Estado | Fecha objetivo | Depende de |
|---|---|---|---|---|---|---|
| SN-01 | Confirmar alcance y decisiones de SyncNotes | PM + G1 | Alta | Backlog | Editable | — |
| SN-02 | Crear módulo SyncNotes en `grupo1-api` | Desarrollador A | Alta | Backlog | Editable | SN-01 |
| SN-03 | Definir modelo de datos y migraciones | Desarrollador A | Alta | Backlog | Editable | SN-02 |
| SN-04 | Definir recepción de PDF y Excel mediante `documentId` | Desarrollador A | Alta | Backlog | Editable | SN-01, SN-02 |
| SN-05 | Validar archivos y metadatos de incorporación | Desarrollador A | Alta | Backlog | Editable | SN-04 |
| SN-06 | Procesar incorporación como trabajo asíncrono | Desarrollador A | Alta | Backlog | Editable | SN-03, SN-05 |
| SN-07 | Extraer contenido de PDF | Desarrollador B | Alta | Backlog | Editable | SN-06 |
| SN-08 | Extraer contenido de Excel | Desarrollador B | Alta | Backlog | Editable | SN-06 |
| SN-09 | Normalizar contenido y crear fragmentos | Desarrollador B | Alta | Backlog | Editable | SN-07, SN-08 |
| SN-10 | Mantener material privado y permisos básicos | Desarrollador A | Alta | Backlog | Editable | SN-03, SN-05 |
| SN-11 | Consultar materiales con filtros y paginación | Desarrollador B | Alta | Backlog | Editable | SN-09, SN-10 |
| SN-12 | Consultar contenido autorizado | Desarrollador B | Alta | Backlog | Editable | SN-11 |
| SN-13 | Responder consultas con citas | Desarrollador B | Alta | Backlog | Editable | SN-12 |
| SN-14 | Declarar insuficiencia de evidencia | Desarrollador B | Alta | Backlog | Editable | SN-13 |
| SN-15 | Retirar material y revocar accesos | Desarrollador A | Media | Backlog | Editable | SN-10, SN-12 |
| SN-16 | Aplicar idempotencia, errores y retención | Desarrollador A | Alta | Backlog | Editable | SN-06, SN-15 |
| SN-17 | Publicar eventos de SyncNotes | Desarrollador A | Media | Backlog | Editable | SN-06, SN-15 |
| SN-18 | Integrar SyncNotes con el chat mediante contrato | PM + G1 | Alta | Backlog | Editable | SN-13, SN-16 |
| SN-19 | Ejecutar recorrido integrado PDF y Excel | Desarrolladores A y B | Alta | Backlog | Editable | SN-08, SN-14, SN-18 |
| SN-20 | Documentar arranque, límites y entrega | Desarrolladores A y B | Media | Backlog | Editable | SN-19 |

## Fichas para crear como issues

### SN-01 — Confirmar alcance y decisiones de SyncNotes

**Objetivo:** dejar cerradas las decisiones mínimas antes de implementar.  
**Responsable:** PM + G1. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** confirmar PDF y Excel, metadatos obligatorios, límites iniciales,
material privado, paginación, citas y recorrido mínimo.  
**No incluye:** publicar en servicios externos ni definir la lógica de SyncAcademia.

**Criterios de aceptación:**

- PDF y Excel aparecen como formatos del primer alcance.
- Se define qué archivos son material de SyncNotes y cuáles corresponden a SyncAcademia.
- Se aprueba que la plataforma entregue `documentId` y SyncNotes no reciba URLs arbitrarias.
- Se registran responsables y preguntas pendientes.

**Evidencia:** decisión escrita y contrato actualizado.

### SN-02 — Crear módulo SyncNotes en `grupo1-api`

**Objetivo:** disponer del módulo aislado dentro de la aplicación de G1.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** módulo, rutas base `/api/v1/syncnotes`, configuración y endpoint de salud.  
**No incluye:** lógica de extracción ni interfaz web.

**Criterios de aceptación:**

- `grupo1-api` arranca con SyncAcademia y SyncNotes separados lógicamente.
- Las rutas de ambos servicios no se mezclan.
- La configuración se recibe por entorno.
- El endpoint de salud no expone secretos.

**Dependencia:** SN-01. **Evidencia:** arranque local y petición HTTP de salud.

### SN-03 — Definir modelo de datos y migraciones

**Objetivo:** persistir materiales, versiones, fragmentos, trabajos y permisos.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** material, propietario, fuente, versión, estado, fragmento, audiencia,
operación y referencias de retención.  
**No incluye:** tablas de SyncAcademia ni tablas del chat.

**Criterios de aceptación:**

- Las migraciones son repetibles.
- Un material pertenece a un propietario identificable.
- Los fragmentos conservan el material y la versión de origen.
- Las relaciones permiten negar acceso a otro usuario.

**Dependencia:** SN-02. **Evidencia:** migración sobre base vacía y reinicio conservando registros.

### SN-04 — Definir recepción de PDF y Excel mediante `documentId`

**Objetivo:** conectar SyncNotes con el almacenamiento de la plataforma.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** `documentId`, finalidad, usuario representado, materia, período y fuente.  
**No incluye:** carga multipart directa desde SyncNotes.

**Criterios de aceptación:**

- La API acepta una referencia autorizada a PDF o Excel.
- No descarga URLs arbitrarias propuestas por el modelo.
- Rechaza un documento ajeno o sin finalidad válida.
- Conserva el tipo de archivo y sus metadatos.

**Dependencias:** SN-01, SN-02. **Evidencia:** peticiones válidas y rechazadas con ejemplos sintéticos.

### SN-05 — Validar archivos y metadatos de incorporación

**Objetivo:** impedir que el procesamiento comience con entradas inválidas.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** extensión, MIME, tamaño, hojas de Excel, materia, período y propietario.  
**No incluye:** interpretar automáticamente una materia sin datos suficientes.

**Criterios de aceptación:**

- PDF y `.xlsx` o `.xls` válidos pasan a procesamiento.
- Archivos corruptos, protegidos o fuera del límite producen un error claro.
- Macros y fórmulas no se ejecutan.
- Los metadatos faltantes generan rechazo o `needs_input` según lo definido.

**Dependencia:** SN-04. **Evidencia:** matriz de archivos válidos e inválidos.

### SN-06 — Procesar incorporación como trabajo asíncrono

**Objetivo:** procesar archivos sin bloquear la conversación.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** `operationId`, `statusUrl`, estados `queued`, `processing`, `succeeded` y `failed`.  
**No incluye:** eventos del broker como única forma de consultar el resultado.

**Criterios de aceptación:**

- La incorporación devuelve HTTP 202.
- El estado se puede consultar después de una desconexión.
- Un fallo no aparece como `succeeded`.
- El resultado conserva referencias al material creado.

**Dependencias:** SN-03, SN-05. **Evidencia:** recorrido con procesamiento exitoso y fallido.

### SN-07 — Extraer contenido de PDF

**Objetivo:** convertir un PDF académico válido en contenido estructurado.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** texto, páginas, títulos y localizadores disponibles.  
**No incluye:** OCR avanzado si no fue ratificado ni afirmar exactitud para documentos ilegibles.

**Criterios de aceptación:**

- El texto extraído conserva página o localizador.
- Un PDF sin texto suficiente se marca como ambiguo o requiere revisión.
- El resultado no pierde la referencia al material original.

**Dependencia:** SN-06. **Evidencia:** corpus sintético con resultado esperado.

### SN-08 — Extraer contenido de Excel

**Objetivo:** incorporar hojas de cálculo como material consultable.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** `.xlsx` y `.xls`, hojas, filas, columnas, valores y localizadores de celda.  
**No incluye:** ejecución de macros, fórmulas peligrosas o inferencias académicas no respaldadas.

**Criterios de aceptación:**

- Se conservan nombre de hoja y rango de origen.
- Las celdas vacías no generan contenido falso.
- Las fórmulas se tratan según la política acordada y no se ejecutan macros.
- El material queda asociado a su materia y período cuando fueron proporcionados.

**Dependencia:** SN-06. **Evidencia:** libro sintético con varias hojas y rangos verificables.

### SN-09 — Normalizar contenido y crear fragmentos

**Objetivo:** preparar bloques consultables con trazabilidad.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** fragmentos, tipo de contenido, idioma, localizador y versión.  
**No incluye:** respuestas generadas por el modelo.

**Criterios de aceptación:**

- Cada fragmento apunta a material, versión y ubicación.
- Código, fórmulas y texto conservan su tipo cuando sea posible.
- La nueva versión no sobrescribe silenciosamente una versión anterior.

**Dependencias:** SN-07, SN-08. **Evidencia:** consulta de fragmentos y revisión de localizadores.

### SN-10 — Mantener material privado y permisos básicos

**Objetivo:** garantizar que la incorporación no publique contenido automáticamente.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** propietario, audiencia privada, autorización por recurso y control de acceso.  
**No incluye:** pertenencias reales de curso, sección o grupo.

**Criterios de aceptación:**

- Todo material nuevo queda privado.
- Otro usuario no puede listar, consultar ni preguntar por el material.
- Conocer un `materialId` no concede acceso.
- Los permisos se verifican en cada operación relevante.

**Dependencias:** SN-03, SN-05. **Evidencia:** prueba con dos usuarios sintéticos.

### SN-11 — Consultar materiales con filtros y paginación

**Objetivo:** listar material visible sin enviar resultados ilimitados al chat.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** filtros combinables, `limit`, `nextCursor`, `hasMore`, orden estable y autorización.  
**No incluye:** que el usuario gestione cursores directamente.

**Criterios de aceptación:**

- La respuesta devuelve `items`, `nextCursor` y `hasMore`.
- El cursor conserva los filtros originales y no permite cambiar de usuario.
- El límite máximo evita respuestas excesivas.
- Una segunda página no duplica elementos de la primera.

**Dependencias:** SN-09, SN-10. **Evidencia:** listado de más de una página y consulta del chat con primera página.

### SN-12 — Consultar contenido autorizado

**Objetivo:** entregar bloques de material que el usuario puede leer.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** metadatos, bloques y localizadores con verificación de acceso.  
**No incluye:** acceso global por identificador ni republicación.

**Criterios de aceptación:**

- Ficha y contenido aplican el mismo permiso.
- La respuesta conserva fuente, versión y ubicación.
- Un material retirado no aparece como consultable.

**Dependencia:** SN-11. **Evidencia:** acceso permitido, acceso denegado y material retirado.

### SN-13 — Responder consultas con citas

**Objetivo:** responder preguntas usando fragmentos autorizados.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** pregunta, selección de evidencia, respuesta y citas verificables.  
**No incluye:** una segunda respuesta generada por el chat ignorando la salida de SyncNotes.

**Criterios de aceptación:**

- Cada respuesta `answered` incluye al menos una cita.
- Cada cita identifica material, fragmento, versión y ubicación.
- El sistema distingue falta de evidencia de una falla técnica.
- No se incluyen fragmentos que el usuario no puede consultar.

**Dependencia:** SN-12. **Evidencia:** preguntas con respuesta y citas verificables.

### SN-14 — Declarar insuficiencia de evidencia

**Objetivo:** evitar respuestas inventadas cuando el material no respalda la pregunta.  
**Responsable:** Desarrollador B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** estado `insufficient_evidence`, limitaciones y citas vacías o parciales.  
**No incluye:** completar la respuesta con conocimiento no presente en el material.

**Criterios de aceptación:**

- Una pregunta sin respaldo devuelve insuficiencia explícita.
- Una fuente caída no se presenta como respuesta completa.
- El chat puede explicar qué información falta.

**Dependencia:** SN-13. **Evidencia:** caso sin evidencia y caso con fuente no disponible.

### SN-15 — Retirar material y revocar accesos

**Objetivo:** detener el acceso a material que el propietario retira.  
**Responsable:** Desarrollador A. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** retirada lógica, bloqueo de nuevas consultas y referencias a productos afectados.  
**No incluye:** borrar copias externas que G1 no controla.

**Criterios de aceptación:**

- El retiro requiere autorización del propietario o administrador válido.
- Las consultas nuevas son rechazadas inmediatamente.
- Un reintento no restaura el acceso.
- La política de purga queda registrada.

**Dependencias:** SN-10, SN-12. **Evidencia:** retiro y consulta posterior con dos usuarios.

### SN-16 — Aplicar idempotencia, errores y retención

**Objetivo:** hacer seguro el procesamiento ante reintentos y fallos.  
**Responsable:** Desarrollador A. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** `Idempotency-Key`, errores estructurados, conflictos de versión y limpieza de temporales.  
**No incluye:** declarar disponibilidad o precisión no medidas.

**Criterios de aceptación:**

- Repetir una incorporación con la misma clave no duplica material.
- Una misma clave con contenido distinto genera conflicto.
- Los errores distinguen validación, permisos, conflicto y dependencia caída.
- Los temporales vencidos se limpian sin borrar material activo.

**Dependencias:** SN-06, SN-15. **Evidencia:** reintentos, conflictos y limpieza controlada.

### SN-17 — Publicar eventos de SyncNotes

**Objetivo:** informar cambios de dominio que otros servicios puedan necesitar.  
**Responsable:** Desarrollador A. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** eventos de material indexado, audiencia actualizada y material retirado,
con `eventId`, versión y referencia.  
**No incluye:** configurar todavía consumidores de G3 ni enviar contenido completo.

**Criterios de aceptación:**

- Los eventos no contienen documentos, tokens ni contenido privado innecesario.
- Un consumidor puede detectar duplicados por `eventId`.
- El evento identifica productor, recurso, versión y correlación.
- El transporte queda detrás del contrato AsyncAPI vigente.

**Dependencias:** SN-06, SN-15. **Pendiente:** broker y bindings de plataforma.

### SN-18 — Integrar SyncNotes con el chat mediante contrato

**Objetivo:** permitir que el chat invoque incorporación, estado y consultas autorizadas.  
**Responsable:** PM + G1. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** catálogo de operaciones, argumentos, resultados, errores y paginación para el agente.  
**No incluye:** MCP ni llamadas del modelo a URLs arbitrarias.

**Criterios de aceptación:**

- Solo se registran operaciones aprobadas del contrato.
- El chat puede iniciar un trabajo y consultar su estado.
- El chat puede consumir la primera página y pedir más cuando corresponda.
- La respuesta de SyncNotes conserva citas y estados de insuficiencia.

**Dependencias:** SN-13, SN-16. **Evidencia:** recorrido HTTP desde un cliente del chat.

### SN-19 — Ejecutar recorrido integrado PDF y Excel

**Objetivo:** demostrar la primera fase completa con ambos formatos.  
**Responsable:** Desarrolladores A y B. **Prioridad:** Alta. **Estado:** Backlog. **Fecha:** Editable.

**Criterios de aceptación:**

- Un PDF válido se incorpora, procesa y consulta con citas.
- Un Excel válido conserva hoja y localizador de celda.
- Material inválido produce un error comprensible.
- Otro usuario no puede acceder al contenido.
- Un reintento no duplica el material.
- Una consulta sin respaldo se abstiene.

**Dependencias:** SN-08, SN-14, SN-18. **Evidencia:** demostración reproducible con datos sintéticos.

### SN-20 — Documentar arranque, límites y entrega

**Objetivo:** permitir que el equipo ejecute y revise SyncNotes.  
**Responsable:** Desarrolladores A y B. **Prioridad:** Media. **Estado:** Backlog. **Fecha:** Editable.

**Incluye:** arranque Docker, variables, endpoint de salud, formatos, límites,
errores, ejemplos, capacidades pendientes y relación con el contrato.  
**No incluye:** documentación de ChronoStudy o de otros grupos.

**Criterios de aceptación:**

- Un integrante puede arrancar el módulo siguiendo la guía.
- El README del servicio identifica sus rutas y dependencias.
- Se diferencian capacidades implementadas, simuladas y reservadas.
- La evidencia del recorrido SN-19 queda registrada.

**Dependencia:** SN-19. **Evidencia:** guía revisada y demostración local.

## Decisiones pendientes antes de iniciar

- Nombres reales de los dos desarrolladores.
- Fecha de inicio y fechas objetivo de cada tarea.
- Límites finales de PDF y Excel.
- Biblioteca de extracción que elegirá el equipo.
- Política para valores calculados y fórmulas de Excel.
- Estrategia de búsqueda y generación de respuestas con citas.
- Motor de persistencia y esquema interno de G1.
- Broker y bindings de eventos.
- Forma final de identidad y autorización de la plataforma.

Estas decisiones no bloquean la preparación del módulo, las migraciones ni la
validación de archivos. Sí bloquean la integración real con el chat y la
publicación de eventos cuando no exista un acuerdo común.

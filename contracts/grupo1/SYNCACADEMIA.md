# Ficha de proveedor: g1.syncacademia

**Versión:** 0.1.3 - interfaz declarada de G1, Canvas diferido, no implementada.  
**Marco:** [contrato común](../../CONTRATO_MARCO_INTEGRACION_V0_1.md). **Resumen:** [respuesta G1](../../RESPUESTA_CONTRATO_GRUPO_1.md).

## 1. Identificación

| Campo | Respuesta del proveedor |
| --- | --- |
| Servicio y nombre | g1.syncacademia - SyncAcademia. |
| Equipo | Grupo 1. Responsable técnico, suplente y responsables de módulo: por asignar en la PR. |
| Estado | Interfaz declarada. No integrable ni verificada: depende de identidad, recepción de archivos y acuerdos de consumidores. |
| Finalidad | Convertir horarios y referencias conocidas en contexto académico consultable, preservando fuente y versión. |
| Base relativa | /api/v1/syncacademia. Host y puerto se configuran por entorno; valores de integración por asignar. |
| OpenAPI | [syncacademia.openapi.json](syncacademia.openapi.json), OpenAPI 3.1.1. |
| Eventos | [grupo1.asyncapi.json](grupo1.asyncapi.json), modelo lógico AsyncAPI 3.0.0. Transporte/bindings pendientes. |

## 2. Oferta y límites

Se propone importar horarios PDF, aceptar PDF escaneados mediante OCR, confirmar carga personal, consultar clases/evaluaciones y fechas académicas, consultar recursos orientativos y mantener referencias mediante administración. La sincronización con Canvas se conserva como integración futura condicionada a autorización institucional; no es una dependencia prioritaria del MVP. Las referencias de evaluación y calendario se cargan estructuradas con respaldo documental.

G1 mantiene carga personal, referencias, versiones, procedencia y resultados de extracción. El estudiante confirma su carga; el administrador corrige referencias. Una corrección personal no actualiza la fuente de otros estudiantes. La política avanzada de excepciones personales frente a nuevas importaciones queda reservada: confirmar una nueva carga sustituye la carga personal anterior del mismo período, con aviso y confirmación.

G3 puede consumir agenda/evaluaciones bajo identidad delegada verificada. El cálculo de disponibilidad total, esfuerzo y plan pertenece a ChronoStudy y requiere su contrato. G1 no implementa esa lógica ni presume conocer eventos personales externos que no fueron vinculados o ingresados.

### Coordinación pendiente con G3 / ChronoStudy

G1 es propietario de horarios, evaluaciones y recursos académicos que mantiene.
ChronoStudy los consulta mediante HTTP autorizado; no accede a la base de G1 ni
modifica sus registros. Los eventos `syncacademia.*.actualizada.v1` solo avisan
que cambió una versión y contienen referencias, no PDFs, listas de estudiantes
ni tokens. G3 vuelve a consultar el recurso vigente y aplica sus propias reglas
de esfuerzo y planificación. La autoridad de pertenencias, los identificadores
académicos compartidos, los campos mínimos de planificación y los bindings del
broker quedan pendientes de acuerdo con G3 y plataforma. Hasta entonces, las
operaciones de G1 pueden probarse con datos sintéticos o dobles etiquetados.

Secretaría, Google Calendar, Canvas y extracción de planes se conservan como ampliaciones condicionadas a acceso y contratos específicos. Canvas requiere OAuth, permisos y endpoints disponibles en la instancia institucional, por lo que queda fuera de la ruta prioritaria del MVP. La carga PDF y los datos semilla administrados por G1 son la fuente inicial. No hay reservas reales de laboratorio/biblioteca. Las excepciones desconocidas quedan fuera de cobertura y se avisa al estudiante.

## 3. Operaciones declaradas

Los esquemas, parámetros, ejemplos y errores están en OpenAPI. La tabla añade semántica y efectos. Todos los valores numéricos de esta ficha son propuestas por ratificar.

| operationId | Método/ruta relativa | Resultado y modalidad | Permiso / confirmación |
| --- | --- | --- | --- |
| syncacademia_importar_horario | POST /importaciones/horario | 202 con operación; extrae borrador privado desde documentId PDF y periodId. | syncacademia:write / not_required para procesamiento privado solicitado. |
| syncacademia_consultar_operacion | GET /operaciones/{operationId} | Estado propio/autorizado, referencias a resultados o error. | syncacademia:read / not_required; seguimiento interno, no herramienta general. |
| syncacademia_consultar_extraccion | GET /importaciones/{importId} | ImportDraft con clases e issues por campo. | syncacademia:read / not_required. |
| syncacademia_confirmar_horario | POST /importaciones/{importId}/confirmacion | AcademicLoad confirmada; expectedVersion evita sobrescritura. Puede corregir campos del borrador. | syncacademia:write / explicit. |
| syncacademia_consultar_agenda | GET /agenda | Ocurrencias de clases, evaluaciones y fechas aplicables al intervalo/período. | syncacademia:read / not_required. |
| syncacademia_consultar_evaluacion | GET /evaluaciones/{evaluationId} | Evaluación autorizada, versión, fuente y datos faltantes. | syncacademia:read / not_required. |
| syncacademia_consultar_recursos | GET /recursos | Página filtrada de espacios, capacidades y franjas habilitadas de referencia. | syncacademia:read / not_required. |
| syncacademia_mantener_referencia | PUT /referencias/{referenceId} | Registro administrativo de recurso/evaluación/fecha académica. expectedVersion=0 crea, otro valor actualiza una versión existente. | syncacademia:admin / explicit; no se expone al agente estudiantil. |
| syncacademia_upload_laboratory_availability | POST /laboratory-availability | Carga XLSX (campo `file`, máx. 2 MB, máx. 2000 filas) con bloques ocupados de laboratorios; calcula franjas libres (07:00-21:00) y excepciones fechadas. | syncacademia:admin / not_required; no se expone al agente estudiantil. |

### Formato XLSX de disponibilidad de laboratorios

La primera fila contiene encabezados en español (insensibles a mayúsculas y acentos):

| Columna | Obligatoria | Descripción / valores permitidos |
| --- | --- | --- |
| `laboratorio` | Sí | Nombre del laboratorio (texto no vacío). |
| `sede` | Sí | Sede o campus (texto no vacío). |
| `dia` | Sí | Día de la semana: `lunes`..`sabado`. |
| `desde` | Sí | Hora de inicio en formato `HH:mm` (`desde < hasta`). |
| `hasta` | Sí | Hora de fin en formato `HH:mm`. |
| `motivo` | Sí | `clase`, `mantenimiento` o `reserva`. |
| `fecha` | No | Fecha puntual `YYYY-MM-DD` para excepciones (se almacena en `knownExceptions`). |

### Condiciones y datos

- Identidad personal derivada del contexto verificado. El servicio solicitante también se autentica; el modelo no envía studentId para seleccionar una cuenta.
- El PDF debe pertenecer al actor o tener autorización explícita para el procesamiento solicitado. Metadatos y asignación de período se validan antes de aceptar.
- subjectId y courseOfferingId se resuelven con el catálogo común cuando exista. Si falta subjectId en la extracción, se solicita resolución antes de confirmar. courseOfferingId puede ser null; en ese caso no se infiere sección ni se habilita acceso compartido.
- Horario confirmado conserva día ISO 1-7, hora local, zona America/Caracas, inicio/fin de período, modalidad y aula/docente cuando se conozcan. Aula o docente ausentes no se inventan.
- startLocalTime debe ser anterior a endLocalTime y startsOn no posterior a endsOn. Horarios nocturnos que crucen medianoche requieren división/revisión en esta versión.
- /agenda exige periodId, from y to con offset y from<to; intervalo máximo propuesto 31 días. Devuelve ocurrencias concretas, no exige que el consumidor interprete recurrencias. Incluye eventos que se solapan con [from,to); se ordenan por inicio. La proyección tiene un tope propuesto de 1000 elementos: se rechaza el intervalo demasiado amplio en vez de truncarlo silenciosamente.
- Las evaluaciones compartidas solo se muestran con pertenencia verificada a la sección/período o permiso administrativo específico. Si esa verificación no está disponible, no se filtran datos ajenos. La carga personal puede seguir consultándose como resultado parcial.
- /recursos filtra kind, campus y capability combinados con AND. Las listas usan limit 1-100, default 20 y cursor opaco. El catálogo de capacidades se ratifica, sin inferir compatibilidad de hardware no documentado.
- requiresOnSiteConfirmation siempre es true. Franjas sin clases no equivalen a franjas habilitadas. Fuente fuera de vigencia no se recomienda como disponibilidad actual; puede indicarse su existencia con advertencia. Revisión de más de 30 días genera aviso de actualización pendiente (umbral propuesto).
- Para referencias, el administrador proporciona documento fuente y datos; reviewedAt/reviewer se registran a partir de la acción real, no se confía en el texto del cliente como prueba. No puede elegir validationScope=institutional_document sin respaldo verificable.
- La versión y autor de referencia se conservan. Cambiar una evaluación o recurso exige expectedVersion actual; las versiones nuevas del recurso se asignan en servidor, no se aceptan como autoacreditación del cliente.

### Resultados, errores y límites

Éxito usa data/meta del marco. Una agenda sin clases en un intervalo válido es 200 vacío; ausencia de datos para responder una pregunta académica se marca en missingFields/partial. Fuente no vinculada y fuente caída son advertencias distintas. No se convierte una caída en cancelación o borrado de agenda.

Errores comunes: 401 sin identidad; 403 sin permiso; 404 referencia no visible/no existente según política común; 409 versión/clave de idempotencia en conflicto; 413 límite de archivo; 415 formato; 422 intervalo o dato inválido; 429 límite; 503 dependencia no disponible; 504 plazo agotado. Solo 429/503/504 son candidatos a reintento controlado; reintentar una escritura exige la misma clave y verificar si ya produjo resultado.

Presupuestos propuestos: consultas/confirmación/administración 3000 ms; aceptación de importación 2000 ms; extracción 120 s. Una espera de interacción humana no cuenta como cómputo: needs_input vence en 24 h si no se confirma. Los tiempos no están medidos todavía.

Todas las escrituras incluyen Idempotency-Key. La confirmación y administración incluyen X-Confirmation-Id verificable por el mecanismo común, pendiente de implementación. Adjuntar el documento para extraerlo no publica la carga automáticamente.

## 4. Archivos y conservación

Propuesta aprobada para el MVP: PDF de hasta 20 MiB y 100 páginas; sin contraseña; texto u OCR. Archivo ilegible/corrupto devuelve error de procesamiento, no una carga vacía válida. Canvas queda reservado para una fase posterior y se implementará mediante un adaptador cuando exista autorización institucional.

G1 accede por documentId con permiso acotado; no recibe una URL arbitraria ni credenciales en el mensaje del chat. Copias temporales del original: purga en 24 h después de estado terminal; extracción pendiente: hasta su vencimiento de 24 h; estado/resultados de operación: 7 días; carga confirmada: hasta fin de período +30 días; referencias activas: durante su vigencia. Son propuestas de retención, requieren acuerdo con almacenamiento común y política del proyecto.

## 5. Trabajo asíncrono

Flujo: queued -> processing -> needs_input, con borrador e issues. Confirmación válida -> succeeded y referencia a la carga. Un fallo puede pasar a failed desde los estados no terminales. El vencimiento de needs_input genera failed con código INPUT_EXPIRED. No se ofrece cancelación en esta versión.

202 devuelve operationId/status/statusUrl. GET de la operación permite recuperar progreso tras desconexión del chat y enlaces a borrador/carga. Solo el propietario o delegación autorizada accede. No se confunden operationId del trabajo y operationId estático de OpenAPI.

## 6. Mensajes

| Tipo publicado | Momento y recurso | Consumidores propuestos |
| --- | --- | --- |
| syncacademia.carga.actualizada.v1 | Después de confirmar/persistir una carga; resourceId=loadId. | G3 y plataforma, con autorización del estudiante. |
| syncacademia.evaluacion.actualizada.v1 | Después de actualizar referencia de evaluación; resourceId=evaluationId. | G3 y plataforma, según ámbito aplicable. |
| syncacademia.recurso.actualizado.v1 | Después de actualizar ficha de espacio; resourceId=resourceId de la ficha. | G3 y otros consumidores acordados. |
| syncacademia.calendario.actualizado.v1 | Después de actualizar fecha académica; resourceId=academicDateId. | G3/plataforma cuando corresponda. |

Sobre y ejemplos en AsyncAPI. Mensajes pequeños con referencia/versiones; no incluyen PDF, listas de alumnos o tokens. Los cambios de referencia pueden ser comunes a una sección; se filtran consumidores autorizados, no se publican en un canal universal abierto.

Transporte y bindings pendientes. Propuesta de recuperación: conservar registro de publicación/eventos 7 días, reintentos de entrega hasta 24 h con control de duplicados por eventId. Tras agotamiento se registra fallo y reconciliación; plazo y mecanismo requieren acuerdo de plataforma. Un consumidor fuera de ventana reconstruye estado mediante API; suscriptores no aplican versiones antiguas sobre nuevas. Actualización y registro de evento deben ser recuperables para no perder cambios entre persistencia y publicación.

## 7. Exposición al agente

Las operaciones marcadas x-agent.exposed=true en OpenAPI pueden proponerse como herramientas; plataforma decide su registro. Seguimiento de trabajos y administración son internos. El estudiante puede decir «este es mi horario», «¿qué evaluaciones tengo?» o «¿qué laboratorio podría usar?». El agente solicita período/archivo/intervalo faltante y conserva la advertencia de disponibilidad.

No se envía el historial completo a G1. Se invoca una operación con argumentos estructurados. El modelo no acredita documentos oficiales, elige identidades ajenas ni confirma acciones por sí mismo.

## 8. Evidencia y aprobación

Ejemplos sintéticos están en cada operación de OpenAPI. El verificador documental comprueba esquemas y referencias; no demuestra OCR, identidad o servidores reales.

| Caso de aceptación propuesto | Resultado esperado al existir implementación |
| --- | --- |
| PDF conocido con dos clases | Borrador coherente; tras confirmación, agenda materializa ocurrencias sin duplicados. |
| PDF ambiguo o sin subjectId | needs_input con campos por revisar; no carga confirmada falsa. |
| Confirmar mismo contenido/clave dos veces | Una única carga y mismo resultado. |
| expectedVersion antigua | 409 sin sobrescribir. |
| Consultar otra cuenta o evaluación no autorizada | Denegación sin filtrar contenido. |
| Referencia expirada | No se afirma disponibilidad actual; se explica limitación. |
| Fuente externa caída | Último estado válido conservado y cobertura indicada. |

Antes de aprobar: responsable/suplente, URL y mecanismo de identidad, almacenamiento documental, catálogo académico y pertenencias, límites/retención y acuerdos G1-G3. RNF-07/08 y los conectores externos conservan condiciones específicas pendientes según respuesta general.

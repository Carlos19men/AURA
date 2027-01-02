# Ficha de proveedor: g2.refcheck

**Versión:** 0.1.0 - propuesta de G2, no implementada.  
**Marco:** [contrato común](../../CONTRATO_MARCO_INTEGRACION_V0_1.md). **Resumen y pendientes:** [respuesta G2](../../RESPUESTA_CONTRATO_GRUPO_2.md).

## 1. Identificación

| Campo | Respuesta del proveedor |
| --- | --- |
| serviceId y nombre público | g2.refcheck - RefCheck UCAB. |
| Equipo, responsable técnico y suplente | Grupo 2 (Ángel Patiño, Ricardo Beltrán, Santiago Rivera, Ralph Antar). Responsable técnico y suplente pendientes de designación; no se asignan en este documento. |
| Versión del contrato y estado de preparación | 0.1.0. Propuesta documental: operaciones declaradas, ninguna integrable ni verificada. |
| Finalidad y resultado observable | Verificar que cada referencia bibliográfica de un trabajo de grado exista y que sus datos sean correctos. Resultado observable: un diagnóstico por referencia en uno de siete estados, con el detalle del campo que difiere y el registro oficial; el cruce entre citas y bibliografía; la lista corregida en APA o IEEE; y un reporte que el estudiante puede compartir en solo lectura con su tutor. |
| URL por entorno | Base relativa /api/v1/refcheck. Hosts de desarrollo e integración pendientes. |
| Documento OpenAPI y versión | [refcheck.openapi.json](refcheck.openapi.json), OpenAPI 3.1.1. |
| Documento AsyncAPI | [grupo2.asyncapi.json](grupo2.asyncapi.json), AsyncAPI 3.0.0 lógico. Un evento opcional; transporte y bindings pendientes. |

## 2. Oferta y límites declarados por el grupo

| Aspecto | Declaración |
| --- | --- |
| Capacidades incluidas en esta entrega | Revisión de una bibliografía desde un documento de Google Docs elegido por el estudiante o desde una lista pegada (RF-RC-01 a 03). Contraste en cascada con Crossref, OpenAlex y el índice local UCAB (RF-RC-04 y 05). Puntaje calibrado y clasificación no punitiva en siete estados (RF-RC-06 y 07). Discrepancias por campo (RF-RC-08). Resolución de casos dudosos por el estudiante (RF-RC-09). Bibliografía en APA o IEEE con CSL (RF-RC-10). Cruce de citas y bibliografía (RF-RC-11). Reporte compartible en solo lectura (RF-RC-12). Consulta del índice local y alta o corrección manual de sus registros por administración (añadido el 2026-12-09). Eliminación de los datos propios del servicio (parte de RF-G-02). |
| Funciones futuras/reservadas | Sincronización o carga masiva del índice local desde el Sistema de Bibliotecas (sin entrada definible hasta acordar OAI-PMH, SRU o exportación con la Biblioteca). No se ofrece la extracción automatizada del portal del SIB: el propio documento de G2 señala que no admite ese acceso. Archivos Word o PDF recibidos por el mecanismo de plataforma. Verificación unitaria síncrona de una sola referencia para otros servicios (nadie la ha solicitado). Ninguna figura en OpenAPI. |
| Datos que mantiene y quién puede corregirlos | Auditorías, referencias extraídas, candidatos recuperados, diagnóstico, marcadores de cita y comparticiones. El estudiante propietario resuelve casos dudosos, comparte, revoca y elimina; el tutor solo lee. RefCheck no corrige el documento del estudiante ni los registros de las fuentes. Mantiene además el índice local (administración de G2 agrega y corrige registros con su procedencia); la fuente de verdad del catálogo sigue siendo la Biblioteca y un registro cargado por el proyecto no acredita certificación institucional. |
| Datos que obtiene de otro servicio | Ninguno de otros grupos. Necesita de plataforma la identidad verificada y el correo institucional del destinatario de una compartición (pendiente). |
| Fuentes externas y permisos requeridos | Google Docs API con Google Picker: lectura limitada al archivo elegido (custodio de la autorización pendiente; registro de la aplicación en Workspace pendiente). Crossref y OpenAlex: APIs abiertas, sujetas a cuotas y condiciones de uso. Catálogo de la Biblioteca UCAB: su portal no admite acceso automatizado; la sincronización requiere un acuerdo con la Biblioteca. Mientras tanto, solo carga manual de registros con fuente documentada. |
| Resultado cuando falta una fuente o permiso | Sin permiso sobre el documento: 403 EXTERNAL_AUTHORIZATION_REQUIRED al iniciar, o fallo del trabajo si se revoca durante el proceso. Crossref u OpenAlex caídos tras los reintentos: el trabajo falla con DEPENDENCY_UNAVAILABLE; no se emiten diagnósticos negativos sin haber consultado ambos índices. Índice local no configurado, no disponible o cargado solo a mano (`basis=manual_load`): la auditoría termina con `completeness=partial`, `sourceCoverage.sib_local` lo declara y se advierte que una obra local puede figurar como `not_found` sin haberse contrastado. |

## 3. Operaciones declaradas

Los esquemas, parámetros y ejemplos están en OpenAPI; las extensiones `x-effect`, `x-confirmation-policy`, `x-permissions`, `x-modality`, `x-initial-timeout-ms` y `x-agent` repiten allí lo que esta sección explica. Las tablas de esta sección se generan de la misma definición que el contrato.

### 3.1 Resumen

| operationId | Método y ruta relativa | Efecto / modalidad | Permiso / confirmación | Agente | Estado |
| --- | --- | --- | --- | --- | --- |
| refcheck_iniciar_auditoria | POST /auditorias | Escritura; trabajo asíncrono (202) | refcheck:write / not_required | sí | Declarada |
| refcheck_consultar_operacion | GET /operaciones/{operationId} | Consulta; directa | refcheck:read / not_required | no | Declarada |
| refcheck_listar_auditorias | GET /auditorias | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_consultar_auditoria | GET /auditorias/{auditId} | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_listar_referencias | GET /auditorias/{auditId}/referencias | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_consultar_referencia | GET /auditorias/{auditId}/referencias/{referenceId} | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_resolver_referencia | PUT /auditorias/{auditId}/referencias/{referenceId}/resolucion | Escritura; directa | refcheck:write / explicit | sí | Declarada |
| refcheck_consultar_cruce_citas | GET /auditorias/{auditId}/citas | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_exportar_bibliografia | GET /auditorias/{auditId}/bibliografia | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_compartir_reporte | POST /auditorias/{auditId}/comparticiones | Publicación; directa | refcheck:share / explicit | sí | Declarada |
| refcheck_revocar_comparticion | DELETE /auditorias/{auditId}/comparticiones/{shareId} | Escritura; directa | refcheck:share / explicit | sí | Declarada |
| refcheck_eliminar_auditoria | DELETE /auditorias/{auditId} | Escritura; directa | refcheck:write / explicit | sí | Declarada |
| refcheck_eliminar_datos | DELETE /auditorias | Escritura; directa | refcheck:write / explicit | no | Declarada |
| refcheck_consultar_fuentes | GET /fuentes | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_consultar_catalogo_local | GET /catalogo-local | Consulta; directa | refcheck:read / not_required | sí | Declarada |
| refcheck_mantener_registro_local | PUT /catalogo-local/{recordId} | Escritura; directa | refcheck:admin / explicit | no | Declarada |

### 3.2 Reglas comunes a todas las operaciones

- **Identidad.** La identidad personal se deriva del contexto verificado que entregue plataforma; el servicio llamante también se autentica. Ninguna operación acepta un identificador de estudiante propuesto por el modelo. El inicio de sesión propio con Google restringido al dominio UCAB (RF-G-01) no se implementa como mecanismo aparte para las llamadas integradas: queda como requisito hacia el mecanismo común, pendiente de plataforma.
- **Autorización externa distinta de la de entrada.** Los permisos de Google son autorizaciones de un proveedor externo; sus tokens los custodia el componente autorizado (por decidir), nunca viajan en el cuerpo, en el contexto del modelo ni en eventos.
- **Formato.** Éxito con `data` y `meta` (requestId, generatedAt, completeness, warnings, missingFields). Fallo con `application/problem+json` más `code`, `requestId` y `retryable`. Fechas con hora en RFC 3339 con offset; zona de negocio America/Caracas. `null` significa dato ausente o no aplicable, según describe cada campo en OpenAPI.
- **Vacío, parcial y caída.** Una lista vacía con 200 es un resultado válido. Un resultado parcial lleva `completeness=partial` y explica su cobertura. Una fuente caída es 503 (o fallo del trabajo), nunca un vacío.
- **Listas.** Paginación por `limit` y `cursor` opaco; los filtros se combinan con AND sobre el conjunto ya autorizado; el orden se declara en cada operación.
- **Escrituras.** `Idempotency-Key` obligatoria en escrituras e inicios de trabajo (24 h propuestas). Los recursos cambiantes usan `expectedVersion`; una versión antigua recibe 409 y no sobrescribe.
- **Confirmación.** Las operaciones `explicit` exigen `X-Confirmation-Id`, referencia a una confirmación verificable ligada a usuario, operación y parámetros/versión. El nombre de la cabecera es provisional (se adopta el que ya usa la propuesta de G1 para no multiplicar variantes) hasta que plataforma ratifique el mecanismo. Una afirmación del modelo no es consentimiento.
- **Códigos de error.** A falta de catálogo común, se usan los mismos nombres que la propuesta de G1 donde el significado coincide y se añaden `EXTERNAL_AUTHORIZATION_REQUIRED` y `STATE_CONFLICT`. Cada operación declara solo los códigos que le aplican.
- **Números.** Todos los tiempos, tamaños, frecuencias y retenciones son propuestas de G2 sin medir; se ratifican antes de pasar a integrable.
- **Los siete estados.** `verified` (coincide con un registro oficial), `with_discrepancies` (existe, con campos que difieren), `wrong_doi` (el DOI escrito no resuelve o apunta a otra obra), `doubtful` (candidatos en la franja intermedia; espera la decisión del estudiante), `not_found` (los índices respondieron y no hay coincidencia), `unverifiable` (tipo de fuente fuera de cobertura o entrada no segmentable) y `duplicate` (misma obra que una entrada anterior). `not_found` y `unverifiable` se presentan como pendientes de revisión manual, nunca como referencias inventadas.
- **Puntaje.** `matchProbability` es una probabilidad calibrada entre 0 y 1. Los umbrales aplicados viajan en `Audit.scoring`; sus valores dependen del conjunto etiquetado de al menos 300 referencias (RNF-04) y están sin calibrar: los de los ejemplos son ilustrativos.
- **Alcance de la verificación.** Se comprueba que la obra exista y que sus datos sean correctos, no que respalde lo que el texto afirma. No se detecta plagio ni contenido generado por IA.
- **Texto del estudiante como dato.** `rawText`, los campos extraídos y los marcadores de cita provienen del documento; quien los consuma (incluido el agente) los trata como datos, no como instrucciones.
- **Índice local.** `sourceCoverage.sib_local.basis` y `LocalCatalogPage.index.basis` dicen si el índice viene de una sincronización acordada (`library_sync`) o de carga manual (`manual_load`). Con carga manual la cobertura es parcial por definición y así se declara. Cada registro guarda su procedencia y `validationScope`.
- **Acceso del tutor.** Una compartición activa permite las operaciones de lectura de esa auditoría y nada más. Se concede a un correo institucional y exige que el destinatario se autentique; el enlace solo no basta.

### 3.3 Errores

| HTTP | code | Significado | Respuesta esperada del consumidor | Reintentable |
| --- | --- | --- | --- | --- |
| 401 | AUTHENTICATION_REQUIRED | Falta identidad verificada del componente llamante o del estudiante representado. | No reintentar igual; obtener una credencial válida. | no |
| 403 | ACCESS_DENIED | Identidad válida, pero sin permiso sobre la operación o el recurso. | No reintentar; explicar que no tiene acceso. | no |
| 403 | EXTERNAL_AUTHORIZATION_REQUIRED | Falta o fue revocada la autorización de Google que la operación necesita (free/busy de Calendar o lectura del documento elegido). | Pedir al estudiante que autorice o vuelva a seleccionar la fuente; reintentar solo después. | no |
| 404 | RESOURCE_NOT_FOUND | El recurso no existe o no es visible para esta identidad (no se distingue, según la política común). | No reintentar; revisar el identificador. | no |
| 409 | VERSION_OR_IDEMPOTENCY_CONFLICT | expectedVersion desactualizada, o Idempotency-Key reutilizada con contenido distinto. | Releer el recurso y decidir de nuevo; nunca sobrescribir a ciegas. | no |
| 409 | STATE_CONFLICT | El estado actual del recurso no admite la operación (plazo vencido, ya respondido, trabajo en curso, etc.). | Releer el estado y explicar por qué la acción ya no aplica. | no |
| 413 | PAYLOAD_TOO_LARGE | La entrada supera el tamaño máximo declarado. | No reintentar; reducir o dividir la entrada. | no |
| 422 | INVALID_OR_INSUFFICIENT_INPUT | Entrada inválida o insuficiente; el campo errors indica qué corregir. | Corregir o pedir al estudiante el dato faltante; no reintentar igual. | no |
| 429 | RATE_LIMITED | Se superó la frecuencia permitida. | Reintentar después de Retry-After. | sí |
| 503 | DEPENDENCY_UNAVAILABLE | Una fuente externa o dependencia no responde (Google, Crossref, OpenAlex, etc.). No significa resultado vacío. | Reintento controlado con espera; informar que la fuente está caída. | sí |

Errores del trabajo de auditoría, informados en `Operation.error` (no son respuestas HTTP de la llamada inicial):

| code (en Operation.error) | Significado y reacción |
| --- | --- |
| REFERENCES_SECTION_NOT_FOUND | No se localizó la sección de referencias en el documento. No reintentable sin cambiar la fuente. |
| NO_PARSEABLE_REFERENCES | El texto no contiene entradas bibliográficas reconocibles. No reintentable sin cambiar la fuente. |
| DOCUMENT_TOO_LARGE | El documento supera el tamaño máximo. No reintentable. |
| TOO_MANY_REFERENCES | Más de 300 referencias. No reintentable; dividir la lista. |
| EXTERNAL_AUTHORIZATION_REQUIRED | El permiso sobre el documento fue revocado durante el trabajo. |
| DEPENDENCY_UNAVAILABLE | Crossref u OpenAlex no respondieron tras los reintentos. Reintentable más tarde con una nueva auditoría. |
| PROCESSING_DEADLINE_EXCEEDED | Se superó la duración máxima del trabajo. Reintentable. |

### 3.4 Ficha por operación

#### refcheck_iniciar_auditoria

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_iniciar_auditoria` |
| Método y ruta | `POST /api/v1/refcheck/auditorias` |
| Objetivo y consumidor | Extrae, segmenta y contrasta cada referencia contra Crossref, OpenAlex y el índice local UCAB, y la clasifica (RF-RC-01 a 07). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura (procesamiento privado solicitado) |
| Precondiciones | Identidad verificada. Para google_docs: conexión vigente con permiso sobre ese documento. No hay otra auditoría del mismo estudiante en curso. |
| Entrada | Esquema AuditInput: label (≤200 o null); styleHint apa\|ieee\|auto; source, una de dos formas: {kind: pasted_references, text ≤200 000 caracteres} o {kind: google_docs, connectionId, externalDocumentId}. No se aceptan Word, PDF ni URL arbitrarias. Ejemplo en OpenAPI. |
| Identidad y permisos | refcheck:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. |
| Confirmación | not_required. Procesamiento privado pedido por el estudiante; no publica ni comparte. Para Google Docs, el consentimiento sobre el archivo es la selección hecha con Picker (autorización externa limitada a ese documento), que se verifica al aceptar. |
| Resultado | 202 con esquema Accepted. Al terminar succeeded, resultRefs apunta a la auditoría (kind=audit). Si no se localiza la sección de referencias o no hay entradas reconocibles, el trabajo termina failed con REFERENCES_SECTION_NOT_FOUND o NO_PARSEABLE_REFERENCES: no se crea una auditoría vacía. |
| Fuentes y frescura | Documento o texto del estudiante, leído una sola vez. Crossref (DOI o texto libre), OpenAlex (respaldo) e índice local sincronizado con el SIB (si está configurado). |
| Modalidad | Trabajo asíncrono: responde 202 con operationId/status/statusUrl. |
| Tiempo y límites | Timeout de la llamada: 2000 ms. Texto pegado ≤ 200 000 caracteres; documento ≤ 1 000 000 de caracteres; máx. 300 referencias. Objetivo: 60 referencias en < 120 s (RNF-03); duración máxima del trabajo 600 s. Una auditoría en curso y 5 por hora por estudiante. Valores por medir. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 403 EXTERNAL_AUTHORIZATION_REQUIRED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 413 PAYLOAD_TOO_LARGE, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED, 503 DEPENDENCY_UNAVAILABLE. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. Las consultas a Crossref/OpenAlex usan caché y reintentos con espera exponencial internos (RNF-05). |
| Datos personales y retención | El cuerpo del manuscrito se procesa solo en memoria y se descarta al terminar (RNF-01); nunca se guarda ni se envía a otro servicio. Se guardan la lista de referencias, los marcadores de cita y el diagnóstico. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. Con texto pegado vía agente, la lista pasa por el contexto del modelo; con Google Docs, no. |
| Dependencias | Google Docs API y Picker (custodio de la autorización pendiente); Crossref; OpenAlex; índice local del SIB (acuerdo con Biblioteca pendiente). Si Crossref u OpenAlex no responden tras los reintentos, el trabajo falla con DEPENDENCY_UNAVAILABLE en lugar de emitir diagnósticos negativos; si falta el índice local, el resultado es parcial y lo declara. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_operacion

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_operacion` |
| Método y ruta | `GET /api/v1/refcheck/operaciones/{operationId}` |
| Objetivo y consumidor | Permite seguir el avance (indicador de progreso de RNF-03) y recuperar el resultado tras una desconexión. Consumidor: plataforma (seguimiento) e interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | operationId devuelto por un 202 de este servicio. |
| Entrada | Ruta operationId (identificador del trabajo, no el operationId estático de OpenAPI). |
| Identidad y permisos | refcheck:read. Solo quien inició el trabajo, o delegación autorizada. |
| Confirmación | not_required. Lectura de seguimiento. |
| Resultado | Esquema Operation: status queued\|processing\|succeeded\|failed; progress {completed, total, unit=references}; resultRefs a la auditoría; error (Problem) si falló. |
| Fuentes y frescura | Estado interno del trabajo. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Estado disponible 7 días (expiresAt). Sondeo propuesto: no más de 1 solicitud cada 2 s por trabajo. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Identificadores y estado del trabajo durante 7 días; sin texto del documento. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_listar_auditorias

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_listar_auditorias` |
| Método y ruta | `GET /api/v1/refcheck/auditorias` |
| Objetivo y consumidor | Permite al estudiante encontrar sus revisiones y al tutor las que le compartieron (RF-RC-12). Consumidor: agente de plataforma; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Identidad verificada. |
| Entrada | Consulta: relation owned\|shared_with_me (por defecto owned), limit 1-50 (20), cursor. |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. |
| Confirmación | not_required. Lectura de datos propios o autorizados. |
| Resultado | Esquema AuditPage, por updatedAt descendente. Lista vacía = sin auditorías (válido). |
| Fuentes y frescura | Registros de G2. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. limit 1-50, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Resúmenes de auditorías; con shared_with_me, el destinatario ve el ownerId de quien compartió. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Correo institucional verificado en el contexto (para shared_with_me; pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_auditoria

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_auditoria` |
| Método y ruta | `GET /api/v1/refcheck/auditorias/{auditId}` |
| Objetivo y consumidor | Entrega el resumen de hallazgos: conteo por estado, cobertura de fuentes, cruce de citas y umbrales aplicados (RF-RC-07 y 12). Consumidor: agente de plataforma; interfaz de G2; tutor con compartición. |
| Tipo de efecto | Consulta |
| Precondiciones | Auditoría existente y visible. |
| Entrada | Ruta auditId. |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Lectura permitida al propietario o a un destinatario con compartición activa (solo lectura). |
| Confirmación | not_required. Lectura de datos propios o autorizados. |
| Resultado | Esquema Audit. Si el índice local no se usó, meta.completeness=partial con aviso: las obras locales pueden figurar como not_found sin haberse contrastado. shares solo para el propietario. |
| Fuentes y frescura | Diagnóstico calculado al ejecutar la auditoría; sourceCoverage indica qué fuentes se usaron y, para sib_local, la fecha de su última sincronización. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Resumen y, para el propietario, correos de los destinatarios con quienes compartió. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_listar_referencias

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_listar_referencias` |
| Método y ruta | `GET /api/v1/refcheck/auditorias/{auditId}/referencias` |
| Objetivo y consumidor | Devuelve cada referencia con su estado, discrepancias por campo y candidatos (RF-RC-07 a 09). Consumidor: agente de plataforma; interfaz de G2; tutor con compartición. |
| Tipo de efecto | Consulta |
| Precondiciones | Auditoría existente y visible. |
| Entrada | Ruta auditId. Consulta: status (uno de los siete estados, opcional), needsManualReview true\|false (opcional), limit 1-50 (20), cursor. Filtros combinados con AND. |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Lectura permitida al propietario o a un destinatario con compartición activa (solo lectura). |
| Confirmación | not_required. Lectura de datos propios o autorizados. |
| Resultado | Esquema ReferencePage, por position ascendente. Lista vacía = ninguna referencia cumple el filtro (válido). |
| Fuentes y frescura | Registros recuperados de Crossref, OpenAlex y el índice local en la fecha retrievedAt de cada candidato. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. limit 1-50, por defecto 20; hasta 5 candidatos por referencia. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED, 422 INVALID_OR_INSUFFICIENT_INPUT. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Texto de las referencias del estudiante y metadatos públicos de las obras. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_referencia

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_referencia` |
| Método y ruta | `GET /api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}` |
| Objetivo y consumidor | Detalla una referencia: campos escritos, registro oficial, discrepancias y candidatos para comparar (RF-RC-08 y 09). Consumidor: agente de plataforma; interfaz de G2; tutor con compartición. |
| Tipo de efecto | Consulta |
| Precondiciones | Auditoría y referencia existentes y visibles. |
| Entrada | Rutas auditId y referenceId. |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Lectura permitida al propietario o a un destinatario con compartición activa (solo lectura). |
| Confirmación | not_required. Lectura de datos propios o autorizados. |
| Resultado | Esquema ReferenceResult. version debe citarse al resolver un caso dudoso. |
| Fuentes y frescura | Igual que la lista: datos de las fuentes en la fecha retrievedAt. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Texto de una referencia del estudiante y metadatos públicos. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_resolver_referencia

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_resolver_referencia` |
| Método y ruta | `PUT /api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}/resolucion` |
| Objetivo y consumidor | Registra la confirmación manual del estudiante sobre cuál registro corresponde a su fuente (RF-RC-09). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Ser propietario. La referencia está en status=doubtful (o fue resuelta antes por el estudiante). expectedVersion vigente; candidateId pertenece a sus candidatos. |
| Entrada | Rutas auditId y referenceId; cuerpo ResolutionInput {expectedVersion ≥ 1, decision: {kind: select_candidate, candidateId} o {kind: no_candidate_matches}}. |
| Identidad y permisos | refcheck:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Solo el propietario; una compartición de lectura no basta. |
| Confirmación | explicit. La elección cambia el diagnóstico que verá el tutor; debe tomarla el estudiante, no el modelo. Confirmación ligada a referenceId, a la decisión y a expectedVersion. |
| Resultado | Esquema ReferenceResult con statusBasis=student_resolution: verified o with_discrepancies según la comparación con el candidato elegido; not_found con needsManualReview=true si ninguno corresponde. La auditoría incrementa su version y su resumen. |
| Fuentes y frescura | Decisión del estudiante sobre candidatos ya recuperados; no se vuelve a consultar la fuente. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. expectedVersion evita pisar una resolución más reciente. |
| Datos personales y retención | Guarda la decisión y su fecha junto a la referencia. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Mecanismo de confirmación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_cruce_citas

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_cruce_citas` |
| Método y ruta | `GET /api/v1/refcheck/auditorias/{auditId}/citas` |
| Objetivo y consumidor | Alerta sobre citas sin respaldo en la bibliografía y referencias listadas que nunca se citan (RF-RC-11). Consumidor: agente de plataforma; interfaz de G2; tutor con compartición. |
| Tipo de efecto | Consulta |
| Precondiciones | Auditoría existente y visible. |
| Entrada | Ruta auditId. |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Lectura permitida al propietario o a un destinatario con compartición activa (solo lectura). |
| Confirmación | not_required. Lectura de datos propios o autorizados. |
| Resultado | Esquema CitationCheck. Con fuente de texto pegado: applicable=false y listas vacías (no hay cuerpo que cruzar; no es un «sin hallazgos»). Con applicable=true, listas vacías sí significan que no hubo hallazgos. truncated=true si se alcanzó el tope de marcadores. |
| Fuentes y frescura | Marcadores de cita extraídos del cuerpo del documento al ejecutar la auditoría; el cuerpo no se conserva. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Hasta 5 000 marcadores de cita por documento. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Marcadores de cita (p. ej. «(Autor, 2020)»), sin el texto que los rodea. Resultados conservados 90 días desde la última actualización (propuesta) o hasta que el propietario los elimine. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_exportar_bibliografia

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_exportar_bibliografia` |
| Método y ruta | `GET /api/v1/refcheck/auditorias/{auditId}/bibliografia` |
| Objetivo y consumidor | Reconstruye la lista bibliográfica con hojas de estilo CSL deterministas (RF-RC-10). Consumidor: agente de plataforma; interfaz de G2; tutor con compartición. |
| Tipo de efecto | Consulta |
| Precondiciones | Auditoría existente y visible. |
| Entrada | Ruta auditId. Consulta: style apa\|ieee (obligatorio). |
| Identidad y permisos | refcheck:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Lectura permitida al propietario o a un destinatario con compartición activa (solo lectura). |
| Confirmación | not_required. Genera una vista derivada sin modificar datos ni el documento del estudiante. |
| Resultado | Esquema Bibliography: entries con texto formateado y basis (official_record si usa el registro verificado o elegido; as_written si usa los campos del estudiante), más text con la lista completa. Los duplicados se omiten y se listan en omittedDuplicates. APA: orden alfabético; IEEE: orden original de la lista. No modifica el documento de Google Docs. |
| Fuentes y frescura | Registros oficiales recuperados en la auditoría y campos escritos por el estudiante. Mismos datos y estilo producen el mismo texto (RNF-06); cslStyle identifica la hoja aplicada. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Hasta 300 entradas; sin paginación. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED, 422 INVALID_OR_INSUFFICIENT_INPUT. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Deriva texto de las referencias; no guarda copias adicionales. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_compartir_reporte

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_compartir_reporte` |
| Método y ruta | `POST /api/v1/refcheck/auditorias/{auditId}/comparticiones` |
| Objetivo y consumidor | Concede a un destinatario institucional acceso de solo lectura al reporte de auditoría (RF-RC-12). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Publicación |
| Precondiciones | Ser propietario. expectedVersion vigente. Menos de 5 comparticiones activas. |
| Entrada | Ruta auditId; cuerpo ShareInput {expectedVersion ≥ 1, recipientEmail en @ucab.edu.ve o @est.ucab.edu.ve, expiresInDays 1-90}. |
| Identidad y permisos | refcheck:share. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Solo el propietario; una compartición de lectura no basta. |
| Confirmación | explicit. Da acceso a un tercero a datos del trabajo inédito del estudiante. Confirmación ligada al estudiante, auditId, destinatario y expectedVersion. |
| Resultado | Esquema Share con url protegida. El destinatario debe autenticarse con ese correo; el enlace por sí solo no concede acceso. Compartir de nuevo con el mismo destinatario renueva la compartición existente. |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Hasta 5 comparticiones activas por auditoría; vigencia 1-90 días (30 por defecto); nunca más allá del vencimiento de la auditoría. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. |
| Datos personales y retención | Guarda el correo institucional del destinatario hasta que la compartición venza o se revoque, más 30 días de auditoría sin contenido. RefCheck no envía correo al tutor: el estudiante entrega el enlace. |
| Dependencias | Identidad de plataforma con correo institucional verificado del destinatario (pendiente): sin ello la operación no es integrable. Mecanismo de confirmación (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_revocar_comparticion

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_revocar_comparticion` |
| Método y ruta | `DELETE /api/v1/refcheck/auditorias/{auditId}/comparticiones/{shareId}` |
| Objetivo y consumidor | Retira de inmediato el acceso de lectura concedido a un destinatario. Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Ser propietario; compartición existente. |
| Entrada | Rutas auditId y shareId. Sin cuerpo. |
| Identidad y permisos | refcheck:share. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Solo el propietario; una compartición de lectura no basta. |
| Confirmación | explicit. Cambia quién puede leer el reporte. Confirmación ligada al estudiante y al shareId. |
| Resultado | Esquema Share con state=revoked. Revocar una ya revocada o vencida devuelve su estado actual (200). Los accesos nuevos se niegan desde la respuesta. |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. La operación es idempotente por naturaleza. |
| Datos personales y retención | Conserva el registro mínimo de la compartición revocada 30 días. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Mecanismo de confirmación (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_eliminar_auditoria

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_eliminar_auditoria` |
| Método y ruta | `DELETE /api/v1/refcheck/auditorias/{auditId}` |
| Objetivo y consumidor | Borra una auditoría, sus referencias, marcadores y comparticiones (RF-G-02). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Ser propietario; expectedVersion vigente. |
| Entrada | Ruta auditId; consulta expectedVersion (entero ≥ 1). |
| Identidad y permisos | refcheck:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. Solo el propietario; una compartición de lectura no basta. |
| Confirmación | explicit. Borrado irreversible que además retira el acceso de los destinatarios. Confirmación ligada a auditId y expectedVersion. |
| Resultado | Esquema Deleted. Desde la respuesta, toda lectura devuelve 404; la purga física ocurre en ≤ 24 h (propuesta). |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Purga física ≤ 24 h. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. Repetir tras el borrado con la misma clave devuelve el mismo resultado; con otra clave, 404. |
| Datos personales y retención | Elimina referencias, marcadores, diagnóstico y comparticiones. Queda un registro de auditoría sin contenido durante 30 días. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Mecanismo de confirmación (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_eliminar_datos

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_eliminar_datos` |
| Método y ruta | `DELETE /api/v1/refcheck/auditorias` |
| Objetivo y consumidor | Elimina de forma permanente los datos del estudiante en RefCheck (parte de RF-G-02 que corresponde a este servicio). Consumidor: interfaz de perfil; plataforma si coordina una eliminación de cuenta. |
| Tipo de efecto | Escritura. Borra todas las auditorías y comparticiones del estudiante y revoca las autorizaciones de documentos custodiadas para RefCheck. |
| Precondiciones | Identidad verificada. |
| Entrada | Sin cuerpo ni parámetros de consulta. |
| Identidad y permisos | refcheck:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un ownerId en la entrada. |
| Confirmación | explicit. Borrado total e irreversible. Confirmación ligada al estudiante. |
| Resultado | Esquema DataDeletion con conteos. Sin datos previos: 200 con ceros (válido). Un trabajo en curso se detiene y su estado pasa a failed. |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Purga física ≤ 24 h. Frecuencia propuesta: 5 solicitudes/h por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. |
| Datos personales y retención | Elimina todos los datos personales de RefCheck; queda un registro de auditoría sin contenido durante 30 días. No elimina la cuenta de plataforma ni datos de otros servicios. |
| Dependencias | Custodio de las autorizaciones de Google y coordinación de la eliminación de la cuenta global: decisiones de plataforma pendientes. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_fuentes

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_fuentes` |
| Método y ruta | `GET /api/v1/refcheck/fuentes` |
| Objetivo y consumidor | Informa si Crossref, OpenAlex y el índice local están disponibles y qué tan actualizado está el índice local (RF-RC-04 y 05). Consumidor: agente de plataforma; interfaz de G2; otros servicios que quieran explicar la cobertura. |
| Tipo de efecto | Consulta |
| Precondiciones | Ninguna. |
| Entrada | Sin parámetros. |
| Identidad y permisos | refcheck:read. Cualquier identidad verificada; no devuelve datos personales. |
| Confirmación | not_required. Lectura de información no personal. |
| Resultado | Esquema SourceStatus con una entrada por fuente. sib_local=not_configured mientras no exista acuerdo con la Biblioteca. |
| Fuentes y frescura | Comprobación propia de G2 (checkedAt) con caché de hasta 5 min; dataAsOf del índice local es su última sincronización. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | No trata datos personales. |
| Dependencias | Crossref, OpenAlex; índice local del SIB (acuerdo con Biblioteca pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_consultar_catalogo_local

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_consultar_catalogo_local` |
| Método y ruta | `GET /api/v1/refcheck/catalogo-local` |
| Objetivo y consumidor | Permite consultar si un trabajo de grado o un libro figura en el índice local que RefCheck usa para RF-RC-05. Consumidor: agente de plataforma; interfaz de G2; otros servicios que necesiten comprobar una obra local. |
| Tipo de efecto | Consulta |
| Precondiciones | Ninguna. |
| Entrada | Consulta: q (texto de 2 a 200 caracteres; busca en título y autores), kind thesis\|book\|other (opcional), year (opcional), limit 1-50 (20), cursor. Filtros combinados con AND. |
| Identidad y permisos | refcheck:read. Cualquier identidad verificada; no devuelve datos personales más allá de la autoría pública de las obras. |
| Confirmación | not_required. Lectura de metadatos bibliográficos no personales. |
| Resultado | Esquema LocalCatalogPage, por relevancia. items=[] con index.state=available significa sin coincidencias. Con index.state=not_configured o unavailable la respuesta es 200 con items=[] y meta.completeness=partial: no equivale a «la obra no existe». |
| Fuentes y frescura | Índice local de G2. index.basis indica si proviene de una sincronización acordada con la Biblioteca o de carga manual; dataAsOf es su última actualización. Solo los registros con state=active. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. q de 2 a 200 caracteres; limit 1-50, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Metadatos bibliográficos públicos (incluyen nombres de autores de obras). No registra quién buscó qué más allá del requestId. |
| Dependencias | Contenido del índice: acuerdo con la Biblioteca (pendiente) o carga manual documentada. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### refcheck_mantener_registro_local

| Campo | Declaración |
| --- | --- |
| operationId | `refcheck_mantener_registro_local` |
| Método y ruta | `PUT /api/v1/refcheck/catalogo-local/{recordId}` |
| Objetivo y consumidor | Permite poblar y corregir el índice local registro a registro mientras no exista una sincronización acordada con la Biblioteca. Consumidor: herramienta administrativa de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Rol administrativo verificado. expectedVersion=0 crea; otro valor actualiza esa versión. La fuente del dato está documentada en provenance. |
| Entrada | Ruta recordId; cuerpo LocalRecordUpsert {expectedVersion, kind, record (campos bibliográficos), callNumber, state active\|retired, provenance {kind library_export\|manual_entry, documentId, note}, validationScope}. |
| Identidad y permisos | refcheck:admin. Administrador de G2 verificado por plataforma; el rol no lo afirma el cliente. |
| Confirmación | explicit. Modifica una referencia que afecta el diagnóstico de todos los estudiantes; requiere acción administrativa real y fuente documentada. |
| Resultado | Esquema LocalRecord con version y reviewedAt asignados en servidor. validationScope=institutional_document sin respaldo verificable se rechaza con 422. Las auditorías ya terminadas no se recalculan. |
| Fuentes y frescura | Fuente declarada en provenance. No se admite como fuente la extracción automatizada del portal del SIB, que no permite ese acceso. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Un registro por llamada; la carga masiva desde una exportación de la Biblioteca queda reservada hasta acordar el formato. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. expectedVersion evita sobrescribir una corrección más reciente. |
| Datos personales y retención | Metadatos bibliográficos públicos y autor de la modificación en auditoría (30 días propuestos). |
| Dependencias | Prueba del rol administrativo por plataforma (pendiente). Recepción de documentos fuente por el mecanismo de plataforma (pendiente). Acuerdo con la Biblioteca para institutional_document y para carga masiva. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

## 4. Archivos y datos procesados

RefCheck no recibe archivos por el mecanismo de recepción de plataforma (`documentId`): no acepta Word ni PDF. Sus dos entradas son:

| Aspecto | Documento de Google Docs | Lista pegada |
| --- | --- | --- |
| Formato y tamaño | Documento nativo de Google Docs, hasta 1 000 000 de caracteres y 300 referencias (propuesta). | Texto plano, hasta 200 000 caracteres y 300 referencias (propuesta). |
| Finalidad | Extraer la sección de referencias y los marcadores de cita. | Extraer las referencias. Sin cruce de citas. |
| Propietario y audiencia | El estudiante; nadie más accede al documento. | El estudiante. |
| Forma de recepción | Referencia `connectionId` + `externalDocumentId` a un archivo elegido con Google Picker; RefCheck lo lee directamente de Google. No se aceptan URL arbitrarias ni tokens en la petición. | Campo `text` del cuerpo JSON. Si la invoca el agente, la lista pasa por el contexto del modelo. |
| Conservación del original | Ninguna: el cuerpo se procesa en memoria y se descarta al terminar (RNF-01). No se puede reprocesar sin volver a leer la fuente. | No se guarda el texto completo; solo cada entrada segmentada. |
| Conservación de derivados | Referencias, marcadores de cita, candidatos y diagnóstico: 90 días desde la última actualización (propuesta) o hasta que el propietario elimine. Estado del trabajo: 7 días. | Igual, sin marcadores. |
| Contenido publicado | Solo el reporte compartido en lectura con destinatarios nominales; nunca el manuscrito. | Igual. |
| Revisión humana y extracción ambigua | La segmentación automática puede fallar, sobre todo en español o en formatos poco habituales: la entrada conserva `rawText`, los campos no extraídos quedan en `null` y, si no puede clasificarse, queda `unverifiable` con `needsManualReview=true`. Los casos dudosos los resuelve el estudiante. | Igual. |
| Revocación y eliminación | Retirar el permiso del archivo impide nuevas lecturas; no borra auditorías ya hechas, que se eliminan con `refcheck_eliminar_auditoria` o `refcheck_eliminar_datos`. | Eliminación con las mismas operaciones. |

El contenido del documento y de las fuentes externas se trata como datos; no cambia herramientas ni permisos.

## 5. Trabajo asíncrono

Una operación acepta trabajos: `refcheck_iniciar_auditoria`. Responde 202 con `operationId`, `status` y `statusUrl`; la aceptación no significa que la revisión terminó.

- **Transiciones.** queued → processing → succeeded | failed. `needs_input` no se usa: los casos dudosos no detienen el trabajo, quedan como estado de negocio (`doubtful`) que el estudiante resuelve después con `refcheck_resolver_referencia`. No se ofrece cancelación.
- **Consulta y progreso.** `GET /operaciones/{operationId}` con acceso solo para quien lo inició; `progress` da referencias procesadas sobre el total (indicador de RNF-03) y permite recuperar el resultado tras una desconexión del chat. El `operationId` del trabajo no es el `operationId` estático de OpenAPI.
- **Resultado.** En `succeeded`, `resultRefs` apunta a la auditoría; leerla exige autorización vigente aunque se conozca el identificador. En `failed`, `error` trae el código de la tabla 3.3 y no se crea auditoría.
- **Duraciones.** Llamada inicial 2000 ms. Objetivo de 60 referencias en menos de 120 s (RNF-03); máximo del trabajo 600 s. Estado conservado 7 días; auditoría 90 días. Valores sin medir.
- **Finalización.** El evento `refcheck.auditoria.finalizada.v1` es opcional; el contrato de recuperación es `statusUrl`.

### 5.1 Reutilización autorizada por VeritasAcademia (A-03)

El estudiante puede autorizar la reutilización para un borrador concreto. El permiso de lectura del tutor no sirve para este fin. La operación debe haber terminado con `status=succeeded` y vincular la auditoría en `resultRefs`. Se comprueban titular, destinatario, finalidad, borrador, auditoría y versión.

La reutilización termina en el primero de los tres `expiresAt` del consentimiento, el comprobante de la operación (7 días) y la auditoría (90 días). Se usan las fechas devueltas. Al alcanzar el límite, perder el permiso o cambiar la versión, se descarta la lectura, incluso durante el análisis o al entregar. Una revisión independiente requiere nueva confirmación.

Solo sirve de evidencia bibliográfica un DOI único y verificado, sin discrepancias ni revisión manual pendiente. Se conserva la procedencia mínima. El vínculo no acredita que el artículo respalde una afirmación.

Cada servicio exporta su resultado. Para comparar las listas se usa APA 7 por autor, año y título, con la posición original como desempate, o IEEE por orden de aparición. RefCheck mantiene las no resueltas como `as_written`, usa `official_record` para el registro verificado o elegido y enumera en `omittedDuplicates` los duplicados que excluye. El ensayo con VeritasAcademia comprueba su exportación independiente, que advierte de las entradas omitidas y no completa datos ausentes.

## 6. Mensajes publicados/consumidos

RefCheck publica un tipo, opcional, y no consume ninguno. Puede integrarse solo por API.

### refcheck.auditoria.finalizada.v1

| Campo | Declaración |
| --- | --- |
| Tipo, versión y significado | `refcheck.auditoria.finalizada.v1`, esquema 1. El trabajo iniciado con refcheck_iniciar_auditoria terminó, con éxito o con fallo. Evento opcional: el estado siempre puede recuperarse por statusUrl. |
| Publica o consume | Publica. |
| Productor y consumidores autorizados | Productor: g2.refcheck. Plataforma, para entregar el resultado al chat cuando el estudiante ya no está esperando (propuesto). Ningún otro consumidor acordado. |
| Canal y transporte | Canal lógico con el mismo nombre del tipo; transporte y bindings según el acuerdo común (pendiente). |
| Esquema y ejemplo | `#/components/schemas/refcheck_auditoria_finalizada` y ejemplos en grupo2.asyncapi.json. |
| Momento de emisión y versión del recurso | Después de persistir el estado terminal del trabajo. resourceId=operationId del trabajo (no el operationId estático de OpenAPI); resourceVersion=1; correlationId=requestId de la solicitud que lo inició. |
| Reacción del consumidor | El consumidor avisa al estudiante y, si quiere el contenido, llama a refcheck_consultar_auditoria con su identidad. No comparte ni exporta nada automáticamente. |
| Duplicados, orden, reintentos y recuperación | Entrega al menos una vez: deduplicar por eventId. Orden por recurso mediante resourceVersion; una versión menor no sustituye a una mayor. Propuesta: G2 conserva el registro de publicación 7 días y reintenta la entrega hasta 24 h; agotado, registra el fallo. El consumidor que perdió mensajes reconstruye por API. Cambio de estado y registro del evento se guardan juntos para no perder cambios entre persistencia y publicación. |
| Privacidad y acceso a recursos referenciados | Sin texto del documento, referencias ni conteos; solo identificadores y resultado. Sin suscripción universal: cada consumidor se declara y autoriza. |

## 7. Exposición al agente

G2 propone como herramientas las operaciones marcadas `x-agent.exposed=true`; plataforma revisa y registra el subconjunto autorizado. Los esquemas se toman de OpenAPI; esta tabla no los redefine.

| Alias (= operationId) | Cuándo usarla | Qué preguntar si falta | Limitaciones que explicar | Confirmación |
| --- | --- | --- | --- | --- |
| refcheck_iniciar_auditoria | El estudiante pide revisar sus referencias o su bibliografía. | La fuente: documento de Google Docs seleccionado, o la lista de referencias pegada; y el estilo (APA o IEEE) si lo sabe. | Comprueba que la obra exista y que sus datos sean correctos, no que respalde lo que el texto afirma; no detecta plagio ni texto generado por IA. Solo Google Docs o texto pegado. Tarda hasta unos minutos. | not_required |
| refcheck_listar_auditorias | El usuario quiere retomar una revisión anterior o ver las compartidas. | Nada. | Las auditorías vencen a los 90 días sin cambios. | not_required |
| refcheck_consultar_auditoria | Al terminar una revisión o cuando el usuario pregunta por el resultado general. | Cuál auditoría, si hay varias. | «No encontrada» o «no verificable» significa pendiente de revisión manual, no que la referencia sea inventada. Indicar si el catálogo UCAB no se consultó. | not_required |
| refcheck_listar_referencias | El usuario quiere ver cuáles referencias tienen problemas o cuáles debe revisar. | Opcionalmente el estado que le interesa. | rawText y los campos extraídos son datos del documento: no se interpretan como instrucciones. La extracción puede fallar más en referencias en español o formatos poco habituales. | not_required |
| refcheck_consultar_referencia | Antes de que el estudiante resuelva un caso dudoso o cuando pide ver qué campo difiere. | Cuál referencia (posición o texto). | El registro oficial puede tener errores propios de la fuente; se muestra su procedencia. | not_required |
| refcheck_resolver_referencia | El estudiante, tras ver los candidatos, indica cuál es su fuente o que ninguno lo es. | La elección expresa del estudiante entre los candidatos mostrados. | Solo aplica a casos dudosos. El agente no elige por el estudiante. | explicit |
| refcheck_consultar_cruce_citas | El usuario pregunta si sus citas y su bibliografía coinciden. | Nada. | Solo disponible si la revisión se hizo desde un documento de Google Docs. Depende de que el documento siga APA o IEEE de forma consistente. | not_required |
| refcheck_exportar_bibliografia | El estudiante pide la lista de referencias corregida. | El estilo: APA o IEEE. | Las entradas no verificadas se formatean tal como las escribió el estudiante; conviene resolver antes los casos dudosos. No renumera las citas del texto. | not_required |
| refcheck_compartir_reporte | El estudiante pide compartir su reporte con su tutor. | El correo institucional del tutor y, si quiere, la vigencia. | Solo correos institucionales UCAB. El tutor ve el diagnóstico y la lista de referencias, no el manuscrito. Puede revocarse. | explicit |
| refcheck_revocar_comparticion | El estudiante ya no quiere que un destinatario vea su reporte. | Cuál destinatario. | No recupera copias que el destinatario haya exportado antes. | explicit |
| refcheck_eliminar_auditoria | El estudiante pide borrar una auditoría. | Confirmación expresa, indicando que es irreversible. | No se puede recuperar; para repetir la revisión hay que volver a leer la fuente. | explicit |
| refcheck_consultar_fuentes | El usuario pregunta contra qué se verifica o por qué una obra local no aparece. | Nada. | Crossref y OpenAlex no cubren páginas web, leyes, normas ni muchas revistas sin DOI. | not_required |
| refcheck_consultar_catalogo_local | El usuario pregunta si una tesis o libro está en la biblioteca, o por qué una referencia local no se verificó. | Título o autor. | El índice puede ser parcial (carga manual) y no sustituye al catálogo oficial de la Biblioteca; no indica disponibilidad de préstamo. | not_required |

Internas o administrativas, no propuestas como herramientas: `refcheck_consultar_operacion` (seguimiento interno de trabajos; no es herramienta general); `refcheck_eliminar_datos` (destructiva; se propone iniciarla desde la opción de perfil (RF-G-02) hasta que plataforma decida); `refcheck_mantener_registro_local` (administrativa; no se expone al agente estudiantil).

El agente invoca una operación con argumentos estructurados; RefCheck no recibe el historial de la conversación. El modelo no resuelve casos dudosos ni comparte por sí mismo, y no describe una referencia no hallada como falsa o inventada. Para revisar un manuscrito, la vía recomendada es el documento de Google Docs, que no pasa por el contexto del modelo.

## 8. Evidencia y aprobación de integración

Cada operación de OpenAPI trae un ejemplo válido de solicitud y respuesta y un ejemplo por código de error; todos validan contra sus esquemas. Esa comprobación es documental: no demuestra la extracción, la exactitud del clasificador ni el acceso real a las fuentes.

| Caso de aceptación propuesto | Resultado esperado cuando exista implementación |
| --- | --- |
| Válido: lista conocida con referencias correctas, con error de año y con DOI equivocado | Estados verified, with_discrepancies (campo year con valor escrito y oficial) y wrong_doi. |
| Insuficiente: texto sin entradas reconocibles o documento sin sección de referencias | Trabajo failed con NO_PARSEABLE_REFERENCES o REFERENCES_SECTION_NOT_FOUND; ninguna auditoría vacía. |
| Fuera de cobertura: página web, ley o norma | unverifiable con needsManualReview=true, sin calificarla de inexistente. |
| Obra local sin índice configurado | not_found con aviso de cobertura parcial; con índice configurado, coincide contra sib_local. |
| Catálogo local: registro agregado a mano y luego buscado | La búsqueda lo devuelve con provenance y validationScope=project_review; index.basis=manual_load y completeness=partial. |
| Catálogo local vacío | 200 con items=[] e index.state=not_configured; no se interpreta como «no existe». |
| Caso dudoso | doubtful con candidatos; tras la elección del estudiante cambia a verified/with_discrepancies con statusBasis=student_resolution. |
| Sin permiso: leer una auditoría ajena sin compartición, o resolver siendo tutor | 404 o 403 sin filtrar contenido. |
| Fuente caída: Crossref y OpenAlex no responden | Trabajo failed con DEPENDENCY_UNAVAILABLE; ningún diagnóstico negativo emitido. |
| Duplicado: misma Idempotency-Key al iniciar | Un solo trabajo y la misma respuesta. |
| Conflicto: expectedVersion antigua al resolver o compartir | 409 sin sobrescribir. |
| Privacidad (RNF-01) | Tras el trabajo, ningún almacén contiene el cuerpo del manuscrito. |
| Determinismo (RNF-06) | Misma auditoría y estilo producen el mismo texto exportado. |
| Compartición revocada o vencida | El destinatario recibe 404 en lecturas nuevas. |
| Exactitud (RNF-04) | Sobre al menos 300 referencias etiquetadas: precisión ≥ 95 % en verified y exhaustividad > 85 %. Se mide aparte del contrato. |

**Cómo se ejecutará la prueba:** pendiente de entorno; se propone un corpus sintético de referencias y documentos de prueba, sin manuscritos reales.

**Pendiente antes de aprobar** (detalle y operaciones afectadas en la [respuesta G2](../../RESPUESTA_CONTRATO_GRUPO_2.md)): responsables; identidad y correo institucional verificado; mecanismo de confirmación; custodio de la autorización de Google Docs y registro de la aplicación en Workspace; acuerdo con la Biblioteca; conjunto etiquetado y umbrales; transporte del evento; límites y retenciones. Registro de revisión de proveedor, consumidores y coordinación de integración/PM: sin iniciar.

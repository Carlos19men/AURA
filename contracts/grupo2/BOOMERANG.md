# Ficha de proveedor: g2.boomerang

**Versión:** 0.1.0 - propuesta de G2, no implementada.  
**Marco:** [contrato común](../../CONTRATO_MARCO_INTEGRACION_V0_1.md). **Resumen y pendientes:** [respuesta G2](../../RESPUESTA_CONTRATO_GRUPO_2.md).

## 1. Identificación

| Campo | Respuesta del proveedor |
| --- | --- |
| serviceId y nombre público | g2.boomerang - Boomerang UCAB (antes CicloSaber UCAB): das conocimiento y regresa. Renombrado por G2 el 2026-12-09; serviceId, rutas, permisos, operationId y eventos usan ya `boomerang`. El contrato marco y su catálogo todavía lo listan como g2.ciclosaber: el líder debe ratificar el nuevo ID y pedir que se actualice allí. |
| Equipo, responsable técnico y suplente | Grupo 2 (Ángel Patiño, Ricardo Beltrán, Santiago Rivera, Ralph Antar). Responsable técnico y suplente pendientes de designación; no se asignan en este documento. |
| Versión del contrato y estado de preparación | 0.1.0. Propuesta documental: operaciones declaradas, ninguna integrable ni verificada. |
| Finalidad y resultado observable | Emparejar estudiantes que pueden enseñarse entre sí, en ciclos cerrados de 2 o 3 y en cadenas iniciadas por tutores voluntarios. Resultado observable: propuestas de intercambio con sus sesiones (quién enseña a quién, asignatura, horario, modalidad) que cada integrante acepta o rechaza; sesiones agendadas; balance de horas y reputación. |
| URL por entorno | Base relativa /api/v1/boomerang. Hosts de desarrollo e integración pendientes. |
| Documento OpenAPI y versión | [boomerang.openapi.json](boomerang.openapi.json), OpenAPI 3.1.1. |
| Documento AsyncAPI | [grupo2.asyncapi.json](grupo2.asyncapi.json), AsyncAPI 3.0.0 lógico. Transporte y bindings pendientes. |

## 2. Oferta y límites declarados por el grupo

| Aspecto | Declaración |
| --- | --- |
| Capacidades incluidas en esta entrega | Registro de oferta, demanda, preferencias y modo tutor voluntario (RF-CS-01 a 03). Consulta de las ventanas libres propias (RF-CS-04 y 05). Rondas semanales de emparejamiento cuyo resultado se observa como propuestas de intercambio (RF-CS-06 a 08). Aceptación, rechazo y cancelación con disolución del ciclo completo y prioridad en la ronda siguiente (RF-CS-09 y 10). Agendamiento de sesiones (RF-CS-11). Valoración y balance de horas (RF-CS-12). Seguimiento e historial (RF-CS-13). Mapa agregado de demanda para coordinación (RF-CS-14). Puntos por cada sesión enseñada y realizada, con saldo y movimientos consultables (gamificación: requisito añadido el 2026-12-09, no figura en el documento original). Eliminación de los datos propios del servicio (parte de RF-G-02). El algoritmo (pesos del grafo, modelo de programación entera) es interno y no forma parte del contrato. |
| Funciones futuras/reservadas | Puntos por material aportado (depende de un hecho del servicio de material; sin acuerdo). Mercado, canje o transferencia de puntos (sin reglas ni entradas definidas). Ranking entre estudiantes. Peso de «cercanía de evaluaciones» tomado de las evaluaciones de otro servicio (hoy solo usa la fecha declarada `neededBy`). Sugerencia de aulas a partir de un catálogo de espacios. Disponibilidad declarada a mano para quien no use Google Calendar. Ciclos de más de 3 integrantes. Verificación del dominio declarado contra control de estudios. Reserva real de aulas. Ninguna tiene entradas o proveedores acordados; no figuran en OpenAPI. |
| Datos que mantiene y quién puede corregirlos | Perfiles (cada estudiante corrige el suyo), catálogo de temas por asignatura (administración de G2), rondas, intercambios, sesiones, valoraciones, balance y puntos (los genera el servicio; una valoración emitida y un movimiento de puntos no se corrigen por API). Recibir un evento o leer un intercambio no transfiere la propiedad del dato. |
| Datos que obtiene de otro servicio | Ninguno acordado. Necesita identificadores compartidos de asignatura, sede y escuela (catálogo común, pendiente) y el nombre visible del estudiante (identidad de plataforma, pendiente). Dependencias candidatas, sin solicitar ni pactar: agenda/evaluaciones y recursos de g1.syncacademia, y el hecho «material indexado» de g1.syncnotes para acreditar puntos. |
| Fuentes externas y permisos requeridos | Google Calendar free/busy por estudiante, con alcance limitado a ocupado/libre (RNF-01). Google Calendar y Meet desde una cuenta institucional dedicada para crear eventos (delegación de dominio o, en su defecto, cuenta ordinaria dedicada). Gmail desde esa cuenta para notificaciones con enlaces firmados de un solo uso. Todo ello exige registrar la aplicación como interna del dominio UCAB o superar la verificación de Google: depende del administrador de Google Workspace de la UCAB. |
| Resultado cuando falta una fuente o permiso | Sin Calendar conectado: el perfil se guarda pero `eligibility.eligible=false` (`calendar_not_connected`) y la consulta de disponibilidad responde 403 EXTERNAL_AUTHORIZATION_REQUIRED. Si en una ronda no se puede leer el free/busy de alguien, se le omite en esa ronda (`skippedCalendarUnavailable`) sin borrar su perfil. Google caído durante la ronda: el trabajo falla y no se publican propuestas parciales. Google caído al agendar: el intercambio queda `confirmed`, se reintenta hasta 24 h o hasta 2 h antes de la primera sesión (propuesta) y después se cancela con `scheduling_failed`. Sin catálogo de temas: se oferta la asignatura completa. |

## 3. Operaciones declaradas

Los esquemas, parámetros y ejemplos están en OpenAPI; las extensiones `x-effect`, `x-confirmation-policy`, `x-permissions`, `x-modality`, `x-initial-timeout-ms` y `x-agent` repiten allí lo que esta sección explica. Las tablas de esta sección se generan de la misma definición que el contrato.

### 3.1 Resumen

| operationId | Método y ruta relativa | Efecto / modalidad | Permiso / confirmación | Agente | Estado |
| --- | --- | --- | --- | --- | --- |
| boomerang_consultar_perfil | GET /perfil | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_actualizar_perfil | PUT /perfil | Escritura; directa | boomerang:write / explicit | sí | Declarada |
| boomerang_eliminar_datos | DELETE /perfil | Acción externa; trabajo asíncrono (202) | boomerang:write / explicit | no | Declarada |
| boomerang_consultar_catalogo_temas | GET /temas | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_mantener_tema | PUT /temas/{topicId} | Escritura; directa | boomerang:admin / explicit | no | Declarada |
| boomerang_consultar_disponibilidad | GET /disponibilidad | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_listar_rondas | GET /rondas | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_consultar_ronda | GET /rondas/{roundId} | Consulta; directa | boomerang:read / not_required | no | Declarada |
| boomerang_iniciar_ronda | POST /rondas | Acción externa; trabajo asíncrono (202) | boomerang:admin / explicit | no | Declarada |
| boomerang_consultar_operacion | GET /operaciones/{operationId} | Consulta; directa | boomerang:read / not_required | no | Declarada |
| boomerang_listar_intercambios | GET /intercambios | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_consultar_intercambio | GET /intercambios/{exchangeId} | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_responder_intercambio | POST /intercambios/{exchangeId}/respuesta | Acción externa; directa | boomerang:write / explicit | sí | Declarada |
| boomerang_cancelar_intercambio | POST /intercambios/{exchangeId}/cancelacion | Acción externa; directa | boomerang:write / explicit | sí | Declarada |
| boomerang_valorar_sesion | POST /sesiones/{sessionId}/valoracion | Escritura; directa | boomerang:write / explicit | sí | Declarada |
| boomerang_consultar_balance | GET /balance | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_consultar_puntos | GET /puntos | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_listar_movimientos_puntos | GET /puntos/movimientos | Consulta; directa | boomerang:read / not_required | sí | Declarada |
| boomerang_consultar_mapa_demanda | GET /mapa-demanda | Consulta; directa | boomerang:coordination / not_required | no | Declarada |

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
- **Identificadores.** `subjectId`, `campusId` y `schoolId` son los del catálogo académico común cuando exista; `topicId` es de G2. No se confunden asignatura, tema, sede ni escuela; Boomerang no usa sección ni período.
- **Estados de un intercambio.** proposed → confirmed (todos aceptaron) → scheduled (eventos creados) → completed (todas sus sesiones terminaron). Desde proposed, confirmed o scheduled puede pasar a cancelled con `cancelReason`. Un ciclo exige la aceptación de todos: un rechazo, una cancelación o un vencimiento lo disuelve entero.
- **Puntos.** Se acreditan al que enseña, una sola vez por sesión, cuando su realización queda firme (el aprendiz valora con `held=true`, o cierra la ventana de valoración sin reporte de no realizada). Una sesión `not_held` o cancelada no da puntos. Las reglas vigentes viajan en `PointsAccount.rules`; sus valores son decisión de G2 pendiente y el del ejemplo es ilustrativo. No hay canje, transferencia ni ranking.
- **Visibilidad entre integrantes.** Cada integrante ve solo las sesiones en las que participa y el nombre visible de su contraparte. El correo institucional se revela únicamente por la invitación de Calendar, tras la confirmación de todos.

### 3.3 Errores

| HTTP | code | Significado | Respuesta esperada del consumidor | Reintentable |
| --- | --- | --- | --- | --- |
| 401 | AUTHENTICATION_REQUIRED | Falta identidad verificada del componente llamante o del estudiante representado. | No reintentar igual; obtener una credencial válida. | no |
| 403 | ACCESS_DENIED | Identidad válida, pero sin permiso sobre la operación o el recurso. | No reintentar; explicar que no tiene acceso. | no |
| 403 | EXTERNAL_AUTHORIZATION_REQUIRED | Falta o fue revocada la autorización de Google que la operación necesita (free/busy de Calendar o lectura del documento elegido). | Pedir al estudiante que autorice o vuelva a seleccionar la fuente; reintentar solo después. | no |
| 404 | RESOURCE_NOT_FOUND | El recurso no existe o no es visible para esta identidad (no se distingue, según la política común). | No reintentar; revisar el identificador. | no |
| 409 | VERSION_OR_IDEMPOTENCY_CONFLICT | expectedVersion desactualizada, o Idempotency-Key reutilizada con contenido distinto. | Releer el recurso y decidir de nuevo; nunca sobrescribir a ciegas. | no |
| 409 | STATE_CONFLICT | El estado actual del recurso no admite la operación (plazo vencido, ya respondido, trabajo en curso, etc.). | Releer el estado y explicar por qué la acción ya no aplica. | no |
| 422 | INVALID_OR_INSUFFICIENT_INPUT | Entrada inválida o insuficiente; el campo errors indica qué corregir. | Corregir o pedir al estudiante el dato faltante; no reintentar igual. | no |
| 429 | RATE_LIMITED | Se superó la frecuencia permitida. | Reintentar después de Retry-After. | sí |
| 503 | DEPENDENCY_UNAVAILABLE | Una fuente externa o dependencia no responde (Google, Crossref, OpenAlex, etc.). No significa resultado vacío. | Reintento controlado con espera; informar que la fuente está caída. | sí |
| 504 | PROCESSING_DEADLINE_EXCEEDED | Se agotó el plazo de la llamada. | Reintento controlado; en escrituras, con la misma Idempotency-Key. | sí |

Errores de trabajos (ronda manual, eliminación de datos), informados en `Operation.error`:

| code (en Operation.error) | Significado y reacción |
| --- | --- |
| DEPENDENCY_UNAVAILABLE | Google no respondió durante la ronda o la eliminación tras los reintentos. La ronda no publica propuestas parciales; se reintenta en la siguiente ejecución. |
| PROCESSING_DEADLINE_EXCEEDED | Se superó la duración máxima del trabajo sin solución utilizable. Reintentable. |
| INTERNAL_ERROR | Fallo interno no atribuible a la entrada. Reintentable; informar a G2 con el requestId. |

### 3.4 Ficha por operación

#### boomerang_consultar_perfil

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_perfil` |
| Método y ruta | `GET /api/v1/boomerang/perfil` |
| Objetivo y consumidor | Devuelve oferta, demanda, preferencias, estado de la conexión de Calendar y elegibilidad del estudiante para la próxima ronda (RF-CS-01 a 03). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Identidad verificada. El perfil puede no existir todavía. |
| Entrada | Sin cuerpo ni parámetros. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura de datos propios sin efectos. |
| Resultado | Esquema Profile. Sin perfil creado: 404 RESOURCE_NOT_FOUND (no se devuelve un perfil vacío). Un perfil no elegible es 200 con eligibility.eligible=false y reasons. |
| Fuentes y frescura | Datos declarados por el estudiante; evidence.verified es siempre false. calendar.state refleja la última comprobación contra Google (checkedAt). |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Sin paginación. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Lee oferta/demanda académica, preferencias y estado de conexión. No lee ni guarda eventos del calendario. Se conserva mientras exista el perfil. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). subjectId y campusId del catálogo académico común (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_actualizar_perfil

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_actualizar_perfil` |
| Método y ruta | `PUT /api/v1/boomerang/perfil` |
| Objetivo y consumidor | Registra o reemplaza oferta, demanda, preferencias de sesión y modo tutor voluntario (RF-CS-01 a 03). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Identidad verificada. subjectId, topicIds y campusIds existen en sus catálogos. expectedVersion=0 crea; otro valor actualiza exactamente esa versión. |
| Entrada | Esquema ProfileUpdate (reemplazo completo): state active\|paused; role exchange\|volunteer_tutor; preferences {modalities in_person\|online, campusIds, sessionMinutes 45\|60 min, maxExchangesPerWeek 1-5}; offers (máx. 20) con evidence declarada; needs (máx. 20) con neededBy opcional (fecha, sin hora). role=volunteer_tutor exige needs=[]; in_person exige al menos un campusId. Ejemplo en OpenAPI. |
| Identidad y permisos | boomerang:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | explicit. Inscribirse o cambiar la oferta hace al estudiante visible para compañeros en propuestas y habilita correos e invitaciones; el modelo no puede decidirlo solo. La confirmación se liga al estudiante, a expectedVersion y al contenido enviado. |
| Resultado | Esquema Profile con version incrementada y eligibility recalculada. Guardar un perfil aún no elegible es 200, no error. |
| Fuentes y frescura | Declaración del estudiante. La calificación o experiencia como preparador no se comprueba (evidence.verified=false). |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Máx. 20 ofertas, 20 necesidades y 10 temas por entrada. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. expectedVersion evita sobrescribir una versión más nueva. |
| Datos personales y retención | Guarda oferta/demanda, calificación declarada opcional, preferencias y fecha de evaluación declarada. Se conserva hasta que el estudiante elimine sus datos. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Catálogo común de asignaturas y sedes (pendiente); catálogo de temas de G2. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_eliminar_datos

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_eliminar_datos` |
| Método y ruta | `DELETE /api/v1/boomerang/perfil` |
| Objetivo y consumidor | Elimina de forma permanente los datos del estudiante en Boomerang (parte de RF-G-02 que corresponde a este servicio). Consumidor: interfaz de perfil; plataforma si coordina una eliminación de cuenta. |
| Tipo de efecto | Acción externa. Borra perfil, historial, puntos y valoraciones emitidas; disuelve los intercambios activos (cancela sus eventos de Calendar y avisa a los demás integrantes) y revoca la autorización free/busy custodiada para Boomerang. |
| Precondiciones | Perfil existente. expectedVersion vigente. |
| Entrada | Parámetro de consulta expectedVersion (entero ≥ 1). Sin cuerpo. |
| Identidad y permisos | boomerang:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | explicit. Borrado irreversible con efectos sobre terceros (se disuelven sus ciclos). Confirmación ligada al estudiante y a expectedVersion. |
| Resultado | 202 con esquema Accepted. El trabajo termina succeeded sin resultRefs; después GET /perfil responde 404. Un fallo parcial frente a Google deja el trabajo en failed con error y los datos locales ya inaccesibles. |
| Fuentes y frescura | No aplica. |
| Modalidad | Trabajo asíncrono: responde 202 con operationId/status/statusUrl. |
| Tiempo y límites | Timeout de la llamada: 2000 ms. Purga propuesta: como máximo 24 h tras la aceptación. Estado del trabajo consultable 7 días. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. Repetir tras completarse responde 404. |
| Datos personales y retención | Elimina los datos personales de Boomerang. Solo se conservan agregados no identificables (conteos del mapa de demanda y el efecto ya incorporado en la reputación de terceros). No elimina la cuenta de plataforma ni datos de otros servicios. |
| Dependencias | Google Calendar (cancelación de eventos y revocación). Quién custodia los tokens y cómo se coordina la eliminación de la cuenta global: decisiones de plataforma pendientes. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_catalogo_temas

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_catalogo_temas` |
| Método y ruta | `GET /api/v1/boomerang/temas` |
| Objetivo y consumidor | Devuelve los temas que G2 mantiene para una asignatura, para que el estudiante precise su oferta o demanda (RF-CS-01). Consumidor: agente de plataforma; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | subjectId del catálogo común. |
| Entrada | Consulta: subjectId (obligatorio), state active\|retired (opcional, por defecto active), limit 1-100 (20), cursor. Los filtros se combinan con AND. |
| Identidad y permisos | boomerang:read. Cualquier identidad verificada del dominio; no devuelve datos personales. |
| Confirmación | not_required. Lectura de un catálogo no personal. |
| Resultado | Esquema TopicPage, ordenado por name. Lista vacía = la asignatura no tiene temas definidos (se oferta o pide la asignatura completa con topicIds=[]). |
| Fuentes y frescura | Catálogo construido y mantenido manualmente por G2 (no se identificó un catálogo oficial de temas); cada tema lleva reviewedAt. No acredita validez institucional. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Paginación por cursor opaco, limit 1-100, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | No trata datos personales. |
| Dependencias | Catálogo común de asignaturas (pendiente): sin él, subjectId no puede validarse. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_mantener_tema

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_mantener_tema` |
| Método y ruta | `PUT /api/v1/boomerang/temas/{topicId}` |
| Objetivo y consumidor | Mantiene el catálogo manual de temas por asignatura. Consumidor: herramienta administrativa de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | Rol administrativo verificado. expectedVersion=0 crea; otro valor actualiza esa versión. |
| Entrada | Ruta topicId; cuerpo TopicUpsert {expectedVersion, subjectId, name (1-200), state active\|retired}. |
| Identidad y permisos | boomerang:admin. Administrador de G2 verificado por plataforma; el rol no lo afirma el cliente. |
| Confirmación | explicit. Modifica un catálogo compartido por todos los estudiantes; requiere acción administrativa real. |
| Resultado | Esquema Topic con version asignada en servidor. Retirar un tema no borra ofertas existentes: dejan de usarse en rondas nuevas. |
| Fuentes y frescura | Decisión de administración de G2; reviewedAt se registra de la acción real. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. |
| Datos personales y retención | No trata datos personales salvo el autor de la modificación en auditoría (30 días propuestos). |
| Dependencias | Catálogo común de asignaturas (pendiente). Prueba del rol administrativo por plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_disponibilidad

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_disponibilidad` |
| Método y ruta | `GET /api/v1/boomerang/disponibilidad` |
| Objetivo y consumidor | Muestra al estudiante las franjas libres que Boomerang deduce de su calendario para un intervalo (RF-CS-04 y 05), sin títulos ni detalles de eventos. Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Perfil existente y calendario conectado. |
| Entrada | Consulta: from y to (date-time con offset; from < to; intervalo máximo 14 días; from no anterior al día actual). |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura sin efectos, bajo la autorización free/busy que el estudiante ya otorgó. |
| Resultado | Esquema Availability: ventanas libres de al menos sessionMinutes dentro del horario operativo de las sedes, que se solapan con [from,to), ordenadas por inicio, en America/Caracas. windows=[] es un resultado válido (sin ventanas). Calendario no conectado o revocado: 403 EXTERNAL_AUTHORIZATION_REQUIRED. Google caído: 503; nunca se devuelve vacío por una caída. |
| Fuentes y frescura | Google Calendar free/busy leído en el momento (basis.readAt); no se almacena. Solo refleja lo registrado en el calendario: uno desactualizado produce ventanas inexistentes y el servicio no puede detectarlo. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 5000 ms. Intervalo máximo 14 días. Frecuencia propuesta: 10 solicitudes/min por identidad (cuota de Google). |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 403 EXTERNAL_AUTHORIZATION_REQUIRED, 404 RESOURCE_NOT_FOUND, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED, 503 DEPENDENCY_UNAVAILABLE, 504 PROCESSING_DEADLINE_EXCEEDED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Lee solo bloques ocupado/libre; no accede a títulos, ubicaciones ni descripciones (RNF-01). No se guarda el resultado. |
| Dependencias | Google Calendar API con alcance free/busy; custodio de la autorización pendiente. Horario operativo de sedes: parámetro de G2 por definir. Posible solape con otros servicios que calculen disponibilidad (ver decisiones pendientes). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_listar_rondas

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_listar_rondas` |
| Método y ruta | `GET /api/v1/boomerang/rondas` |
| Objetivo y consumidor | Informa cuándo se ejecuta la próxima ronda semanal y el estado de las anteriores (RF-CS-08). Consumidor: agente de plataforma; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Ninguna. |
| Entrada | Consulta: limit 1-50 (10), cursor. |
| Identidad y permisos | boomerang:read. Identidad verificada. stats solo se entrega con boomerang:coordination o boomerang:admin. |
| Confirmación | not_required. Lectura de datos no personales. |
| Resultado | Esquema RoundPage: primero la ronda programada (state=scheduled), luego las anteriores por scheduledAt descendente. stats es null para estudiantes. |
| Fuentes y frescura | Planificación y registros de G2. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. limit 1-50, por defecto 10. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | No trata datos personales; stats son agregados de toda la ronda. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_ronda

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_ronda` |
| Método y ruta | `GET /api/v1/boomerang/rondas/{roundId}` |
| Objetivo y consumidor | Devuelve estado, horizonte, plazo de respuesta y, con permiso, estadísticas agregadas de una ronda. Consumidor: administración y coordinación; seguimiento del trabajo de ronda. |
| Tipo de efecto | Consulta |
| Precondiciones | roundId existente. |
| Entrada | Ruta roundId. |
| Identidad y permisos | boomerang:read. Identidad verificada. stats solo con boomerang:coordination o boomerang:admin. |
| Confirmación | not_required. Lectura de datos no personales. |
| Resultado | Esquema Round. stats.solution=feasible_time_limit indica que se entregó la mejor solución hallada al agotar el tiempo. |
| Fuentes y frescura | Registros de G2. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | No trata datos personales. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Prueba del rol de coordinación/administración (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_iniciar_ronda

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_iniciar_ronda` |
| Método y ruta | `POST /api/v1/boomerang/rondas` |
| Objetivo y consumidor | Lanza una ronda: lee disponibilidad, construye el grafo, enumera ciclos de 2-3 y cadenas y selecciona la combinación (RF-CS-04 a 08). Consumidor: herramienta administrativa de G2. |
| Tipo de efecto | Acción externa. Genera propuestas de intercambio (no compromisos) y dispara las notificaciones a sus integrantes. |
| Precondiciones | Rol administrativo verificado. No hay otra ronda en state=running (409 STATE_CONFLICT). |
| Entrada | Cuerpo RoundRequest {note: texto ≤280 o null}. |
| Identidad y permisos | boomerang:admin. Administrador de G2 verificado por plataforma. |
| Confirmación | explicit. Ejecución manual por un administrador. Las rondas semanales programadas corren internamente bajo la planificación configurada por G2 y no pasan por esta operación. |
| Resultado | 202 con esquema Accepted. Al terminar, resultRefs apunta a la ronda (kind=round); las propuestas se consultan como intercambios. Una ronda sin ciclos factibles es succeeded con proposedExchanges=0, no un fallo. |
| Fuentes y frescura | Perfiles vigentes y free/busy de cada participante leído durante la ronda. Mismos datos y parámetros producen el mismo resultado (RNF-06). |
| Modalidad | Trabajo asíncrono: responde 202 con operationId/status/statusUrl. |
| Tiempo y límites | Timeout de la llamada: 2000 ms. Hasta 500 participantes elegibles; optimizador ≤ 600 s (RNF-03); trabajo completo ≤ 1800 s incluyendo lecturas free/busy. Ciclos de longitud máxima 3. Valores por medir. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. Una ronda ya creada no se duplica; las notificaciones se deduplican por intercambio y destinatario. |
| Datos personales y retención | Lee free/busy de todos los participantes elegibles sin guardar los bloques; conserva solo las ventanas comunes de las propuestas. No accede a títulos de eventos. |
| Dependencias | Google Calendar free/busy (cuotas por proyecto y usuario). Canal de notificación (Gmail con cuenta dedicada o canal de plataforma): decisión pendiente. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_operacion

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_operacion` |
| Método y ruta | `GET /api/v1/boomerang/operaciones/{operationId}` |
| Objetivo y consumidor | Permite recuperar el estado y resultado de un trabajo (ronda manual o eliminación de datos), también tras una desconexión. Consumidor: plataforma (seguimiento) y herramienta administrativa. |
| Tipo de efecto | Consulta |
| Precondiciones | operationId devuelto por un 202 de este servicio. |
| Entrada | Ruta operationId (identificador del trabajo, no el operationId estático de OpenAPI). |
| Identidad y permisos | boomerang:read. Solo quien inició el trabajo, o delegación autorizada; rondas: administración. |
| Confirmación | not_required. Lectura de seguimiento. |
| Resultado | Esquema Operation: status queued\|processing\|succeeded\|failed, progress, resultRefs y error (Problem) si falló. |
| Fuentes y frescura | Estado interno del trabajo. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Estado disponible 7 días (expiresAt). Sondeo propuesto: no más de 1 solicitud cada 5 s por trabajo. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Identificadores y estado del trabajo durante 7 días. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_listar_intercambios

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_listar_intercambios` |
| Método y ruta | `GET /api/v1/boomerang/intercambios` |
| Objetivo y consumidor | Muestra las asignaciones del estudiante (propuestas, confirmadas, agendadas, finalizadas o canceladas) y su historial (RF-CS-13). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Identidad verificada. |
| Entrada | Consulta: state proposed\|confirmed\|scheduled\|completed\|cancelled (opcional), limit 1-50 (20), cursor. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura de datos propios. |
| Resultado | Esquema ExchangePage, por updatedAt descendente. Cada intercambio incluye solo las sesiones de quien consulta. Lista vacía = sin intercambios (válido). |
| Cabecera de respuesta | Todo 200 incluye una única cabecera `X-Occupancy-Version`, también en páginas vacías. Es una versión opaca de 64 dígitos hexadecimales en minúsculas de las ocupaciones del titular. Se obtiene en la misma consulta que la página y abarca todos sus intercambios confirmados y agendados, con independencia de filtro, límite o cursor. |
| Consumo A-04 | ChronoStudy compara por igualdad las versiones de todas las páginas de ambos estados para un mismo titular y una sola lectura. Si cambian, descarta la lectura y pide reconfirmación (409 RECONFIRM_TUTORING). Si faltan o son inválidas, ofrece el plan manual (503 MANUAL_ENTRY_AVAILABLE). Ante revocación o vencimiento, detiene las consultas (403 TUTORING_ACCESS_DENIED). Estos códigos corresponden al consumidor. |
| Límites de la garantía | La versión no sustituye al permiso ni a la confirmación de la vista previa. Se descarta tras la lectura. No garantiza la vigencia de Google Calendar ni cubre cambios posteriores a la última consulta. |
| Fuentes y frescura | Registros de G2; el estado se actualiza al persistir cada cambio. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. limit 1-50, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Devuelve nombre visible de los compañeros con quienes comparte sesión; no correos. Historial conservado mientras exista el perfil. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Fuente del nombre visible (plataforma, pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_intercambio

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_intercambio` |
| Método y ruta | `GET /api/v1/boomerang/intercambios/{exchangeId}` |
| Objetivo y consumidor | Detalla a quién enseña, quién le enseña, materia, horario, modalidad, plazo de respuesta y versión del intercambio (RF-CS-09 y 13). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Ser integrante del intercambio. |
| Entrada | Ruta exchangeId. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. Solo integrantes del intercambio. |
| Confirmación | not_required. Lectura de datos propios. |
| Resultado | Esquema Exchange. version debe citarse al responder o cancelar. cancelReason explica una disolución; requeuedWithPriority indica si vuelve con prioridad. |
| Fuentes y frescura | Registros de G2. meetingUrl y location solo desde state=scheduled. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Nombre visible de los compañeros de sesión; no correos ni disponibilidad ajena. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_responder_intercambio

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_responder_intercambio` |
| Método y ruta | `POST /api/v1/boomerang/intercambios/{exchangeId}/respuesta` |
| Objetivo y consumidor | Recoge la decisión del estudiante sobre un intercambio propuesto (RF-CS-09 a 11). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. Canal alterno propio de G2: enlace firmado de un solo uso enviado por correo, equivalente a esta operación. |
| Tipo de efecto | Acción externa. Registra la respuesta. Un rechazo disuelve el ciclo completo y avisa a los demás. La última aceptación confirma el intercambio y autoriza crear los eventos de Calendar (con aula indicada o enlace de Meet) e invitar a los integrantes. |
| Precondiciones | state=proposed, myResponse=pending y responseDeadline no vencido. expectedVersion vigente. |
| Entrada | Ruta exchangeId; cuerpo ExchangeResponse {expectedVersion ≥ 1, decision accept\|reject}. |
| Identidad y permisos | boomerang:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. Solo integrantes con myResponse=pending. |
| Confirmación | explicit. Compromete tiempo del estudiante y de terceros y desencadena invitaciones. La confirmación se liga al estudiante, al exchangeId, a la decisión y a expectedVersion (quién, qué materia y cuándo); no sirve para otra versión. |
| Resultado | Esquema Exchange actualizado. accept: myResponse=accepted; si era la última, state=confirmed y el agendamiento continúa en segundo plano hasta state=scheduled. reject: state=cancelled, cancelReason=rejected. Plazo vencido o ya respondido: 409 STATE_CONFLICT. |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Plazo de respuesta propuesto: 48 h desde la ronda (responseDeadline). Agendamiento esperado < 5 min tras la última aceptación. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. Responder por el enlace del correo y por esta operación converge al mismo estado: la segunda recibe 409 STATE_CONFLICT. Los eventos de Calendar usan un identificador determinista por sesión para no duplicarse. |
| Datos personales y retención | Guarda la decisión y su fecha. Al confirmarse, la invitación de Calendar revela el correo institucional entre los integrantes de cada sesión. |
| Dependencias | Google Calendar/Meet con cuenta dedicada (delegación de dominio o cuenta ordinaria: pendiente del administrador de Workspace). Si Google no responde, el intercambio queda confirmed y se reintenta hasta 24 h o hasta 2 h antes de la primera sesión, lo que ocurra primero (propuesta); después se cancela con scheduling_failed. Mecanismo de confirmación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_cancelar_intercambio

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_cancelar_intercambio` |
| Método y ruta | `POST /api/v1/boomerang/intercambios/{exchangeId}/cancelacion` |
| Objetivo y consumidor | Permite retirarse de un intercambio aceptado, confirmado o agendado (RF-CS-10). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Acción externa. Disuelve el intercambio completo, cancela los eventos de Calendar creados y avisa a los demás integrantes, que vuelven con prioridad a la siguiente ronda. |
| Precondiciones | state proposed (con myResponse=accepted), confirmed o scheduled. expectedVersion vigente. |
| Entrada | Ruta exchangeId; cuerpo ExchangeCancellation {expectedVersion ≥ 1, reason: texto ≤280 o null}. |
| Identidad y permisos | boomerang:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. Solo integrantes. |
| Confirmación | explicit. Afecta a terceros y a eventos ya creados. Confirmación ligada al estudiante, exchangeId y expectedVersion. |
| Resultado | Esquema Exchange con state=cancelled y cancelReason=cancelled_by_participant. Si ya terminó o estaba cancelado: 409 STATE_CONFLICT. |
| Fuentes y frescura | No aplica. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Sesiones ya finalizadas no se cancelan. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. La cancelación de eventos en Calendar se reintenta internamente; el estado cancelled no depende de que Google responda. |
| Datos personales y retención | Guarda quién canceló y el motivo opcional; el motivo no se muestra a los demás integrantes. |
| Dependencias | Google Calendar (cancelación de eventos). Canal de notificación (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_valorar_sesion

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_valorar_sesion` |
| Método y ruta | `POST /api/v1/boomerang/sesiones/{sessionId}/valoracion` |
| Objetivo y consumidor | Registra si la sesión se realizó y una calificación breve de la experiencia (RF-CS-12). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Escritura |
| Precondiciones | La sesión terminó (endAt pasado) y no está cancelada; dentro de la ventana de valoración; el estudiante aún no la valoró. |
| Entrada | Ruta sessionId; cuerpo RatingInput {held: boolean, rating: entero 1-5 o null}. held=true exige rating; held=false exige rating=null. |
| Identidad y permisos | boomerang:write. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. Solo teacher o learner de la sesión. |
| Confirmación | explicit. La valoración modifica la reputación de otra persona y el balance de horas; debe provenir del estudiante, no del modelo. Confirmación ligada a sessionId y al contenido. |
| Resultado | Esquema Rating. Si algún integrante reporta held=false la sesión pasa a not_held y no cuenta en el balance (regla propuesta). Segunda valoración distinta: 409. |
| Fuentes y frescura | Declaración del estudiante. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Ventana de valoración propuesta: 7 días desde endAt. Una valoración por integrante y sesión. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 409 VERSION_OR_IDEMPOTENCY_CONFLICT, 409 STATE_CONFLICT, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Idempotency-Key obligatoria (ventana propuesta 24 h). Misma clave y contenido devuelve el mismo resultado sin repetir efectos; misma clave con otro contenido da 409. Ante un corte de red o un error reintentable se repite con la misma clave. |
| Datos personales y retención | Guarda la valoración asociada a su autor; la otra persona solo ve el promedio agregado (desde 3 valoraciones). Sin comentarios de texto libre. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Mecanismo de confirmación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_balance

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_balance` |
| Método y ruta | `GET /api/v1/boomerang/balance` |
| Objetivo y consumidor | Muestra horas enseñadas, horas recibidas, su diferencia y la reputación agregada (RF-CS-12). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Perfil existente. |
| Entrada | Sin parámetros. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura de datos propios. |
| Resultado | Esquema Balance. Sin sesiones: 200 con ceros y reputation.average=null (válido). Horas en unidades de hora decimal (45 min = 0,75). |
| Fuentes y frescura | Sesiones en state=completed; asOf indica el corte. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Datos propios agregados; no revela quién valoró. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_puntos

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_puntos` |
| Método y ruta | `GET /api/v1/boomerang/puntos` |
| Objetivo y consumidor | Muestra los puntos que el estudiante ha ganado por dar sesiones y las reglas con que se calculan (gamificación; requisito añadido, no figura en el documento original de G2). Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Perfil existente. |
| Entrada | Sin parámetros. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura de datos propios. |
| Resultado | Esquema PointsAccount. Sin sesiones dadas: 200 con balance=0 (válido). rules.pointsPerMaterialContribution=null indica que los puntos por material no están habilitados. |
| Fuentes y frescura | Sesiones enseñadas en state=completed cuya realización quedó firme: valoración del aprendiz con held=true, o cierre de la ventana de valoración sin reporte de no realizada. asOf indica el corte. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Los puntos se acreditan una sola vez por sesión. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Saldo propio; no se publica ningún ranking. Se elimina con boomerang_eliminar_datos. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). Valores de las reglas: decisión interna de G2 pendiente. Puntos por material: acuerdo pendiente con el servicio de material. |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_listar_movimientos_puntos

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_listar_movimientos_puntos` |
| Método y ruta | `GET /api/v1/boomerang/puntos/movimientos` |
| Objetivo y consumidor | Detalla cada acreditación de puntos y el hecho que la originó. Consumidor: agente de plataforma en nombre del estudiante; interfaz de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Perfil existente. |
| Entrada | Consulta: limit 1-50 (20), cursor. |
| Identidad y permisos | boomerang:read. Estudiante tomado del contexto verificado de plataforma; el servicio llamante también se autentica. No se acepta un participantId en la entrada para elegir cuenta. |
| Confirmación | not_required. Lectura de datos propios. |
| Resultado | Esquema PointsEntryPage, por occurredAt descendente. Lista vacía = sin movimientos (válido). |
| Fuentes y frescura | Registro de puntos de G2; cada movimiento guarda la rulesVersion con que se calculó. |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. limit 1-50, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 404 RESOURCE_NOT_FOUND, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Movimientos propios con referencia a la sesión; conservados mientras exista el perfil. |
| Dependencias | Mecanismo de identidad y delegación de plataforma (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

#### boomerang_consultar_mapa_demanda

| Campo | Declaración |
| --- | --- |
| operationId | `boomerang_consultar_mapa_demanda` |
| Método y ruta | `GET /api/v1/boomerang/mapa-demanda` |
| Objetivo y consumidor | Entrega a las coordinaciones las asignaturas con mayor brecha entre demanda de apoyo y oferta disponible (RF-CS-14). Consumidor: tablero de coordinación de G2. |
| Tipo de efecto | Consulta |
| Precondiciones | Rol de coordinación verificado para la escuela consultada. |
| Entrada | Consulta: schoolId (obligatorio), limit 1-100 (20), cursor. |
| Identidad y permisos | boomerang:coordination. Coordinación de escuela verificada por plataforma o la institución; el alcance (schoolId) debe constar en el contexto verificado, no en la petición. |
| Confirmación | not_required. Lectura de agregados anonimizados, restringida por rol. |
| Resultado | Esquema DemandMap, por gap descendente y filas suprimidas al final. Conteos entre 1 y 4 se ocultan (null, suppressed=true). Sin inscritos: items=[] (válido). |
| Fuentes y frescura | Perfiles activos al momento de la consulta (asOf). |
| Modalidad | Directa. |
| Tiempo y límites | Timeout de la llamada: 3000 ms. Umbral de anonimato 5. limit 1-100, por defecto 20. Frecuencia propuesta: 60 solicitudes/min por identidad. |
| Errores | 401 AUTHENTICATION_REQUIRED, 403 ACCESS_DENIED, 422 INVALID_OR_INSUFFICIENT_INPUT, 429 RATE_LIMITED. Significado y reacción en la tabla de errores. |
| Reintentos y duplicados | Consulta sin efectos: reintento seguro. 429/503/504 con espera; no usa Idempotency-Key. |
| Datos personales y retención | Solo agregados; ningún identificador de estudiante. |
| Dependencias | Prueba del rol de coordinación y de su escuela (plataforma/institución, pendiente). Identificador de escuela y relación asignatura-escuela del catálogo común (pendiente). |
| Estado de entrega | Declarada. Sin implementación ni prueba HTTP real. |

## 4. Archivos

Boomerang no acepta ni produce archivos. No usa `documentId` ni el mecanismo de recepción de plataforma. El soporte opcional de dominio (RF-CS-01) se limita a una calificación o experiencia declarada en campos estructurados; no se adjuntan constancias.

## 5. Trabajo asíncrono

Dos operaciones aceptan trabajos: `boomerang_iniciar_ronda` y `boomerang_eliminar_datos`. Responden 202 con `operationId`, `status` y `statusUrl`; la aceptación no significa que el trabajo terminó.

- **Transiciones.** queued → processing → succeeded | failed. `needs_input` no se usa. No se ofrece cancelación, por lo que `cancelled` no existe en este servicio.
- **Consulta.** `GET /operaciones/{operationId}` con los mismos controles de acceso; permite recuperar el resultado tras una desconexión. `progress` informa el avance. El `operationId` del trabajo no es el `operationId` estático de OpenAPI.
- **Duraciones.** Ronda: optimizador ≤ 600 s y trabajo ≤ 1800 s para hasta 500 participantes (RNF-03, sin medir). Eliminación: ≤ 24 h. El estado se conserva 7 días.
- **Rondas programadas.** La ronda semanal corre internamente bajo la planificación de G2; no pasa por el agente ni necesita un 202. Su resultado se observa en `boomerang_listar_rondas`, en los intercambios y en los eventos.
- **Lo que no es un trabajo.** El plazo de respuesta de una propuesta (48 h propuestas) es estado de negocio del intercambio (`responseDeadline`), no un `needs_input`. El agendamiento tras la última aceptación ocurre en segundo plano y se observa como `confirmed` → `scheduled`.

## 6. Mensajes publicados/consumidos

Boomerang publica dos tipos. Declara además un consumo tentativo, reservado y sin acuerdo, para los puntos por material. Los publicados se justifican porque las propuestas nacen de una ronda programada, fuera de cualquier conversación, y afectan a varios estudiantes a la vez; aun así, todo estado es recuperable por API.

### boomerang.intercambio.actualizado.v1

| Campo | Declaración |
| --- | --- |
| Tipo, versión y significado | `boomerang.intercambio.actualizado.v1`, esquema 1. Un intercambio (ciclo o cadena) fue propuesto por una ronda, confirmado por todos, agendado, finalizado o cancelado. Es un hecho registrado, no una orden. |
| Publica o consume | Publica. |
| Productor y consumidores autorizados | Productor: g2.boomerang. Plataforma, para avisar al estudiante en el canal conversacional y refrescar su seguimiento (propuesto). Ningún otro consumidor acordado; un planificador de otro grupo podría interesarse en state=scheduled, pero no se ha solicitado ni pactado. |
| Canal y transporte | Canal lógico con el mismo nombre del tipo; transporte y bindings según el acuerdo común (pendiente). |
| Esquema y ejemplo | `#/components/schemas/boomerang_intercambio_actualizado` y ejemplos en grupo2.asyncapi.json. |
| Momento de emisión y versión del recurso | Después de persistir cada cambio de estado. Se publica un mensaje por integrante (data.ownerId): quien solo está autorizado para un estudiante no aprende nada de los demás. resourceId=exchangeId; resourceVersion=version del intercambio. |
| Reacción del consumidor | El consumidor avisa o refresca y, si necesita detalle, llama a boomerang_consultar_intercambio con la identidad del estudiante. No acepta, rechaza ni agenda nada automáticamente. |
| Duplicados, orden, reintentos y recuperación | Entrega al menos una vez: deduplicar por eventId. Orden por recurso mediante resourceVersion; una versión menor no sustituye a una mayor. Propuesta: G2 conserva el registro de publicación 7 días y reintenta la entrega hasta 24 h; agotado, registra el fallo. El consumidor que perdió mensajes reconstruye por API. Cambio de estado y registro del evento se guardan juntos para no perder cambios entre persistencia y publicación. |
| Privacidad y acceso a recursos referenciados | Solo identificadores, estado y plazo; sin nombres, materias, correos, horarios ni enlaces de Meet. El detalle exige autorización al consultarlo. Sin suscripción universal: cada consumidor se declara y autoriza. |

### boomerang.sesion.finalizada.v1

| Campo | Declaración |
| --- | --- |
| Tipo, versión y significado | `boomerang.sesion.finalizada.v1`, esquema 1. La sesión terminó según su horario y queda abierta la valoración. No afirma que la sesión se haya realizado. |
| Publica o consume | Publica. |
| Productor y consumidores autorizados | Productor: g2.boomerang. Plataforma, para invitar al estudiante a valorar (propuesto). Ningún otro consumidor acordado. |
| Canal y transporte | Canal lógico con el mismo nombre del tipo; transporte y bindings según el acuerdo común (pendiente). |
| Esquema y ejemplo | `#/components/schemas/boomerang_sesion_finalizada` y ejemplos en grupo2.asyncapi.json. |
| Momento de emisión y versión del recurso | Al pasar endAt de una sesión en state=scheduled. Un mensaje por integrante (teacher y learner). resourceId=sessionId; resourceVersion=1. |
| Reacción del consumidor | El consumidor puede recordar al estudiante que valore; la valoración solo se registra con boomerang_valorar_sesion y confirmación explícita. |
| Duplicados, orden, reintentos y recuperación | Entrega al menos una vez: deduplicar por eventId. Orden por recurso mediante resourceVersion; una versión menor no sustituye a una mayor. Propuesta: G2 conserva el registro de publicación 7 días y reintenta la entrega hasta 24 h; agotado, registra el fallo. El consumidor que perdió mensajes reconstruye por API. Cambio de estado y registro del evento se guardan juntos para no perder cambios entre persistencia y publicación. |
| Privacidad y acceso a recursos referenciados | Solo identificadores y fecha límite de valoración. Sin suscripción universal: cada consumidor se declara y autoriza. |

### syncnotes.material.indexado.v1 (consumo tentativo, reservado)

| Campo | Declaración |
| --- | --- |
| Tipo, versión y significado | `syncnotes.material.indexado.v1`, según la propuesta de G1: un material quedó procesado. Boomerang lo usaría como el hecho «aportó material» para acreditar puntos. |
| Publica o consume | Consumiría. **Sin acuerdo:** G1 propone como consumidores a plataforma y a otros «solo si el ámbito lo permite»; G2 no figura. |
| Productor y consumidores autorizados | Productor: g1.syncnotes. La autorización de G2 como suscriptor debe concederla G1 (o quien responda por el servicio de material) y plataforma. |
| Canal y transporte | Los que acuerden G1 y plataforma (pendiente). |
| Esquema y ejemplo | Copia del esquema de G1 en grupo2.asyncapi.json, solo como referencia; prevalece el contrato de G1. |
| Momento de emisión y versión del recurso | Los que declare G1. Por decidir con G1 si el hecho que da puntos es «indexado» (material privado) o «audiencia actualizada» (material compartido); el segundo desincentiva subir material solo para sumar puntos. |
| Reacción del consumidor | Acreditar una vez `rules.pointsPerMaterialContribution` al autor, deduplicando por resourceId. No lee ni copia el material, no cambia su audiencia y no ejecuta nada en SyncNotes. |
| Duplicados, orden, reintentos y recuperación | Deduplicación por eventId y por resourceId. Si se pierden mensajes haría falta una consulta de reconciliación que G1 hoy no ofrece a G2: pendiente. Un material retirado después no revierte puntos en esta propuesta (por decidir). |
| Privacidad y acceso a recursos referenciados | Solo usa ownerId y resourceId. No necesita acceso al material ni a su contenido. |

## 7. Exposición al agente

G2 propone como herramientas las operaciones marcadas `x-agent.exposed=true`; plataforma revisa y registra el subconjunto autorizado. Los esquemas se toman de OpenAPI; esta tabla no los redefine.

| Alias (= operationId) | Cuándo usarla | Qué preguntar si falta | Limitaciones que explicar | Confirmación |
| --- | --- | --- | --- | --- |
| boomerang_consultar_perfil | El estudiante pregunta qué ofrece o pide, por qué no fue emparejado o si su calendario está conectado. | Nada. | El dominio de una asignatura es declarado, no verificado. Sin Calendar conectado no entra en rondas. | not_required |
| boomerang_actualizar_perfil | El estudiante quiere inscribirse en Boomerang, cambiar materias, pausar su participación o registrarse como tutor voluntario. | Asignaturas que domina y que necesita, modalidad (y sede si es presencial), duración 45 o 60 min y máximo semanal. | Es un reemplazo completo: leer antes el perfil. No garantiza emparejamiento; depende de la ronda semanal y del calendario conectado. | explicit |
| boomerang_consultar_catalogo_temas | Antes de registrar oferta o demanda con temas concretos. | La asignatura, si no se conoce su subjectId. | El catálogo de temas es del proyecto, no oficial; puede estar vacío. | not_required |
| boomerang_consultar_disponibilidad | El estudiante pregunta qué horarios se usarán para emparejarlo o por qué no se hallaron ventanas. | El intervalo de fechas (máx. 14 días). | Depende de que su calendario esté al día; no incluye clases ni compromisos no registrados en Google Calendar. | not_required |
| boomerang_listar_rondas | El estudiante pregunta cuándo sabrá si fue emparejado. | Nada. | La fecha programada puede cambiar; no anticipa si será emparejado. | not_required |
| boomerang_listar_intercambios | El estudiante pregunta si fue emparejado, qué sesiones tiene o por su historial. | Nada; opcionalmente el estado que le interesa. | Solo muestra sus propias sesiones dentro de cada ciclo. | not_required |
| boomerang_consultar_intercambio | Antes de aceptar, rechazar o cancelar, o cuando pregunta por una sesión concreta. | Cuál intercambio, si tiene varios. | El aula es texto sin reserva garantizada. Un ciclo requiere la aceptación de todos. | not_required |
| boomerang_responder_intercambio | El estudiante decide sobre una propuesta que ya revisó. | La decisión expresa (aceptar o rechazar) tras mostrarle a quién enseña, quién le enseña, materia y horario. | Rechazar disuelve el ciclo para todos. Aceptar no agenda hasta que acepten los demás. No se puede cambiar la respuesta; después solo cabe cancelar. | explicit |
| boomerang_cancelar_intercambio | El estudiante ya no puede asistir a un intercambio aceptado o agendado. | Confirmación expresa, tras advertir que se disuelve el ciclo completo. | No reprograma: los demás vuelven a la siguiente ronda. Cancelaciones repetidas pueden afectar su prioridad (regla interna de G2 por definir). | explicit |
| boomerang_valorar_sesion | El estudiante quiere calificar una sesión o reportar que no se realizó. | Si la sesión se realizó y, en ese caso, la calificación de 1 a 5. | No se puede modificar después. No admite comentarios. | explicit |
| boomerang_consultar_balance | El estudiante pregunta por su balance o reputación. | Nada. | El promedio no se muestra con menos de 3 valoraciones. | not_required |
| boomerang_consultar_puntos | El estudiante pregunta por sus puntos o cómo se ganan. | Nada. | Los puntos aún no se pueden canjear ni transferir. Una sesión reportada como no realizada no da puntos. | not_required |
| boomerang_listar_movimientos_puntos | El estudiante quiere ver el detalle de sus puntos. | Nada. | Solo hay movimientos por sesiones enseñadas. | not_required |

Internas o administrativas, no propuestas como herramientas: `boomerang_eliminar_datos` (destructiva; se propone iniciarla desde la opción de perfil (RF-G-02) hasta que plataforma decida); `boomerang_mantener_tema` (administrativa; no se expone al agente estudiantil); `boomerang_consultar_ronda` (detalle operativo; el agente usa boomerang_listar_rondas); `boomerang_iniciar_ronda` (administrativa; no se expone al agente estudiantil); `boomerang_consultar_operacion` (seguimiento interno de trabajos; no es herramienta general); `boomerang_consultar_mapa_demanda` (restringida a coordinación; no se expone al agente estudiantil).

El agente invoca una operación con argumentos estructurados; Boomerang no recibe el historial de la conversación. El modelo no acepta, rechaza, cancela ni valora por sí mismo, no elige identidades ajenas y no presenta el dominio declarado como verificado.

## 8. Evidencia y aprobación de integración

Cada operación de OpenAPI trae un ejemplo válido de solicitud y respuesta y un ejemplo por código de error; todos validan contra sus esquemas. Esa comprobación es documental: no demuestra servidores, identidad ni acceso real a Google.

| Caso de aceptación propuesto | Resultado esperado cuando exista implementación |
| --- | --- |
| Válido: tres perfiles complementarios con ventana común | La ronda propone un ciclo de 3; cada integrante ve sus dos sesiones; tras tres aceptaciones pasa a scheduled con eventos sin duplicar. |
| Vacío: ronda sin ciclos factibles | Trabajo succeeded con proposedExchanges=0; `boomerang_listar_intercambios` devuelve lista vacía con 200. |
| Insuficiente: perfil sin Calendar conectado | Perfil guardado, eligible=false con motivo; disponibilidad responde 403 EXTERNAL_AUTHORIZATION_REQUIRED. |
| Sin permiso: consultar el intercambio de otro, o el mapa de demanda sin rol | 404 o 403 sin filtrar contenido. |
| Fuente caída: Google no responde | Disponibilidad 503; ronda failed sin propuestas parciales; agendamiento reintentado. |
| Duplicado: misma Idempotency-Key en responder | Una sola respuesta registrada y mismo resultado; ningún evento de Calendar repetido. |
| Conflicto: expectedVersion antigua o plazo vencido | 409 sin cambiar el estado. |
| Rechazo de un integrante | Intercambio cancelled para todos; quienes aceptaron quedan con prioridad. |
| Anonimato: asignatura con 3 solicitantes | Fila con conteo oculto y suppressed=true. |
| Determinismo (RNF-06) | Misma entrada y parámetros producen las mismas propuestas. |
| Puntos: sesión realizada, sesión no realizada y evento repetido | Una acreditación por sesión realizada; ninguna si quedó not_held; el saldo no cambia al reprocesar. |
| Evento duplicado o fuera de orden | El consumidor deduplica por eventId y no aplica una resourceVersion menor. |

**Cómo se ejecutará la prueba:** pendiente de entorno; se propone un conjunto sintético de perfiles y calendarios de prueba, sin datos reales de estudiantes.

**Pendiente antes de aprobar** (detalle y operaciones afectadas en la [respuesta G2](../../RESPUESTA_CONTRATO_GRUPO_2.md)): responsables; identidad, roles y nombre visible; mecanismo de confirmación; custodio de las autorizaciones de Google y registro de la aplicación en Workspace; canal de notificación; identificadores académicos comunes; transporte de eventos; ratificación del nuevo ID en el marco; reglas de puntos y acuerdo con el servicio de material; límites y retenciones. Registro de revisión de proveedor, consumidores y coordinación de integración/PM: sin iniciar.

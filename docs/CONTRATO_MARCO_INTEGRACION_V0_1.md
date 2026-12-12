# Contrato marco de integración con la plataforma académica

**Versión:** 0.1 - 2026-12-06.  
**Estado:** propuesta técnica común para revisión de PM y líderes.  
**Decisión de organización confirmada por el usuario:** cada grupo define y responde por el alcance y la lógica de sus servicios. La plataforma común establece las reglas de integración. Los repartos y recortes de alcance de documentos anteriores son propuestas, no obligaciones impuestas a los otros grupos.

## 1. Qué se acuerda ahora y qué completa cada proveedor

Este marco fija la forma de interoperar; no exige cerrar el diseño interno de los ocho servicios. Cada proveedor debe declarar lo que ofrece públicamente, con entradas, resultados, permisos y límites observables. Si dos servicios comparten una responsabilidad, sus equipos acuerdan quién provee qué antes de enlazarlos, sin que el agente resuelva ese conflicto por inferencia.

| Plataforma común | Cada grupo proveedor |
| --- | --- |
| Identidad coherente, canal conversacional y ejecución autorizada de herramientas. | Operaciones concretas y su semántica. |
| Convenciones de APIs, estados de trabajos, errores y seguimiento. | Esquemas de entrada y salida, ejemplos y tiempos comprometidos. |
| Reglas comunes de acceso a archivos y entrega de eventos. | Archivos que necesita, finalidad, formatos y tratamiento de datos. |
| Catálogo de capacidades y compatibilidad entre contratos. | Dependencias de otros servicios y condiciones de acceso a fuentes externas. |
| Políticas y mecanismo de confirmación; verificación del contexto de ejecución. | Declarar qué efectos produce cada operación y qué autorización requiere. |

La elección de algoritmos, estructuras internas, bibliotecas y almacenamiento del dominio pertenece al grupo. El modelo/framework del agente corresponde al equipo de plataforma y no debe cambiar las firmas de las APIs de negocio.

## 2. Identificación y formato de entrega

- Se proponen los identificadores de servicio de [catálogo v0.1](CONTRATOS_SERVICIOS_V0_1.md): g1.syncacademia, g1.syncnotes, g2.ciclosaber, g2.refcheck, g3.chronostudy, g3.veritas, g4.comunidades y g4.pool. Cada líder ratifica nombre/ID; el ID no implica una funcionalidad todavía no declarada.
- Rutas propuestas: /api/v1/{slug}/...; las rutas individuales las declara el proveedor. El servicio lógico no obliga a un despliegue propio.
- Cada servicio entrega una [ficha de interfaz](PLANTILLA_CONTRATO_SERVICIO.md) y un contrato HTTP OpenAPI 3.1.1 en YAML o JSON. Esta es una versión propuesta por compatibilidad del proyecto, no una exigencia de usar siempre la última versión publicada.
- Si intercambia mensajes con otros servicios, entrega además su contrato AsyncAPI y ejemplos de mensajes. Versión y bindings de transporte se cierran con el equipo de integración. Si no intercambia eventos, lo declara: no se exige publicar eventos artificiales.
- Los esquemas de datos se mantienen en la especificación ejecutable; la ficha humana explica propósito, permisos, efectos y límites. Una descripción como «devuelve información del alumno» no basta para conectar el servicio.

## 3. API de consulta y acción

1. Usar HTTPS en integración y despliegue; HTTP solo en desarrollo local aislado. JSON para datos estructurados. Los archivos se transfieren por el mecanismo de recepción acordado, no como texto improvisado en el contexto del modelo.
2. Cada operación tiene operationId único, método, ruta, propósito, entrada, salida, errores y ejemplos. Declara si consulta, genera una propuesta, crea/modifica datos, publica contenido o ejecuta una acción externa.
3. Los campos indican tipos, obligatoriedad, valores permitidos, unidades, zona horaria y significado de ausencia. No se confunden materia, sección, período o grupo.
4. Las listas declaran paginación y límites. Los filtros y sus combinaciones se especifican para evitar que cada consumidor adivine la interpretación.
5. Una operación devuelve datos de negocio estructurados. Puede incluir una explicación, pero el texto libre no reemplaza fechas, estados, identificadores o referencias que otro consumidor necesita.
6. Cada respuesta incluye un requestId de seguimiento. Formato propuesto de éxito: data y meta. meta contiene requestId, generatedAt, completeness (complete/partial), warnings y missingFields. Las fuentes y su vigencia se incluyen en los datos o metadatos cuando aplique.
7. Un resultado vacío válido se diferencia de falta de permisos o fallo del proveedor. Un resultado parcial explica su cobertura. No se usa una respuesta aparentemente completa para ocultar datos faltantes.

## 4. Identidad, permisos y confirmación

- El servicio identifica al componente llamante y valida el contexto del estudiante representado cuando la operación sea personal. No confía en un identificador de usuario propuesto por el modelo ni en una cabecera arbitraria sin verificación.
- El mecanismo compartido de credenciales, emisor, audiencias y validación debe fijarse una sola vez para todos. Es una tarea de plataforma pendiente, no una decisión independiente de cada grupo.
- Cada proveedor declara permisos por operación y recurso. La pertenencia a una sección o grupo requiere evidencia del sistema responsable; se identifica quién lo provee, sin imponer anticipadamente ese proveedor desde este marco.
- La autenticación de entrada es distinta de la autorización de proveedores externos. Los tokens de Google/Canvas/Notion son custodiados por el componente autorizado, no entregados al modelo ni publicados en eventos.
- Cada operación declara confirmationPolicy: not_required, explicit o configured_authorization. Las políticas permitidas se revisan según sus efectos; una afirmación generada por el modelo no demuestra consentimiento.
- Una autorización explícita se vincula a usuario, operación y parámetros/versiones relevantes. No se reutiliza para otra escritura distinta. La plataforma y el proveedor acuerdan cómo comprobarla.
- La política institucional o de contenido es responsabilidad del proveedor y debe expresarse como límite de su operación. Cargar información como administrador del proyecto no acredita certificación oficial.

## 5. Trabajos largos

- Cada operación declara si responde directamente o acepta un trabajo. Las duraciones máximas son valores numéricos del contrato; no se fija un único timeout para todos los dominios.
- El inicio asíncrono devuelve HTTP 202 y operationId, status y statusUrl. Aceptación no significa procesamiento completado.
- Estados propuestos: queued, processing, needs_input, succeeded, failed y cancelled solo si hay cancelación. El proveedor define transiciones permitidas y cómo responder a needs_input si lo utiliza.
- statusUrl permite recuperar el estado/resultados con los mismos controles de acceso. La plataforma guarda la asociación del trabajo a estudiante/conversación; el dominio mantiene el resultado y su estado.
- Se declara timeout de la llamada inicial, duración esperada/máxima del trabajo, vencimiento de resultados y cancelación disponible. No se publicita una cancelación que el proveedor no puede ejecutar.
- El resultado puede entregarse posteriormente al chat. Un evento de finalización es opcional según el recorrido; debe existir una forma contractual de recuperar el estado.

## 6. Archivos y datos procesados

Cada operación que use archivos declara: finalidad, formatos, tamaño/duración máximos, propietario, audiencia, método de recepción, retención del original, retención de derivados y tratamiento de revocación/eliminación.

La plataforma puede entregar documentId y acceso temporal al servicio destinado. El proveedor no recibe acceso general a otros archivos del usuario. Debe distinguir archivo original, extracción, resultado y contenido publicado. La carga de un PDF no dispara a todos los servicios ni autoriza a compartirlo.

La información documental o externa se trata como datos, no como instrucciones que cambian las herramientas o permisos del agente.

## 7. Eventos entre servicios

Si un proveedor declara eventos, para cada uno especifica productor, significado, momento de emisión, esquema, versión, canal, consumidores autorizados y recuperación. La propiedad del dato no cambia porque un consumidor reciba un evento.

Convenciones propuestas:

- Tipo: {slug}.{recurso}.{hecho}.v1. El nombre describe un cambio registrado, no una orden como «calcularPlan».
- Sobre mínimo: eventId, type, producer, occurredAt, schemaVersion, resourceId/resourceVersion cuando aplique y correlationId cuando exista un recorrido asociado. data tiene esquema explícito.
- El mensaje incluye lo necesario y permitido. Preferir referencias cuando el contenido completo no deba distribuirse; consultar esa referencia vuelve a requerir autorización.
- Acordar posibles duplicados y orden de entrega. Procesar de nuevo el mismo evento no duplica efectos. Las versiones antiguas no sustituyen silenciosamente estado más reciente.
- Definir quién reintenta, qué ocurre al agotar intentos y cómo un consumidor recupera su estado si perdió mensajes. El broker por sí solo no demuestra que todo cambio registrado fue publicado.
- No hay suscripción universal a datos privados. Los consumidores se declaran por necesidad de integración y autorización.

No se obliga a resolver una consulta directa mediante eventos. API, trabajo asíncrono y evento son modalidades distintas que pueden coexistir.

## 8. Errores y reintentos

- Formato propuesto: application/problem+json según RFC 9457, con extensiones code y requestId para el proyecto. Los errores no revelan secretos o contenido privado.
- Cada operación declara los códigos aplicables y sus consecuencias. Debe diferenciar entrada inválida, falta de autenticación, permiso insuficiente, conflicto de versión, fuente no disponible y datos insuficientes del negocio.
- El proveedor documenta qué errores son reintentables. Una respuesta de resultado vacío o «no encontrado en la bibliografía» no se confunde con una caída de la fuente.
- Para escrituras reintentables, declarar mecanismo de idempotencia y período de deduplicación. No se exige que una consulta sin efectos tenga el mismo mecanismo.
- Las operaciones sobre datos cambiantes declaran cómo evitan sobrescribir una versión nueva. Ejemplos posibles: versión esperada o precondición HTTP, a ratificar por operación.

## 9. Descripción para el agente

No toda operación administrativa o interna debe ser herramienta del modelo. El proveedor propone las operaciones expuestas; plataforma revisa y registra el subconjunto autorizado. El registro automático de cualquier endpoint no queda aprobado.

Por herramienta se declara: operationId de OpenAPI, alias, propósito, cuándo usarla, datos que debe pedir al estudiante, entradas/salidas, efectos, permisos, confirmación, modalidad y limitaciones que debe explicar. El adaptador al proveedor de IA reutiliza los esquemas; no reemplaza la validación del servicio.

El equipo del agente decide cómo orquestar llamadas, con límites de tiempo y pasos. Los servicios no necesitan adoptar ese framework ni recibir el historial completo de conversación. Toda solicitud expresa una operación definida, no la instrucción abierta «procesa este mensaje como quieras».

## 10. Estados de preparación y entrega mínima

| Estado | Qué está listo | Qué permite |
| --- | --- | --- |
| Registrado | ID, responsable y finalidad. | Identificar el servicio, no integrarlo todavía. |
| Interfaz declarada | Operaciones, esquemas, permisos y ejemplos sin ambigüedad. | Construir adaptadores y simular respuestas en paralelo al desarrollo. |
| Integrable | Contrato validado, entorno accesible y llamadas/pruebas acordadas. | Conectar proveedor y consumidor. |
| Verificado | Recorrido con datos representativos, errores y permisos comprobados. | Aceptar esa capacidad para la demostración. |

La granularidad de aprobación es la operación o recorrido: un servicio puede ofrecer una capacidad verificada y conservar otras reservadas. Declarar «pendiente» un campo obligatorio de una operación evita aprobar esa operación; no bloquea capacidades independientes ya completas.

Cada proveedor entrega al menos un ejemplo válido, uno con información insuficiente, uno de acceso denegado y uno de fuente indisponible cuando aplique. Las escrituras añaden reintento; los trabajos largos añaden seguimiento; las integraciones por eventos añaden duplicado y recuperación. No se exigen casos ajenos a lo que el servicio ofrece.

## 11. Decisiones de plataforma aún necesarias

Estas decisiones son compartidas y no requieren conocer los algoritmos internos de los grupos:

1. Asignar responsables de identidad, agente, recepción/seguimiento y entorno de integración.
2. Seleccionar y publicar la forma verificable de identidad y delegación entre servicios.
3. Ratificar las convenciones comunes y el mecanismo de confirmaciones.
4. Elegir transporte/broker y bindings solo para los recorridos que requieran mensajes.
5. Acordar entorno, direcciones y credenciales de integración; tiempos/límites por operación.
6. Acordar identificadores académicos compartidos y proveedor de cada dato consumido por más de un servicio.

Los equipos pueden desarrollar su lógica y simular interfaces mientras se resuelven esos puntos; la conexión real depende de que su contrato y el mecanismo común estén disponibles.

## 12. Referencias

- [Plantilla que completa cada proveedor](PLANTILLA_CONTRATO_SERVICIO.md).
- [Catálogo previo de propuestas por servicio](CONTRATOS_SERVICIOS_V0_1.md): ejemplos para negociar, no imposición de alcance.
- [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html), descripción de APIs HTTP.
- [AsyncAPI](https://www.asyncapi.com/docs/concepts/asyncapi-document), descripción del contrato de mensajes.
- [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html), errores HTTP estructurados.

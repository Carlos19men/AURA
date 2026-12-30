# Ficha de proveedor: g1.syncnotes

**Versión:** 0.1.3 - interfaz declarada de G1, alcance MVP aprobado, no implementada.  
**Marco:** [contrato común](../../CONTRATO_MARCO_INTEGRACION_V0_1.md). **Resumen:** [respuesta G1](../../RESPUESTA_CONTRATO_GRUPO_1.md).

## 1. Identificación

| Campo | Respuesta del proveedor |
| --- | --- |
| Servicio y nombre | g1.syncnotes - SyncNotes. |
| Equipo | Grupo 1. Responsable técnico y suplente pendientes de designación. |
| Estado | Interfaz declarada. Sin despliegue ni verificación funcional; compartición depende de pertenencias verificables. |
| Finalidad | Organizar material académico y responder con evidencia autorizada, conservando atribución y estructura. |
| Base relativa | /api/v1/syncnotes. Host y puerto se configuran por entorno; valores de integración por asignar. |
| OpenAPI | [syncnotes.openapi.json](syncnotes.openapi.json), OpenAPI 3.1.1. |
| Eventos | [grupo1.asyncapi.json](grupo1.asyncapi.json), AsyncAPI 3.0.0 lógico, sin transporte elegido. |

## 2. Oferta y límites

Se propone incorporación privada, listado y consulta de material; compartir por curso/sección/grupo; retirar acceso; generar guía; transcribir/sintetizar grabación. Para el MVP se aceptan PDF digitales, PDF escaneados mediante OCR y archivos Excel `.xlsx`; el soporte `.xls` queda reservado salvo compatibilidad demostrada. Todo material comienza privado. Publicar productos en Notion/Google Docs se documenta como reservado. La incorporación desde esos proveedores exige conexión autorizada y queda condicionada a su habilitación; PDF y Excel adjuntos son entradas autorizadas mediante `documentId`.

G1 mantiene material, fragmentos, autoría, ámbito, fuente, versiones, consultas y productos. Un proveedor de pertenencias acordado mantiene quién integra curso/sección/grupo; G4 es la contraparte propuesta, no una dependencia que este documento imponga unilateralmente. Una lectura autorizada no concede por sí sola derecho a republicar el aporte de otra persona.

La oferta no incluye directorio paralelo de grupos ni acceso universal a cualquier apunte. Revocar material bloquea nuevas consultas y los productos internos que dependan de él; no se promete borrar automáticamente copias ya publicadas fuera de la plataforma. Los metadatos mínimos son `documentId`, `ownerId`, `fileName`, `fileType`, `fileSize`, `courseId`, `academicPeriodId`, `materialType`, `visibility`, `source` y `createdAt`.

## 3. Operaciones declaradas

Cada esquema y ejemplo reside en OpenAPI. Las reglas de esta tabla y las siguientes completan la ficha por operación.

| operationId | Método/ruta relativa | Resultado / modalidad | Permiso / confirmación |
| --- | --- | --- | --- |
| syncnotes_incorporar_material | POST /materiales | 202; material inicialmente privado, luego ready o failed. | syncnotes:write / not_required para procesar material aportado con esa finalidad. |
| syncnotes_consultar_operacion | GET /operaciones/{operationId} | Estado y referencias autorizadas a resultados. | syncnotes:read / not_required; interno. |
| syncnotes_listar_materiales | GET /materiales | Página filtrada de fichas visibles. | syncnotes:read / not_required. |
| syncnotes_consultar_material | GET /materiales/{materialId} | Metadatos, ámbito, versión y fuente de un material visible. | syncnotes:read / not_required. |
| syncnotes_consultar_contenido | GET /materiales/{materialId}/contenido | Bloques estructurados; destino protegido de las citas. | syncnotes:read / not_required; ruta de contenido, no herramienta general. |
| syncnotes_consultar_apuntes | POST /consultas | Answer con citas o insufficient_evidence. | syncnotes:read / not_required. |
| syncnotes_compartir_material | PUT /materiales/{materialId}/audiencia | Material actualizado; verifica versión, autoría y audiencia. | syncnotes:share / explicit. |
| syncnotes_retirar_material | DELETE /materiales/{materialId} | Estado revoked inmediato; purga física posterior. | syncnotes:write / explicit. |
| syncnotes_generar_guia | POST /guias | 202; guía privada con fuentes y cuestionario si se solicita. | syncnotes:write / not_required para generación privada solicitada. |
| syncnotes_transcribir_audio | POST /transcripciones | 202; transcripción y opcional resumen, como productos privados distintos. | syncnotes:write / not_required para generación privada solicitada. |
| syncnotes_consultar_producto | GET /productos/{productId} | Producto autorizado y restricciones de fuentes vigentes. | syncnotes:read / not_required. |
| syncnotes_publicar_producto | POST /publicaciones | 202; acción externa con conexión autorizada. Reservada en esta versión. | syncnotes:publish / explicit. |

### Entrada, significado y autorización

- Los scopes propuestos se verifican junto con identidad del usuario, servicio y recurso. Tener syncnotes:read no concede acceso a todos los apuntes.
- MaterialInput indica documentId o proveedor/conexión/documento externo; no contiene contraseña ni token. Un proveedor externo no habilitado devuelve error de capacidad/dependencia; no se descarga una URL arbitraria elegida por el modelo.
- subjectId y periodId son obligatorios para incorporación; courseOfferingId y topic pueden ser null. Si no se conoce sección, no se inventa ni se publica en ella.
- La primera audiencia es private con scopeId=null. Para course/section/group, scopeId identifica el ámbito exacto y no puede ser null. Cambiar audiencia no cambia el propietario ni otorga administración global.
- Compartir exige permiso del autor/propietario y evidencia vigente de acceso/publicación en el ámbito. El contenido aportado puede tener autor distinto del cargador solo si la procedencia y autorización están documentadas. authorId no se inventa con el modelo.
- Si la autoridad de pertenencias no responde, una petición explícita a grupo/sección falla de forma controlada sin revelar material. Una consulta general puede devolver solo material privado autorizado y marcar cobertura parcial; no presenta eso como búsqueda completa del curso.
- Listas: limit 1-100, default 20, cursor opaco. Filtros subjectId, courseOfferingId, groupId y periodId se combinan con AND sobre el conjunto ya autorizado. Los optional fields de QueryInput se omiten si no se conocen, no se rellenan con identificadores ficticios.
- Pregunta: 1-2000 caracteres. Resultado answered requiere al menos una cita y respaldo verificable; insufficient_evidence lleva citas vacías y al menos una limitación. Este estado es un resultado de negocio 200, no una caída técnica.
- Cada cita contiene materialId/fragmentId/sourceVersion/authorId, título, ubicación y URL protegida; nunca una URL que permita saltar autorización. Los esquemas estructuran la evidencia; su correspondencia con cada afirmación necesita pruebas de contenido.
- Block mantiene kind, text, language/level cuando aplique y sourceLocator. Código conserva indentación; fórmulas su representación. No se afirma recuperación perfecta de un PDF que no contiene esos elementos de forma extraíble.
- Guías: 1-20 materiales del mismo subjectId, todos visibles y con uso derivado autorizado; resultado privado. Fusión conserva procedencia y contradicciones, sin inventar conceptos ausentes. La publicación a terceros requiere autorización sobre todas las fuentes derivadas; leer no equivale a poder republicar.
- Productos derivados mantienen comprobaciones de sus fuentes. Si una fuente se retira o revoca, la consulta del producto puede bloquearse o requerir regeneración con las fuentes restantes; en esta propuesta se bloquea hasta revisión/regeneración.
- Solo el propietario/permiso administrativo específico retira material. DELETE es retirada lógica, no garantía de purga instantánea. Los accesos nuevos se niegan aun si el evento de retirada se retrasa.

### Errores, reintentos y tiempos propuestos

Se usa data/meta para éxito y Problem Details para fallo. 401 sin identidad; 403 permiso o derecho de publicación insuficiente; 404 recurso no visible/no existente según política común; 409 versión/clave en conflicto o producto dependiente de fuente retirada; 410 código de confirmación vencido al retirar material; 413/415 límites/formato; 422 entrada incompatible; 429 límite; 503 dependencia/capacidad no disponible; 504 plazo excedido. Los detalles no exponen contenido ni la existencia de grupos privados.

Las escrituras y los inicios de procesamiento exigen Idempotency-Key (24 h propuestas). Las consultas POST /consultas no tienen efecto de negocio y no exigen esa clave. AudienceChange y retirada exigen expectedVersion; compartir/retirar/publicar también prueba de confirmación. La cabecera de confirmación por sí sola no valida autorización.

Presupuestos propuestos: consultas generales/listas 3000 ms; respuesta de apuntes 3500 ms; aceptación de trabajos 2000 ms; indexación PDF 120 s; guía 180 s; audio 1800 s. Estos tiempos y tamaños requieren ratificación y medición. Se conservan RNF-09/10 originales: el presupuesto interno no demuestra por sí solo el inicio de respuesta <2 s y final ≤4 s del buscador completo.

No se entrega una respuesta inventada para cumplir el plazo. Una fuente caída puede producir resultado parcial solo con evidencia aún autorizada; si no se puede verificar permiso, se excluye el material o se falla según el ámbito explícito solicitado.

## 4. Archivos y conservación

Propuesta inicial: apuntes PDF hasta 20 MiB/100 páginas; audio MP3/M4A/WAV hasta 100 MiB y 60 minutos. Límite de tamaño y duración se aplican ambos; un WAV de 60 minutos puede superar el tamaño y ser rechazado. DOCX de apuntes y otros formatos se conservan como ampliaciones por acordar, no se presume soporte.

Fuentes Google Docs/Notion: acceso por conexión/documento seleccionado y autorización vigente. El permiso se revisa antes de servir material compartido; si el conector no puede comprobarlo no se mantiene acceso por inercia. El mecanismo técnico de invalidación debe ratificarse antes de activar esos conectores.

Retención propuesta: apuntes incorporados y derivados mientras el propietario los mantenga activos; copias temporales de audio hasta 24 h después de estado terminal; originales de material retirado y sus fragmentos se purgan en hasta 24 h; metadatos mínimos de auditoría sin texto durante 30 días; estado de operaciones durante 7 días. Las consultas solo conservan identificadores/estado durante 7 días en G1, no la pregunta ni respuesta por defecto. La memoria del chat tiene otra política, a cargo de plataforma.

El almacenamiento común debe aplicar también estas decisiones al original bajo su custodia; G1 no promete borrar un archivo que otro componente controla sin contrato de eliminación. No se envían archivos completos al modelo indiscriminadamente: cada operación define el contenido mínimo necesario y su proveedor debe respetar la política acordada.

## 5. Trabajos asíncronos

Flujo para incorporación/guías/audio: queued -> processing -> succeeded o failed. No se expone cancelación en esta versión. needs_input queda reservado del esquema común para este servicio; si la entrada necesita aclaración se rechaza antes de aceptar con 422 o falla con detalle estructurado si solo puede detectarse durante procesamiento.

202 contiene operationId y statusUrl. El estado incluye resultRefs a materiales/productos y expiresAt; GET /productos o /materiales requiere autorización actual, aunque se conozca operationId. Audio con síntesis genera referencias a dos productos: transcripción y resumen, sin confundirlos. No se afirma que ya están publicados por terminar el procesamiento.

La publicación externa reservada requiere resolver permisos de conexión, derecho de republicación y deduplicación con el destino. Antes de habilitarla se acuerda comportamiento ante caída después de que el proveedor externo creó el documento: no repetir ciegamente.

## 6. Mensajes

| Tipo | Significado / consumidores propuestos |
| --- | --- |
| syncnotes.material.indexado.v1 | Material ready. Plataforma informa al propietario; otros consumidores solo si el ámbito lo permite. |
| syncnotes.material.audiencia-actualizada.v1 | Cambio persistido de ámbito. Invalida decisiones previas de acceso; no difunde el contenido. |
| syncnotes.material.retirado.v1 | Acceso retirado. Consumidores invalidan enlaces/cachés que dependan del recurso. |
| syncnotes.guia.generada.v1 | Producto privado listo para consulta autorizada. |
| syncnotes.transcripcion.completada.v1 | Transcripción/productos privados listos; no implica publicación. |
| syncnotes.publicacion.completada.v1 | Reservado, solo tras confirmación efectiva del destino externo. |
| comunidades.pertenencia.actualizada.v1 (consumo tentativo) | Invalida cachés de acceso. Nombre, esquema y productor deben ser aceptados por G4 o el proveedor designado. |

AsyncAPI define sobre y ejemplos; canal lógico no equivale a configuración de broker. resourceId/version identifican material/producto; no hay texto de apuntes, listas de miembros ni tokens en eventos. La autorización protege suscripciones y las consultas posteriores.

Propuesta: registro de eventos 7 días, entrega reintentable hasta 24 h, deduplicación por eventId y rechazo de versiones antiguas. Consumidor fuera de ventana reconstruye mediante API autorizada. Transporte, cola de fallos y reconciliación se acuerdan con plataforma. La consulta nunca espera un evento de pertenencia para negar acceso que ya se sabe revocado.

## 7. Exposición al agente

OpenAPI marca herramientas candidatas. Plataforma revisa el catálogo antes de activarlas; administración/contenido bruto/seguimiento no se exponen como herramientas generales. Casos: «consulta apuntes de mi materia», «comparte este material con mi grupo», «haz una guía» o «transcribe esta clase».

El agente pregunta materia/período cuando falten; no selecciona audiencia pública por defecto. Confirma compartir/retirar/publicar mediante la política común y comunica plazos/limitaciones. Generar un producto privado no publica automáticamente en el curso. G1 necesita argumentos concretos, no el historial completo del estudiante.

## 8. Evidencia y aprobación

| Caso de aceptación propuesto | Resultado esperado al existir implementación |
| --- | --- |
| Aporte privado | Solo propietario autorizado lo encuentra; no aparece en búsqueda ajena. |
| Pregunta con evidencia | answered, citas trazables y atribución correcta; comprobar respaldo semántico aparte del esquema. |
| Pregunta sin evidencia | insufficient_evidence, sin referencias inventadas. |
| Compartir sin pertenencia verificable | No publica ni revela material; error/pendiente explícito. |
| Retirar material | Nuevas lecturas y productos dependientes bloqueados, aunque la notificación esté pendiente. |
| Repetir clave o usar versión antigua | No duplica material/producto; conflicto cuando corresponda. |
| Fuente o autoridad caída | Resultado parcial seguro o error; nunca fuga por caché de permiso obsoleta. |
| Código, fórmulas y audio | Corpus compara formato/transcripción/productos separados y tiempos de recepción. |

Ejemplos y esquemas están en OpenAPI. Pendientes antes de aprobación: responsables, identidad, almacenamiento/retención, proveedor de pertenencias, límites, evaluación RNF y conectores. Publicación externa sigue reservada hasta cerrar sus condiciones. No hay pruebas HTTP reales ni métricas de IA por el mero hecho de entregar esta ficha.

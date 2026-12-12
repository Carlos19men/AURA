# Backlog API Grupo 1 - delegación a desarrolladores

**Versión:** 0.2 - 2026-12-06. **Estado:** propuesta para validar; no se implementa ni inicializa nada.  
**Modo:** equipo humano. Sin presupuesto de tokens, máximo de diff, allowlist de archivos ni obligación de una tarea por sesión. Los desarrolladores estiman esfuerzo cuando se acuerde.  
**Contratos:** [respuesta de G1](RESPUESTA_CONTRATO_GRUPO_1.md), [SyncAcademia](contratos/grupo1/SYNCACADEMIA.md), [SyncNotes](contratos/grupo1/SYNCNOTES.md) y sus OpenAPI/AsyncAPI. Fichas aún propuestas, no aprobadas ni implementadas.

## 1. Qué base debe construirse

Implementar una API no incluye implícitamente que alguien entregue su contenedor, persistencia, permisos y pruebas. Esos resultados se hacen explícitos en este backlog.

| Base de G1 | Quién la entrega | Límite |
| --- | --- | --- |
| Aplicación backend con módulos SyncAcademia/SyncNotes y salud/configuración | G1 | Un proceso modular inicial es suficiente; no se exigen dos servidores. |
| Dockerfile y Compose del proveedor | G1 | Deben incorporarse al entorno común sin depender de rutas personales. |
| Persistencia propia, migraciones y credencial | G1 | Puede usar el motor físico local acordado, pero no las tablas de plataforma. |
| Validación HTTP, errores y trazabilidad | G1 | Se sigue contrato; no se implementa el agente. |
| Verificación de identidad/permisos/confirmaciones | G1 consume mecanismo común | El chat autentica; la API vuelve a autorizar. |
| Trabajos asíncronos y acceso acotado a documentos | G1 | La plataforma recibe archivos y conserva conversación; G1 procesa y mantiene sus trabajos. |
| Publicador de eventos y recuperación | G1 | La plataforma administra el broker compartido; G1 no necesita otro broker por defecto. |
| Pruebas, retención y documentación de arranque | G1 | Evidencia proporcional y criterios del contrato. |

El repositorio, red/puertos comunes, identidad compartida, Gemini del agente, recepción del chat y broker común corresponden a plataforma. El cliente de Gemini que eventualmente use SyncNotes para sintetizar es una responsabilidad distinta de la orquestación del chat; puede usar un adaptador compartido si se acuerda, sin mezclar permisos o historial.

No se necesita introducir Redis, otro login o un servicio de almacenamiento independiente de G1 por defecto. Si el procesamiento requiere trabajadores separados, G1 puede ejecutar la misma imagen en rol API/worker y justificarlo; no se impone antes de conocer la carga.

## 2. Organización y decisiones previas

Roles propuestos: G1-I base/integración; G1-A SyncAcademia; G1-N SyncNotes. Asignar personas sin presuponer nombres. Cada tarea tiene prioridad Alta propuesta y estado **Propuesto para validación**. G1-12 queda condicionada al proveedor de pertenencias; G1-16 al transporte ratificado. No estar bloqueado conceptualmente no equivale a estar implementado.

Antes de iniciar: ratificar lenguaje/framework interno de G1, contratos/valores de archivo y retención, catálogo académico y forma verificable de identidad/consentimiento. Las referencias DEC/CHAT del backlog común siguen siendo dependencias externas. Se pueden utilizar dobles para avanzar, etiquetados; aprobar integración real requiere proveedor real.

Se conservan G1-01..16, refinando sus límites. G1-17..23 separan bases antes implícitas y verificación. G1-01 ya no absorbe todo el despliegue: imagen en G1-17 y datos en G1-18. Esta propuesta reemplaza la vista G1 del plan anterior, no los trabajos del chat.

## 3. Resumen delegable

| ID | Tarea | Responsable | Depende de G1 | Aceptación resumida |
| --- | --- | --- | --- | --- |
| G1-01 | Crear el host de la API modular | G1-I | — | El proceso inicia con configuración válida y /health responde sin datos sensibles; errores de configuración son explícitos. |
| G1-17 | Empaquetar la API en Docker | G1-I | G1-01 | La imagen se construye desde el monorepo y arranca en la red acordada; no contiene secretos ni depende de rutas personales del desarrollador. |
| G1-18 | Preparar persistencia propia y migraciones | G1-I | G1-01 | Migraciones repetibles preparan los datos de ambos módulos; reiniciar conserva registros y la credencial no permite leer tablas de plataforma. |
| G1-19 | Comprobar contrato HTTP y errores uniformes | G1-I | G1-01 | Ejemplos válidos coinciden con OpenAPI; entrada inválida produce el error declarado; requestId identifica llamadas sin registrar secretos. |
| G1-02 | Validar identidad, permisos y confirmación | G1-I | G1-19 | No se acepta un studentId elegido por el modelo; usuario ajeno no accede a recursos; una confirmación no sirve para otra acción o versión. |
| G1-20 | Controlar versiones e idempotencia de escrituras | G1-I | G1-18, G1-02 | Reintento de la misma escritura no duplica efecto; misma clave con distinto contenido y versión antigua generan conflicto sin sobrescribir. |
| G1-03 | Gestionar trabajos asíncronos de G1 | G1-I | G1-18, G1-02, G1-20 | Inicio devuelve 202 y referencia consultable; el propietario recupera estado tras reinicio; un fallo nunca aparece como trabajo completado. |
| G1-04 | Acceder a documentos por referencia autorizada | G1-I | G1-02 | Solo se obtiene el archivo autorizado; se rechazan tamaño/formato inválidos y acceso ajeno; no se descarga una URL arbitraria del modelo. |
| G1-05 | Mantener referencias académicas y espacios | G1-A | G1-18, G1-20 | Administrador autorizado crea/corrige una referencia versionada; estudiante no lo hace; la fuente no se presenta como certificación oficial por cargarla. |
| G1-06 | Extraer el borrador de un horario PDF | G1-A | G1-03, G1-04 | El corpus de prueba produce los datos esperados; los campos ilegibles se señalan y no se publican como ciertos; el estudiante puede revisar el borrador. |
| G1-07 | Confirmar carga personal | G1-A | G1-06, G1-20 | Confirmación válida crea una sola carga; reintento no duplica y modificación personal no afecta a terceros; sustitución del período se comunica según contrato. |
| G1-08 | Consultar agenda y evaluaciones | G1-A | G1-18, G1-02, G1-05 | Devuelve datos autorizados e intervalos coherentes; ausencia de datos y cobertura parcial se distinguen; no se filtran evaluaciones de otra sección. |
| G1-09 | Consultar laboratorios y biblioteca | G1-A | G1-05 | La respuesta conserva fuente/vigencia e indica confirmación presencial; una referencia vencida no se presenta como disponibilidad actual garantizada. |
| G1-10 | Incorporar apuntes privados | G1-N | G1-03, G1-04 | El aporte empieza privado, con materia/período y fuente; no se inventan sección ni fórmulas ausentes; errores de extracción son visibles. |
| G1-11 | Consultar fichas y contenido autorizado | G1-N | G1-10, G1-02 | Solo aparece material visible; ficha y contenido aplican el mismo permiso y conservan fuente/versión; conocer un ID no concede acceso. |
| G1-12 | Compartir por curso, sección o grupo | G1-N | G1-11, G1-20 | Audiencia y versión se validan; si falta autoridad de pertenencias no se concede acceso; no hay herencia automática entre niveles. |
| G1-13 | Retirar material y controlar derivados | G1-N | G1-11, G1-20 | Nuevos accesos se deniegan tras retirada incluso si el evento se demora; reintento no restaura acceso y se aplica la retención acordada. |
| G1-14 | Recuperar fragmentos pertinentes y permitidos | G1-N | G1-11 | Corpus permite comprobar fragmentos pertinentes y sus localizadores; material ajeno nunca llega a la fase de generación; falta de evidencia se explicita. |
| G1-15 | Responder con citas o declarar insuficiencia | G1-N | G1-14 | answered incluye citas/autoría verificables; insufficient_evidence no inventa referencias; una cuota/fuente caída no se confunde con respuesta académica válida. |
| G1-16 | Publicar cambios de dominio recuperables | G1-I | G1-18, G1-20, G1-17 | Cada cambio usa eventId/versión; reintento no duplica efectos del consumidor y se recuperan fallos entre guardar/publicar; no se transmiten archivos ni secretos. |
| G1-21 | Acreditar integración HTTP y Docker de G1 | G1 completo | G1-07, G1-08, G1-09, G1-15, G1-17 | Desde instalación limpia se demuestran importación/agenda, recursos y apuntes con permisos; se documenta qué sigue simulado y se conservan datos tras reinicio. |
| G1-22 | Aplicar retención y limpieza de datos | G1-I | G1-03, G1-04, G1-13 | Se elimina lo vencido dentro del plazo y se conserva lo activo permitido; la operación es repetible y no borra archivos de otro dominio. |
| G1-23 | Comprobar degradación y objetivos de calidad | G1 completo | G1-21, G1-22 | Se informa resultado contra criterios ratificados y límites del entorno local; no se declara SLA/precisión por tener Docker ni por validar JSON. |

## 4. Fichas de tareas

### G1-01 - Crear el host de la API modular

**Objetivo:** Arranque, configuración y salud; separar SyncAcademia y SyncNotes lógicamente.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Arranque, configuración y salud; separar SyncAcademia y SyncNotes lógicamente.  
**No incluye:** Lógica académica y frontend.  
**Dependencias internas:** ninguna; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** El proceso inicia con configuración válida y /health responde sin datos sensibles; errores de configuración son explícitos.  
**Evidencia de entrega:** Prueba de arranque y salud.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-17 - Empaquetar la API en Docker

**Objetivo:** Dockerfile, contexto de build y archivo Compose del proveedor.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Dockerfile, contexto de build y archivo Compose del proveedor.  
**No incluye:** Contenedores del chat y despliegue cloud.  
**Dependencias internas:** G1-01; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** La imagen se construye desde el monorepo y arranca en la red acordada; no contiene secretos ni depende de rutas personales del desarrollador.  
**Evidencia de entrega:** Build limpio, petición HTTP desde otro contenedor y revisión de imagen/configuración.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-18 - Preparar persistencia propia y migraciones

**Objetivo:** Modelo de datos de G1, migraciones y acceso con credencial propia; PostgreSQL es la propuesta por ratificar.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Modelo de datos de G1, migraciones y acceso con credencial propia; PostgreSQL es la propuesta por ratificar.  
**No incluye:** Diseñar o administrar bases de otros grupos.  
**Dependencias internas:** G1-01; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Migraciones repetibles preparan los datos de ambos módulos; reiniciar conserva registros y la credencial no permite leer tablas de plataforma.  
**Evidencia de entrega:** Migración sobre base vacía, prueba de reinicio y acceso denegado entre dominios.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-19 - Comprobar contrato HTTP y errores uniformes

**Objetivo:** Validación de entradas/salidas y respuestas data/meta o Problem Details.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Validación de entradas/salidas y respuestas data/meta o Problem Details.  
**No incluye:** Elegir herramientas del agente o modificar el contrato de otros equipos.  
**Dependencias internas:** G1-01; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Ejemplos válidos coinciden con OpenAPI; entrada inválida produce el error declarado; requestId identifica llamadas sin registrar secretos.  
**Evidencia de entrega:** Pruebas de contrato y peticiones válida/inválida.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-02 - Validar identidad, permisos y confirmación

**Objetivo:** Verificar contexto del servicio/estudiante y autorización por recurso según acuerdo común.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Verificar contexto del servicio/estudiante y autorización por recurso según acuerdo común.  
**No incluye:** Implementar otro login Google o emitir la identidad global.  
**Dependencias internas:** G1-19; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** No se acepta un studentId elegido por el modelo; usuario ajeno no accede a recursos; una confirmación no sirve para otra acción o versión.  
**Evidencia de entrega:** Pruebas con contexto válido, inválido, expirado, ajeno y confirmación no correspondiente.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-20 - Controlar versiones e idempotencia de escrituras

**Objetivo:** Comportamiento compartido para claves repetidas, contenido y expectedVersion.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Comportamiento compartido para claves repetidas, contenido y expectedVersion.  
**No incluye:** Un sistema genérico para toda la plataforma.  
**Dependencias internas:** G1-18, G1-02; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Reintento de la misma escritura no duplica efecto; misma clave con distinto contenido y versión antigua generan conflicto sin sobrescribir.  
**Evidencia de entrega:** Pruebas de repetición y conflicto, incluidas escrituras concurrentes representativas.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-03 - Gestionar trabajos asíncronos de G1

**Objetivo:** Estados, expiración y consulta de trabajos de ambas APIs.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Estados, expiración y consulta de trabajos de ambas APIs.  
**No incluye:** Guardar el historial del chat o procesar trabajos de otros grupos.  
**Dependencias internas:** G1-18, G1-02, G1-20; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Inicio devuelve 202 y referencia consultable; el propietario recupera estado tras reinicio; un fallo nunca aparece como trabajo completado.  
**Evidencia de entrega:** Prueba de seguimiento, fallo, acceso ajeno y reinicio.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-04 - Acceder a documentos por referencia autorizada

**Objetivo:** Consumir documentId desde el almacenamiento acordado y validar finalidad/formato/límites.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Consumir documentId desde el almacenamiento acordado y validar finalidad/formato/límites.  
**No incluye:** Crear la carga del chat o compartir todo el volumen de archivos indiscriminadamente.  
**Dependencias internas:** G1-02; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Solo se obtiene el archivo autorizado; se rechazan tamaño/formato inválidos y acceso ajeno; no se descarga una URL arbitraria del modelo.  
**Evidencia de entrega:** Pruebas contra el puerto documental con casos válido, denegado y límite excedido.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-05 - Mantener referencias académicas y espacios

**Objetivo:** Mantenimiento administrativo de evaluaciones, fechas y recursos con respaldo y vigencia.  
**Responsable:** G1-A. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Mantenimiento administrativo de evaluaciones, fechas y recursos con respaldo y vigencia.  
**No incluye:** Construir pantalla administrativa o reservas reales.  
**Dependencias internas:** G1-18, G1-20; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Administrador autorizado crea/corrige una referencia versionada; estudiante no lo hace; la fuente no se presenta como certificación oficial por cargarla.  
**Evidencia de entrega:** Peticiones administrativas, acceso denegado y conflicto de versión.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-06 - Extraer el borrador de un horario PDF

**Objetivo:** Extraer clases del PDF digital acordado y señalar ambigüedades.  
**Responsable:** G1-A. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Extraer clases del PDF digital acordado y señalar ambigüedades.  
**No incluye:** OCR avanzado, Calendar y cálculo de estudio.  
**Dependencias internas:** G1-03, G1-04; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** El corpus de prueba produce los datos esperados; los campos ilegibles se señalan y no se publican como ciertos; el estudiante puede revisar el borrador.  
**Evidencia de entrega:** Comparación de borradores contra resultados esperados y caso PDF inválido.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-07 - Confirmar carga personal

**Objetivo:** Aceptar/corregir el borrador y mantener carga por estudiante/período.  
**Responsable:** G1-A. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Aceptar/corregir el borrador y mantener carga por estudiante/período.  
**No incluye:** Cambiar calendarios institucionales o agendas ajenas.  
**Dependencias internas:** G1-06, G1-20; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Confirmación válida crea una sola carga; reintento no duplica y modificación personal no afecta a terceros; sustitución del período se comunica según contrato.  
**Evidencia de entrega:** Pruebas de confirmación, repetición y aislamiento entre estudiantes.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-08 - Consultar agenda y evaluaciones

**Objetivo:** Consultas de intervalo/período y evaluación, con versión y fuente.  
**Responsable:** G1-A. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Consultas de intervalo/período y evaluación, con versión y fuente.  
**No incluye:** Calcular esfuerzo o disponibilidad personal no suministrada.  
**Dependencias internas:** G1-18, G1-02, G1-05; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Devuelve datos autorizados e intervalos coherentes; ausencia de datos y cobertura parcial se distinguen; no se filtran evaluaciones de otra sección.  
**Evidencia de entrega:** Peticiones de consulta con datos, vacías, parciales y no autorizadas.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-09 - Consultar laboratorios y biblioteca

**Objetivo:** Filtros, paginación, equipamiento, franjas habilitadas y condiciones.  
**Responsable:** G1-A. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Filtros, paginación, equipamiento, franjas habilitadas y condiciones.  
**No incluye:** Reservas, aforo en vivo o catálogo bibliográfico de G2.  
**Dependencias internas:** G1-05; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** La respuesta conserva fuente/vigencia e indica confirmación presencial; una referencia vencida no se presenta como disponibilidad actual garantizada.  
**Evidencia de entrega:** Pruebas de filtros, referencia vencida y advertencia orientativa.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-10 - Incorporar apuntes privados

**Objetivo:** Extraer/clasificar material autorizado conservando autoría y estructura recuperable.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Extraer/clasificar material autorizado conservando autoría y estructura recuperable.  
**No incluye:** Conectores externos no habilitados y publicación automática.  
**Dependencias internas:** G1-03, G1-04; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** El aporte empieza privado, con materia/período y fuente; no se inventan sección ni fórmulas ausentes; errores de extracción son visibles.  
**Evidencia de entrega:** Documento de ensayo con texto/código/fórmulas y comprobación de privacidad.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-11 - Consultar fichas y contenido autorizado

**Objetivo:** Listado, ficha y bloques de contenido con filtros/paginación.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Listado, ficha y bloques de contenido con filtros/paginación.  
**No incluye:** Gestión de grupos y recuperación de evidencia de todo el repositorio sin permisos.  
**Dependencias internas:** G1-10, G1-02; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Solo aparece material visible; ficha y contenido aplican el mismo permiso y conservan fuente/versión; conocer un ID no concede acceso.  
**Evidencia de entrega:** Pruebas de filtros, contenido estructurado y aislamiento.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-12 - Compartir por curso, sección o grupo

**Objetivo:** Cambiar audiencia con consentimiento del autor y pertenencia comprobada.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación / condicionado a pertenencias.  
**Incluye:** Cambiar audiencia con consentimiento del autor y pertenencia comprobada.  
**No incluye:** Implementar comunidades o acreditar matrícula por inferencia.  
**Dependencias internas:** G1-11, G1-20; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Audiencia y versión se validan; si falta autoridad de pertenencias no se concede acceso; no hay herencia automática entre niveles.  
**Evidencia de entrega:** Prueba con autoridad aceptada; un doble solo demuestra lógica aislada, no integración real con G4.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-13 - Retirar material y controlar derivados

**Objetivo:** Retirada lógica y bloqueo de acceso a material/productos internos afectados.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Retirada lógica y bloqueo de acceso a material/productos internos afectados.  
**No incluye:** Eliminar automáticamente copias publicadas fuera de la plataforma.  
**Dependencias internas:** G1-11, G1-20; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Nuevos accesos se deniegan tras retirada incluso si el evento se demora; reintento no restaura acceso y se aplica la retención acordada.  
**Evidencia de entrega:** Pruebas de retirada, acceso posterior y dependencias internas.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-14 - Recuperar fragmentos pertinentes y permitidos

**Objetivo:** Seleccionar evidencia de apuntes bajo filtros y permiso vigente; G1 elige la estrategia interna.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Seleccionar evidencia de apuntes bajo filtros y permiso vigente; G1 elige la estrategia interna.  
**No incluye:** Elegir un motor de búsqueda para todos los equipos.  
**Dependencias internas:** G1-11; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Corpus permite comprobar fragmentos pertinentes y sus localizadores; material ajeno nunca llega a la fase de generación; falta de evidencia se explicita.  
**Evidencia de entrega:** Evaluación de recuperación con preguntas conocidas, ausencia y material no autorizado.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-15 - Responder con citas o declarar insuficiencia

**Objetivo:** Sintetizar exclusivamente desde la evidencia recuperada y devolver estado estructurado.  
**Responsable:** G1-N. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Sintetizar exclusivamente desde la evidencia recuperada y devolver estado estructurado.  
**No incluye:** Orquestador global del chat y conocimiento externo sin fuente.  
**Dependencias internas:** G1-14; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** answered incluye citas/autoría verificables; insufficient_evidence no inventa referencias; una cuota/fuente caída no se confunde con respuesta académica válida.  
**Evidencia de entrega:** Revisión de respuestas del corpus, pruebas de error y medición del tiempo según RNF acordado.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-16 - Publicar cambios de dominio recuperables

**Objetivo:** Cliente del broker, registro recuperable de publicaciones y eventos solo de funciones implementadas.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación / condicionado al broker.  
**Incluye:** Cliente del broker, registro recuperable de publicaciones y eventos solo de funciones implementadas.  
**No incluye:** Administrar el RabbitMQ común o implementar consumidores de otros equipos.  
**Dependencias internas:** G1-18, G1-20, G1-17; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Cada cambio usa eventId/versión; reintento no duplica efectos del consumidor y se recuperan fallos entre guardar/publicar; no se transmiten archivos ni secretos.  
**Evidencia de entrega:** Prueba con broker acordado, interrupción de entrega y mensajes repetidos.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-21 - Acreditar integración HTTP y Docker de G1

**Objetivo:** Pruebas de aceptación del proveedor y guía de arranque.  
**Responsable:** G1 completo. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Pruebas de aceptación del proveedor y guía de arranque.  
**No incluye:** Aprobar el chat o las APIs de otros grupos por cuenta propia.  
**Dependencias internas:** G1-07, G1-08, G1-09, G1-15, G1-17; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Desde instalación limpia se demuestran importación/agenda, recursos y apuntes con permisos; se documenta qué sigue simulado y se conservan datos tras reinicio.  
**Evidencia de entrega:** Informe breve, ejemplos HTTP y demostración reproducible con el integrador.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-22 - Aplicar retención y limpieza de datos

**Objetivo:** Expiración de temporales, resultados y contenido retirado según política ratificada.  
**Responsable:** G1-I. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Expiración de temporales, resultados y contenido retirado según política ratificada.  
**No incluye:** Borrar el almacenamiento común sin un contrato que lo autorice.  
**Dependencias internas:** G1-03, G1-04, G1-13; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Se elimina lo vencido dentro del plazo y se conserva lo activo permitido; la operación es repetible y no borra archivos de otro dominio.  
**Evidencia de entrega:** Prueba con tiempos controlados y contenido activo/vencido de distintos propietarios.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

### G1-23 - Comprobar degradación y objetivos de calidad

**Objetivo:** Medir extracción, fidelidad documental y tiempos; probar indisponibilidad y reintentos.  
**Responsable:** G1 completo. **Prioridad:** Alta propuesta. **Estado:** Propuesto para validación.  
**Incluye:** Medir extracción, fidelidad documental y tiempos; probar indisponibilidad y reintentos.  
**No incluye:** Pruebas irrelevantes o objetivos numéricos nuevos no acordados.  
**Dependencias internas:** G1-21, G1-22; aplicar además los acuerdos externos de §5.  
**Criterios de aceptación:** Se informa resultado contra criterios ratificados y límites del entorno local; no se declara SLA/precisión por tener Docker ni por validar JSON.  
**Evidencia de entrega:** Corpus, mediciones y prueba de caída, con defectos pendientes visibles.  
**Contrato:** marco y fichas G1, cláusulas aplicables al objetivo. Si requieren cambiar la interfaz se revisa el contrato antes de integrar.

## 5. Dependencias externas específicas

| Tarea | Lo que necesita de plataforma/otro proveedor |
| --- | --- |
| G1-01/17 | Estructura de workspace, versión de runtime y red/puertos acordados; no se necesita terminar el chat. |
| G1-18 | Motor/credencial propia y acuerdo sobre propiedad de datos; migraciones de G1 no crean tablas del chat. |
| G1-02/20 | Contrato de identidad y prueba verificable de consentimiento; firma, vencimiento y replay no se resuelven confiando en cabeceras arbitrarias. |
| G1-04/06/10 | Entrega y recuperación autorizada de documentId; en ensayo puede usarse doble contractual. |
| G1-05/07/12/13 | Confirmaciones comprobables; la pantalla que las obtiene es de plataforma. |
| G1-08/12/14 | Catálogo/pertenencias cuando se consulte contenido compartido; contexto declarado no acredita matrícula. |
| G1-12 | Autoridad de pertenencias vigente por curso/sección/grupo; G4 es contraparte propuesta por ratificar. |
| G1-15 | Estrategia de generación y cuota/privacidad acordadas; si usa Gemini, clave solo en backend y ejemplos sintéticos para ensayo. |
| G1-16 | Broker, credenciales, bindings, suscriptores y política de recuperación. |
| G1-21/23 | Integrador y corpus/umbrales aceptados. Un proveedor puede probar su API antes de que termine la UI del chat. |

## 6. Orden de entregas

| Entrega | Resultado | Tareas |
| --- | --- | --- |
| Base técnica | API arranca en Docker, conserva datos y aplica contrato/identidad. | G1-01/17/18/19/02/20/03; orden interno según dependencias. |
| Consulta académica | Referencias, agenda y recursos accesibles con permisos. | G1-05/08/09. |
| Horario personal | Documento autorizado produce borrador y carga confirmada. | G1-04/06/07. |
| Apuntes privados | Aporte, lectura y pregunta con evidencia. | G1-10/11/14/15. |
| Colaboración y ciclo de datos | Compartición si existe autoridad, retirada, limpieza y cambios por eventos. | G1-12/13/16/22; no bloquear la demostración privada por falta de G4. |
| Aceptación del proveedor | Recorridos reales, defectos/mediciones y arranque reproducible. | G1-21/23. |

No son sprints con fechas. G1-A y G1-N pueden avanzar en paralelo una vez disponibles sus bases. G1-21 puede validar primero las rutas privadas mientras G1-12 siga condicionada.

## 7. Ampliaciones reservadas y trazabilidad

Se conserva la reserva de Canvas/Secretaría, Google Calendar, OCR/planes DOCX/HTML, Notion/Drive, audio, guías, publicación externa y conexiones con G3/G4. No se eliminan del proyecto: están en EXT-01..12 del [backlog común](BACKLOG_CHAT_Y_GRUPO_1_V0_1.md) y en la cobertura RF/RNF de la respuesta G1.

Las 20 operaciones propuestas siguen trazadas: salud/configuración y bases no son nuevos objetivos académicos; permiten cumplir las interfaces. Guías, transcripciones y publicaciones no se declaran entregadas por implementar el núcleo privado. RF-12/13 y la frontera de planificación siguen pendientes de acuerdo G1-G3.

La evaluación debe conservar RNF-01..13 aplicables: medir antes de afirmar exactitud, fidelidad, latencia o disponibilidad. Docker local no garantiza SLA 99,5 % ni ocupación real de espacios. La validación estructural de JSON no sustituye pruebas de API.

## 8. Qué validar ahora

Aprobar separación de bases, asignar personas, ratificar alcance inicial y condiciones externas, y estimar con el equipo. No se pide conocer previamente archivos concretos o cantidad de líneas. Una tarea se divide si mezcla entregables independientes o necesita más claridad, no por límites propios de un modelo de IA.


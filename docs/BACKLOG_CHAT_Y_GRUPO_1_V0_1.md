# Backlog propuesto: plataforma común y APIs del Grupo 1

> **Borrador histórico (06-12-2026), no backlog vigente.** Los `CHAT-*` de este documento son referencias provisionales: aquí CHAT-11 significa adjuntar documentos, mientras que [AUR-73](https://linear.app/aura-compunube-proyecto-2/issue/AUR-73) asigna CHAT-11 a consultar datos académicos o recursos. Para nuevas tareas usar [correspondencia actual](ESTADO_IMPLEMENTACION.md) y criterios de Linear, no las dependencias de esta propuesta.

**Versión:** 0.1 - 2026-12-06. **Estado:** borrador para validación; ninguna tarea iniciada.  
**Entrega actual:** planificación documental. No autoriza todavía crear Git, ramas, código o contenedores.  
**IDs:** referencias provisionales de revisión, no convención de ejecución adoptada. No se crean PROTOCOL/STATE/CURRENT ni estructura de ejecución.

## 1. Base propuesta para la primera entrega

- Desarrollo y demostración local con Docker Compose. Gemini continúa siendo una API externa: funcionamiento local no equivale a funcionamiento sin Internet.
- Tú eres responsable de plataforma común/PM. G1 implementa sus servicios; G2-G4 definen los suyos y no reciben tareas internas de este backlog.
- Monorepo propuesto con apps/chat-web, apps/chat-api y services/grupo1; se reservan carpetas de otros equipos sin implementar su lógica. contratos/ sigue siendo fuente documental; no se duplican esquemas incompatibles.
- Cliente React/TypeScript/Vite; backend común NestJS/TypeScript; PostgreSQL y adaptador de Gemini. G1 ratifica sus tecnologías internas antes de abrir tareas de implementación. Cada proveedor conserva sus datos.
- Se proponen ramas main, develop, chat y api/grupo1..4. Son ramas del repositorio completo; las responsabilidades se delimitan por carpeta y revisión. No son ambientes ni servidores. Git y ramas se crearán solo tras aprobación de la base.
- Red Compose por nombres de servicio y URLs configurables. El navegador no resuelve los nombres internos de Docker: entra por puertos/proxy publicados. No se usa localhost para alcanzar otro contenedor.
- Primer entorno integrado: todos los contenedores en una máquina anfitriona acordada. Desarrollo separado por equipo es posible; integración desde varios equipos requiere URLs LAN/VPN y configuración explícita, no la red bridge de una única máquina.
- La máquina debe dimensionarse con mediciones: cliente + backend común + cuatro aplicaciones de grupos + bases, almacenamiento y broker no equivalen a solo cuatro contenedores. Ocho servicios lógicos pueden vivir en cuatro aplicaciones de dominio.
- Una instancia física PostgreSQL puede alojar bases/usuarios separados en local si los equipos lo acuerdan. Ningún proveedor accede directamente a las tablas del otro; tener un monorepo no implica una base compartida de negocio.
- Archivos privados pueden conservarse inicialmente en volumen local detrás de un puerto de almacenamiento; acceso por documentId y permisos. No se presupone almacenamiento efímero para documentos persistentes.
- RabbitMQ es candidato para los eventos acordados, sin MCP. Las llamadas rápidas y seguimiento de trabajos usan HTTP. No se obliga a ejecutar todo mediante eventos ni a hospedar Gemini localmente.
- Cargas, consultas y pruebas aisladas usan ejemplos/dobles identificados como tales. La aceptación integrada requiere APIs reales; la validación de JSON ya realizada no demuestra funcionamiento.

## 2. Objetivo mínimo verificable

1. Estudiante autenticado conversa con Gemini y consulta referencias académicas/espacios mediante G1.
2. Adjunta horario PDF, revisa extracción, confirma y consulta agenda sin duplicados.
3. Incorpora apuntes privados y obtiene una respuesta con citas o declaración de falta de evidencia.
4. Administrador mantiene referencias con fuente y versión sin dar permisos globales al estudiante.
5. Reinicio de contenedores conserva registros; un cambio real de G1 puede notificarse por eventos, sin duplicados.

Compartir con grupos reales se habilita después de disponer de autoridad de pertenencias aceptada. Mientras tanto se acepta la ruta privada y la interfaz de permisos puede probarse con dobles; no se declara cumplida la colaboración real con G4.

Esta es una propuesta de entrega incremental, no una eliminación de requisitos originales. Audio, guías, conectores y colaboración con otros grupos siguen reservados y requieren una ola posterior ratificada.

## 3. Responsables para delegación

| Rol | Responsabilidad | Persona |
| --- | --- | --- |
| Tú | Chat, agente, plataforma común, integración, repositorio e infraestructura común. | Confirmado por el usuario. |
| G1-I | Base de la API, autenticación del proveedor, trabajos, acceso a documentos y eventos. | Por asignar dentro de G1. |
| G1-A | SyncAcademia: fuentes, horario, confirmación, agenda y recursos. | Por asignar dentro de G1. |
| G1-N | SyncNotes: material, acceso, evidencia y respuestas. | Por asignar dentro de G1. |
| Tú + G1 | Pruebas de recorridos y aceptación. | Cada proveedor aporta evidencia; PM revisa integración. |

Los roles pueden repartirse entre personas o acumularse; no se asignan nombres sin indicación. La pantalla administrativa es trabajo de plataforma, no una obligación de G1 de construir otro frontend.

## 4. Estado y prioridad

Todos los elementos están **Reservados para validación**, no Hechos ni listos automáticamente para implementación. Las filas DEC/CHAT/G1/INT tienen prioridad Alta propuesta; EXT tiene prioridad Media propuesta, diferida. Cada elemento pasa a Pendiente cuando se aprueben su alcance y dependencias. Las tarjetas técnicas concretas se abren por ola y no se inventan fechas o estimaciones de horas humanas.

### Decisiones de coordinación

| ID | Resultado requerido | Responsable | Depende de | Criterio de aceptación |
| --- | --- | --- | --- | --- |
| DEC-01 | Ratificar la primera entrega y su entorno local | Tú / PM + G1 | — | Quedan registrados los recorridos mínimos, si el profesor acepta demostración local y qué se difiere; no se promete alojamiento gratuito permanente. |
| DEC-02 | Acordar identidad, delegación y confirmaciones | Tú / plataforma + líderes | DEC-01 | Se fijan identificadores, claims verificables, permisos, claves públicas y prueba de consentimiento; los servicios no aceptan identidades escogidas por el modelo. |
| DEC-03 | Ratificar oferta G1 y datos intercambiables | G1 + tú / PM | DEC-01 | Las fichas y OpenAPI acordadas indican entradas, límites, retención y capacidades activas/reservadas; se conserva trazabilidad a RF/RNF y se aclara frontera con G3/G4. |
| DEC-04 | Acordar eventos mínimos y transporte | Tú / plataforma + productores | DEC-02, DEC-03 | Se acepta RabbitMQ o alternativa explícita, esquemas y consumidores del primer evento real; no se impone a G2-G4 una interfaz no ratificada. |

### Plataforma común: trabajo tuyo

| ID | Resultado requerido | Responsable | Depende de | Criterio de aceptación |
| --- | --- | --- | --- | --- |
| CHAT-01 | Disponer de un monorepo organizado y comprobable | Tú | DEC-01 | Tras aprobación se crean espacios de trabajo, scripts, política de ramas y exclusión de secretos; los documentos existentes se conservan. |
| CHAT-02 | Levantar infraestructura local reproducible | Tú | CHAT-01 | Compose valida y levanta PostgreSQL, red y volúmenes; URLs son configurables, credenciales separadas y se conserva información tras reinicio. |
| CHAT-03 | Persistir los registros propios de la plataforma | Tú | CHAT-02, DEC-02 | Migraciones crean identidad/sesiones, conversaciones/mensajes, ejecuciones, referencias a trabajos, archivos y confirmaciones; ningún dominio ajeno se copia como base común. |
| CHAT-04 | Ingresar y representar al estudiante de forma verificable | Tú | CHAT-03, DEC-02, CHAT-20 | Google OIDC valida identidad y sesión; un servicio recibe delegación verificable. Correo no acredita automáticamente matrícula ni rol admin. |
| CHAT-05 | Conservar conversaciones privadas e historial | Tú | CHAT-03, CHAT-04 | Crear, consultar y continuar conversación respeta propietario; otro estudiante no obtiene mensajes aunque conozca su ID. |
| CHAT-06 | Consultar Gemini mediante un proveedor sustituible | Tú | CHAT-01, DEC-01 | Gemini vive detrás de un adaptador, modelo/clave están en entorno del backend y cuota agotada produce un error explícito; pruebas repetibles usan doble, no llamadas pagadas. |
| CHAT-07 | Usar la interfaz inicial del chat | Tú | CHAT-05 | El estudiante envía mensajes y ve historial, espera y errores sin duplicar envíos. No requiere panel estudiantil completo. |
| CHAT-08 | Registrar y ejecutar herramientas de APIs autorizadas | Tú | CHAT-04, DEC-03 | Solo operaciones revisadas pasan al catálogo; se validan argumentos/resultados y destino. No hay MCP ni llamadas a URLs arbitrarias propuestas por el modelo. |
| CHAT-09 | Resolver una consulta con un ciclo de agente acotado | Tú | CHAT-05, CHAT-06, CHAT-08 | El agente puede pedir datos, usar herramienta y explicar resultado; respeta límites de pasos/tiempo y conserva trazabilidad sin secretos. |
| CHAT-10 | Entregar respuesta progresiva y recuperar estado | Tú | CHAT-07, CHAT-09 | SSE/streaming muestra respuesta/estado; una reconexión consulta estado persistido sin volver a ejecutar escrituras ni inventar resultados. |
| CHAT-11 | Adjuntar documentos privados y entregar referencias acotadas | Tú | CHAT-03, CHAT-04, CHAT-07 | Carga valida formato/tamaño, genera documentId y acceso autorizado al proveedor; archivo y metadatos sobreviven al reinicio local según retención. |
| CHAT-12 | Confirmar acciones vinculadas a su contenido | Tú | CHAT-03, CHAT-04, DEC-02 | La confirmación identifica actor, operación, parámetros/versión y vencimiento; no sirve para otra acción. Lecturas no solicitan confirmación redundante. |
| CHAT-13 | Seguir trabajos largos sin bloquear la conversación | Tú | CHAT-05, CHAT-08 | Se registra operationId remoto y servicio, se recupera estado tras desconexión y se controla acceso/destino de statusUrl. |
| CHAT-14 | Mantener referencias desde una administración mínima | Tú | CHAT-07, CHAT-12, G1-05 | Solo administrador accede al formulario y ejecuta mantenimiento de referencias G1 con fuente/versión; no se expone como herramienta estudiantil. |
| CHAT-15 | Conectar consultas reales de SyncAcademia | Tú | CHAT-08, G1-08, G1-09 | El chat consulta agenda/evaluaciones/recursos por HTTP real y conserva fuentes/advertencias. Simulación y servicio real se distinguen explícitamente. |
| CHAT-16 | Conectar consulta real de SyncNotes | Tú | CHAT-08, G1-15 | El chat presenta respuesta y citas de la API, o insuficiencia/fallo; no genera una segunda respuesta académica sin respetar la evidencia de G1. |
| CHAT-17 | Recibir y presentar un cambio real por eventos | Tú | DEC-04, CHAT-10, CHAT-13, G1-16 | Evento autorizado crea una sola actualización pese a duplicados; la caída del consumidor permite recuperación y no expone información de otro estudiante. |
| CHAT-18 | Empaquetar el backend común en su contenedor | Tú | CHAT-02, CHAT-20 | Docker construye/arranca el backend con salud y configuración externa; la clave Gemini no queda en imagen, build ni logs y la base usa DNS interno. |
| CHAT-19 | Empaquetar cliente y entrada web local | Tú | CHAT-07, CHAT-18 | Cliente se sirve desde contenedor y proxy/rutas publicadas llegan al backend; se distinguen URLs del navegador y red Docker, sin exponer credenciales del servidor. |
| CHAT-20 | Arrancar el host HTTP de la plataforma común | Tú | CHAT-01, DEC-02 | Backend arranca con configuración validada, salud, requestId y errores uniformes; no concede acceso a datos por no haber implementado aún una guardia. |

### APIs G1: trabajo delegable

**Actualización:** la versión vigente para delegación humana es [Backlog API G1 v0.2](BACKLOG_API_GRUPO_1_V0_2.md). La tabla siguiente es la referencia histórica v0.1; G1-01..16 se conservan/refinan y se separan bases G1-17..23. Para alcance, dependencias y aceptación de G1 usar v0.2. Las tareas CHAT no cambian.

| ID | Resultado requerido | Responsable | Depende de | Criterio de aceptación |
| --- | --- | --- | --- | --- |
| G1-01 | Disponer del servicio G1 aislado y ejecutable | G1-I | CHAT-01, DEC-03 | La aplicación de G1 arranca en su contenedor, expone salud y mantiene datos propios sin acceder a las tablas comunes; módulos A/N distinguibles. |
| G1-02 | Aplicar identidad y permisos en cada operación G1 | G1-I | G1-01, DEC-02 | Se comprueban servicio/usuario/scopes/recurso y confirmación cuando corresponda; identificadores ajenos y contextos no verificables se rechazan. |
| G1-03 | Registrar y consultar trabajos propios de G1 | G1-I | G1-02 | Estados, resultado/error, expiración e idempotencia de inicios siguen las fichas; conocer operationId no concede acceso. |
| G1-04 | Resolver documentId con finalidad y límites | G1-I | G1-02, CHAT-11 | El importador obtiene únicamente el documento permitido, verifica tipo/tamaño/propietario y comunica falta de acceso sin procesar otro archivo. |
| G1-05 | Mantener referencias académicas y de espacios | G1-A | G1-02, CHAT-12 | Administrador crea/actualiza recurso, evaluación o fecha con fuente y expectedVersion; conflicto no sobrescribe y la carga no certifica autoridad institucional. |
| G1-06 | Extraer un borrador de horario PDF | G1-A | G1-03, G1-04 | PDF digital de prueba produce clases y ambigüedades trazables; datos ilegibles no se publican como ciertos. OCR avanzado permanece reservado. |
| G1-07 | Confirmar una carga personal sin duplicarla | G1-A | G1-06, CHAT-12 | Confirmación versionada sustituye la carga personal del período, no la de terceros; reintento devuelve el mismo resultado y no duplica clases. |
| G1-08 | Consultar agenda y evaluaciones normalizadas | G1-A | G1-02, G1-05 | Intervalo/período devuelve ocurrencias y evaluaciones autorizadas con fuente/versión; datos faltantes o ausencia son explícitos. |
| G1-09 | Consultar recursos orientativos compatibles | G1-A | G1-05 | Filtros y paginación devuelven franjas habilitadas y recursos conocidos; referencia vencida no se ofrece como disponibilidad garantizada. |
| G1-10 | Incorporar y clasificar apuntes privados | G1-N | G1-03, G1-04 | PDF autorizado produce material privado con autoría y contexto; no se publica por subirlo ni se inventa sección. Se informa estructura no recuperable. |
| G1-11 | Consultar fichas y contenido de apuntes autorizados | G1-N | G1-10, G1-02 | Lista, ficha y bloques se limitan a material visible; código/fórmulas se comprueban con corpus y acceso ajeno se deniega. |
| G1-12 | Compartir material con un ámbito autorizado | G1-N | G1-11, CHAT-12 | Autor confirma audiencia y versión; pertenencia se verifica con proveedor acordado. Sin ese proveedor no se simula una autorización real. |
| G1-13 | Retirar acceso a material y derivados internos | G1-N | G1-11, CHAT-12 | Retirada lógica impide nuevos accesos y cumple purga/retención acordada; versiones antiguas y reintentos no restauran acceso. |
| G1-14 | Recuperar evidencia autorizada para una pregunta | G1-N | G1-11 | Selección de fragmentos respeta filtros y permiso vigente antes de generar; corpus verifica resultados pertinentes y ausencia de evidencia. |
| G1-15 | Responder con citas o abstenerse | G1-N | G1-14, DEC-03 | answered conserva citas/autoría y respaldo comprobable; insufficient_evidence no inventa referencias. Se mide latencia en condiciones acordadas. |
| G1-16 | Publicar cambios de G1 de forma recuperable | G1-I | DEC-04, G1-07, G1-13 | Se publican solo eventos de capacidades implementadas, con versión/eventId y recuperación entre persistencia y entrega; no se publican documentos o secretos. |

### Integración y demostración

| ID | Resultado requerido | Responsable | Depende de | Criterio de aceptación |
| --- | --- | --- | --- | --- |
| INT-01 | Demostrar consultas reales y administración con permisos | Tú + G1 | CHAT-09, CHAT-10, CHAT-14, CHAT-15 | Desde contenedores, alumno consulta recursos/evaluaciones y admin mantiene referencias; otro alumno no accede a datos privados. |
| INT-02 | Demostrar PDF hasta agenda consultable desde el chat | Tú + G1 | CHAT-11, CHAT-12, CHAT-13, CHAT-15, G1-07 | Adjuntar, revisar, confirmar y consultar usa APIs reales; tras reinicio sigue existiendo la carga y reintentar no duplica. |
| INT-03 | Demostrar apuntes privados con evidencia y aislamiento | Tú + G1 | CHAT-16, G1-13 | Consulta cita material real del corpus; caso sin evidencia se abstiene y otra cuenta no lo encuentra. Caída/cuota no genera respuesta inventada. |
| INT-04 | Demostrar reinicios, eventos y despliegue reproducible | Tú + G1 | CHAT-17, INT-02, INT-03, CHAT-18, CHAT-19 | Una instalación limpia levanta la entrega; datos sobreviven, evento repetido no duplica aviso y caída/reconexión recupera estado. Se documentan límites de la demo local. |

### Extensiones reservadas

Estas filas son requisitos futuros, no tarjetas atómicas listas. El alcance y contratos de cada extensión se ratifican antes de desglosarla; por eso no tienen presupuesto ficticio ni allowlist de implementación.

| ID | Requisito futuro | Responsable propuesto | Condición / origen |
| --- | --- | --- | --- |
| EXT-01 | Vincular Canvas y sincronizar actividades reales | G1-A | RF-04/06; acceso institucional |
| EXT-02 | Sincronizar eventos académicos con Google Calendar | G1-A | RF-02/06/10; autorización Google y reglas de edición |
| EXT-03 | Extraer planes y aplicar OCR avanzado | G1-A | RF-07/08; PDF escaneado/DOCX/HTML y calidad |
| EXT-04 | Incorporar apuntes desde Notion/Google Docs | G1-N | RF-15; permisos y revocación del proveedor |
| EXT-05 | Transcribir y sintetizar grabaciones | G1-N | RF-23/24; límites, privacidad y cuota |
| EXT-06 | Fusionar apuntes y generar guías/cuestionarios | G1-N | RF-20/21; calidad, fuentes y productos |
| EXT-07 | Publicar productos en destinos externos | G1-N | RF-22/25; consentimiento y derecho sobre fuentes |
| EXT-08 | Integrar planificación con G3 | Tú + G1-A + G3 | RF-03/12/13/14; contrato de ChronoStudy |
| EXT-09 | Integrar descubrimiento de grupos con G4 | Tú + G1-N + G4 | Recorrido grupos-apuntes; contrato de comunidades |
| EXT-10 | Evaluar y ejecutar un piloto en nube | Tú / PM | Requisito docente y recursos/gratuidad verificables |
| EXT-11 | Añadir otros proveedores de modelo | Tú | Adaptador listo; prioridad posterior a Gemini |
| EXT-12 | Integrar las demás capacidades de G2-G4 | Tú + proveedores correspondientes | Los ocho servicios del ecosistema; contratos externos pendientes |

## 5. Orden y paralelismo

| Ola objetivo | Resultado de cierre | Elementos asignados |
| --- | --- | --- |
| 0 | Primera entrega y contratos de identidad/G1 ratificados. | DEC-01, DEC-02, DEC-03 |
| 1 | Base de trabajo y datos locales separados arrancan sin lógica completa. | CHAT-01, CHAT-02, CHAT-03, G1-01, CHAT-18, CHAT-20 |
| 2 | Acceso, conversación y Gemini se prueban; G1 dispone de controles y estado de trabajos. | CHAT-04, CHAT-05, CHAT-06, CHAT-07, G1-02, G1-03, CHAT-19 |
| 3 | Consulta académica/recurso real y administración mínima desde chat. | CHAT-08, CHAT-09, CHAT-10, CHAT-12, CHAT-14, CHAT-15, G1-05, G1-08, G1-09, INT-01 |
| 4 | PDF y apuntes privados funcionan de extremo a extremo y sobreviven a reinicio. | CHAT-11, CHAT-13, CHAT-16, G1-04, G1-06, G1-07, G1-10, G1-11, G1-13, G1-14, G1-15, INT-02, INT-03 |
| 5 | Eventos recuperables y colaboración autorizada cuando su proveedor esté listo. | DEC-04, CHAT-17, G1-12, G1-16, INT-04 |
| 6 | Ampliaciones que se prioricen tras la entrega base. | EXT-01..EXT-12, todas reservadas. |

Las olas son hitos, no sprints con fechas. Las dependencias explícitas mandan: mientras tú implementas cliente/agente, G1 puede trabajar con datos de prueba y contexto verificable de ensayo. Una ola puede validar sus recorridos independientes aunque G1-12 siga reservada por falta de contrato de pertenencias; esa excepción se registra, no se oculta como entrega completa.

## 6. Trazabilidad y cobertura

| Origen | Elementos que lo atienden |
| --- | --- |
| Acceso conversacional y marco común | DEC-02, CHAT-04..CHAT-13, G1-02/03/04. |
| RF-01 | G1-04/06/07, CHAT-11/12/13, INT-02; Secretaría automática sigue reservada hasta acuerdo de acceso. |
| RF-02 | G1-07/08; escritura externa Calendar en EXT-02. |
| RF-03 | G1-08 aporta ocupación; disponibilidad/plan con G3 en EXT-08, frontera aún por ratificar. |
| RF-04..RF-06 | Modelo de referencias/versiones G1-05/08; integración real Canvas y Calendar EXT-01/02. |
| RF-07..RF-08 | EXT-03; la carga estructurada administrativa no equivale a extraer automáticamente un plan. |
| RF-09..RF-10 | G1-05/08; recurrencias externas y coordinación de estudio en EXT-02/08. |
| RF-11 y RF-14 | G1-05/09, INT-01; ubicación de bloques de estudio EXT-08. Disponibilidad sigue orientativa. |
| RF-12..RF-13 | EXT-08; no se reasigna silenciosamente su obligación a G3. |
| RF-15 | G1-10/11/12 y EXT-04; compartir real requiere pertenencias verificadas. |
| RF-16..RF-19 | G1-10/11/14/15, CHAT-16 e INT-03. |
| RF-20..RF-21 | EXT-06. |
| RF-22 | EXT-07. |
| RF-23..RF-24 | EXT-05. |
| RF-25 | G1-12 para audiencia del material; productos de audio/publicación externa EXT-05/07. |
| RNF-01, RNF-11 | CHAT-04/11/12, G1-02/04/11/12/13, pruebas de aislamiento INT-01/03. |
| RNF-02, RNF-03, RNF-05 | DEC-03, G1-05/06/07/08/09, INT-02/04; fijar umbrales, no afirmar precisión sin corpus. |
| RNF-04 | Frontera DEC-03 y EXT-08. |
| RNF-06, RNF-08 | Interacción CHAT-07/10/12; Calendar real EXT-02. |
| RNF-07 | Decidir frontera en DEC-01; medir operación local, sin declarar SLA 99,5 % por usar Docker. |
| RNF-09, RNF-13 | CHAT-09/10/16, G1-14/15, INT-03; separar inicio <2 s y final ≤4 s del tiempo total de la conversación con varias llamadas. |
| RNF-10 | G1-03 y CHAT-13 para ciclo; audio/guías completas EXT-05/06. |
| RNF-12 | G1-10/11/15 y corpus INT-03; guías/audio EXT-05/06. |

No se reabren decisiones personales ya expresadas. El alcance de otros grupos sigue bajo sus respectivos líderes; sus APIs no se asignan a G1 ni a ti mediante este backlog.

## 7. Nube: evaluación informativa, no dependencia del MVP

Consultado el 2026-12-06. La recomendación es **local primero**. Para entregar en nube hay que comprobar toda la composición: aplicación, cuatro backends de grupos, datos, archivos, broker y tráfico. Una cuota gratuita de cómputo no cubre automáticamente todos esos recursos.

| Alternativa | Restricción verificada | Decisión para este plan |
| --- | --- | --- |
| [Render Free](https://render.com/docs/free) | 750 horas de instancias compartidas por workspace/mes; suspensión por inactividad; PostgreSQL gratuito expira a los 30 días. | Útil para pruebas puntuales; no base garantizada para todos los contenedores y datos persistentes. |
| [Railway Free](https://docs.railway.com/pricing/free-plan) | Documenta presupuesto de uso y hasta 3 servicios en el plan gratuito consultado. | No asumir que una cuenta gratuita aloja todo el ecosistema. |
| [Cloud Run](https://cloud.google.com/run/pricing) | Cuota gratuita agregada por cuenta de facturación; se cobra exceso. [Configuración](https://docs.cloud.google.com/run/docs/setup) exige facturación habilitada. | Candidato de piloto controlado, no promesa de costo cero del sistema completo. |

No se crean cuentas ni se despliega nada en esta entrega. No se propone repartir cuentas para eludir límites. EXT-10 requiere presupuesto/apoyo educativo o validación concreta de la alternativa y confirmación docente de necesidad.

Docker en un único anfitrión demuestra separación de procesos y comunicación distribuida, no alta disponibilidad ni despliegue cloud. En Compose se usan nombres de servicio; redes de máquinas distintas no se unen automáticamente. [Documentación de red Compose](https://docs.docker.com/compose/how-tos/networking/).

## 8. Condiciones para validar el backlog

1. Aceptar local como entorno principal y comprobar la expectativa de la materia.
2. Ratificar el objetivo mínimo y las extensiones reservadas; lo diferido no se declara cumplido.
3. Asignar personas a G1-I/G1-A/G1-N y acordar revisión de integración contigo.
4. Ratificar identidad, datos de G1, cifras y retención antes de abrir esas tareas.
5. Aceptar IDs provisionales, rutas futuras, estrategia de ramas y olas. Aprobar el plan no ejecuta automáticamente una inicialización Git ni un despliegue.

Ver [plan de olas y primeras fichas](PLAN_OLAS_CHAT_Y_GRUPO_1_V0_1.md). Las rutas y comandos de las fichas son propuestos para la futura base; no existen aún. No se introduce PROTOCOL/STATE ni un contrato CURRENT de implementación.


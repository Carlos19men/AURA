# Plan de backlog AURA para el MVP completo

> **Propuesta histórica (22-12-2026), no backlog vigente.** Los identificadores `CHAT-*` aquí se reutilizaron con otros significados en Linear (por ejemplo, aquí CHAT-15 es consultar SyncAcademia; [AUR-78](https://linear.app/aura-compunube-proyecto-2/issue/AUR-78) es verificar el recorrido integrado local). No ejecutar ni cerrar tareas basándose en esta tabla. Consultar [estado y correspondencia vigente](ESTADO_IMPLEMENTACION.md) y los criterios del issue en Linear. Las capacidades propuestas no se eliminan: requieren asignación vigente.

**Fecha:** 2026-12-22. **Estado:** propuesta local para revisión y posterior carga en Linear. **Equipo:** AUR. **Referencia:** reporte de Samuel del 22 de diciembre, backlogs SA/SN y contratos de Grupo 1.

## Alcance y reglas de publicación

El MVP solicitado incluye chat web, API de plataforma, agente Gemini, SyncAcademia y SyncNotes. SyncAcademia cubre horarios PDF, Canvas mediante OAuth, planes de evaluación, feriados, recursos y Google Calendar. SyncNotes cubre PDF, Excel, OCR, Notion, Google Docs, respuestas con IA y citas, compartir, guías, audio y publicación. Secretaría se recibe mediante archivo. Las conexiones externas requieren permisos y acceso institucional reales para considerarse verificadas.

El reporte del desarrollador comunica decisiones atribuidas al profesor. Antes de publicar cambios de contrato, los responsables registran esa procedencia y resuelven los puntos señalados como pendientes. La autenticación de AURA, la identidad verificable entre chat y G1 y la autorización OAuth de Canvas son tres flujos distintos. El modelo no recibe credenciales. No se usa MCP ni scraping.

Las tareas SA-01..18 y SN-01..20 ya tienen correspondencia en Linear. Se actualizan sus descripciones y dependencias según sea necesario. No se duplican ni se reabren automáticamente. Los IDs CHAT y los nuevos SA/SN de este documento son referencias funcionales. Linear asignará identificadores AUR al crear tareas nuevas. Cada fila representa una tarea con dependencia y aceptación, lista para expandir en una ficha con archivos permitidos, pruebas y evidencia. Estado inicial sugerido: Backlog. Fechas y responsables individuales quedan sin asignar.

## Puertas de entrega

| Entrega | Resultado observable |
| --- | --- |
| A. Acuerdos y seguridad | Contratos coherentes, identidad verificable y acceso a archivos acordado. No hay rutas que acepten identidad libre en el entorno integrado. |
| B. Flujos de archivos | PDF/Excel pasan de carga a extracción y consulta. Horario PDF pasa de borrador a confirmación y agenda. Los trabajos sobreviven a reinicios. |
| C. Chat y agentes | Dos estudiantes aislados conversan con Gemini, consultan G1 mediante herramientas autorizadas y recuperan historial/estado. |
| D. Fuentes y destinos externos | Canvas, Calendar, Notion y Docs se conectan con OAuth y permisos propios. Se demuestra conexión, uso, renovación y desconexión. |
| E. Capacidades completas | OCR, audio, guías, compartición y publicación funcionan con evidencia, permisos y recuperación. |

Los dobles permiten avanzar en desarrollo. La aceptación de una conexión externa exige llamadas reales a la cuenta o entorno autorizado. Una dependencia externa pendiente no bloquea las tareas independientes.

## Plataforma y chat

| ID | Resultado y alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| CHAT-01 | Acordar contrato web, API y proveedor de identidad de AURA | — | Se documentan usuario, sesión, expiración, correo institucional verificado y errores. El correo escrito por el cliente no acredita sesión. |
| CHAT-02 | Acordar delegación verificable hacia G1 | CHAT-01 | G1 puede validar emisor, audiencia, firma, vigencia y permisos. El identificador del estudiante proviene del contexto validado. Hay ejemplos aceptados y rechazados. |
| CHAT-03 | Acordar archivos, confirmaciones y trabajos | CHAT-02, SA-04, SN-04 | Se definen documentId, finalidad, acceso temporal, retención, estados, idempotencia y prueba de confirmación vinculada a operación y versión. |
| CHAT-04 | Crear base ejecutable de chat-api y chat-web | CHAT-01 | Ambos arrancan con configuración externa, salud y errores claros. Build, lint y pruebas básicas corren desde el workspace. |
| CHAT-05 | Persistir identidad, conversaciones, mensajes y ejecuciones | CHAT-04 | Migración repetible, propietario en cada recurso y datos conservados tras reinicio. Plataforma y G1 usan propiedad de datos separada. |
| CHAT-06 | Autenticar estudiante y proteger sesión | CHAT-01, CHAT-05 | Solo identidad verificada accede a la API personal. Sesión vencida y otro usuario reciben rechazo. Cierre de sesión revoca acceso. |
| CHAT-07 | Crear, listar y continuar conversaciones | CHAT-05, CHAT-06 | Dos estudiantes no ven conversaciones ajenas. Reenvío de un mensaje no crea duplicado. Historial conserva orden y estado. |
| CHAT-08 | Construir cliente de chat accesible | CHAT-07 | En móvil y escritorio se puede iniciar conversación, enviar, leer historial y reconocer espera, error y reconexión con teclado. |
| CHAT-09 | Integrar Gemini detrás de un adaptador | CHAT-04 | Modelo y clave se configuran en servidor. Pruebas usan doble. Cuota, timeout y error del proveedor se muestran sin exponer secretos. |
| CHAT-10 | Ejecutar agente con herramientas registradas | CHAT-02, CHAT-07, CHAT-09 | Solo operaciones aprobadas de OpenAPI son invocables. Se validan argumentos, permisos, destino, tiempo y número de pasos. Se registra resultado sin credenciales. |
| CHAT-11 | Dar respuesta progresiva y recuperar estado | CHAT-08, CHAT-10 | El cliente muestra progreso. Tras recarga consulta estado persistido y no repite escrituras. |
| CHAT-12 | Entregar archivos privados por documentId | CHAT-03, CHAT-06 | PDF/Excel permitidos se guardan con propietario y finalidad. G1 obtiene solo el archivo autorizado. Se rechazan documentos ajenos, formato/tamaño inválidos y URLs arbitrarias. |
| CHAT-13 | Seguir trabajos remotos | CHAT-03, CHAT-07 | Se guarda operación y proveedor. Desconexión/reinicio no pierden seguimiento. Solo el propietario ve estado y resultado. |
| CHAT-14 | Confirmar acciones y evitar duplicados | CHAT-03, CHAT-06 | La confirmación vincula actor, operación, parámetros y versión. Una confirmación vencida o reutilizada se rechaza. Reintentos no duplican efectos. |
| CHAT-15 | Consumir SyncAcademia desde el agente | CHAT-10, SA-10, SA-12, SA-14, G1-02 | Consulta real de agenda, evaluaciones y recursos con fuente y cobertura. Error o ausencia de datos se distingue de resultado completo. |
| CHAT-16 | Consumir SyncNotes desde el agente | CHAT-10, SN-13, SN-14, G1-02 | Presenta citas autorizadas o insuficiencia de evidencia. No atribuye al material afirmaciones que G1 no respalda. |
| CHAT-17 | Guiar importación y revisión de horario | CHAT-12, CHAT-13, CHAT-14, SA-09 | Desde UI se carga, revisa, corrige y confirma un horario. La agenda muestra la versión confirmada sin duplicados. |
| CHAT-18 | Guiar carga y consulta de apuntes | CHAT-12, CHAT-13, CHAT-16, SN-09 | PDF/Excel se incorporan y consultan desde UI. Estado de procesamiento, citas y acceso privado son visibles. |
| CHAT-19 | Administrar referencias G1 con rol autorizado | CHAT-06, CHAT-14, SA-11, SA-13 | Solo administrador puede mantener fuentes/versiones. La operación no aparece como herramienta del estudiante. |
| CHAT-20 | Gestionar conexiones OAuth de proveedores | CHAT-06, CHAT-01 | Se muestran conexión, permisos, vencimiento y desconexión. Tokens cifrados y renovados permanecen en servidor. Cada proveedor conserva sus particularidades. |
| CHAT-21 | Integrar Canvas y Calendar en la experiencia | CHAT-20, SA-21, SA-22 | Estudiante conecta proveedor, inicia operación y ve resultado o falta de autorización. Las acciones externas requieren confirmación cuando corresponda. |
| CHAT-22 | Integrar Notion y Google Docs | CHAT-20, SN-25 | Estudiante selecciona origen o destino autorizado, revisa contenido y confirma publicación. Fallos y revocaciones son visibles. |
| CHAT-23 | Integrar audio, guías y OCR en UI | CHAT-12, CHAT-13, SN-21, SN-23, SN-24 | Se ven progreso, límites, revisión de salida y resultados persistidos. El usuario distingue texto extraído de contenido generado. |
| CHAT-24 | Integrar compartir y permisos de audiencia | CHAT-06, SN-26 | Solo audiencia autorizada encuentra contenido. El dueño puede retirar acceso y la UI no presupone pertenencia. |
| CHAT-25 | Empaquetar y validar entrega integrada | CHAT-17, CHAT-18, CHAT-21, CHAT-22, CHAT-23, CHAT-24 | Instalación reproducible, datos persistentes y pruebas de aislamiento, cuota, proveedor caído, reconexión y reintentos. Se documenta cada dependencia externa pendiente. |

## Grupo 1, decisiones y seguridad compartida

| ID | Resultado y alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| G1-01 | Actualizar alcance SA-01/SN-01, RF/RNF y arquitectura | — | Quedan documentados MVP completo, Secretaría por archivo, Canvas OAuth, ausencia de scraping/MCP, fuentes y responsables. Los puntos atribuidos al profesor conservan procedencia. |
| G1-02 | Conectar verificador de identidad de G1 | CHAT-02 | SyncNotes y SyncAcademia obtienen actor del contexto validado. `ownerId`, `x-owner-id` y token sintético no autorizan llamadas integradas. Pruebas cubren identidad falsa, vencida y acceso cruzado. |
| G1-03 | Alinear contratos HTTP y eventos con consumidores | G1-01 | Rutas, data/meta, errores, idempotencia y límite único en bytes coinciden con implementación o transición acordada. Rutas en inglés se coordinan con G2/G3. Eventos existentes conservan compatibilidad o versión explícita. |
| G1-04 | Persistir y recuperar trabajos largos | G1-03 | Importación, OCR, audio y guías sobreviven a reinicio. Reintento no duplica resultados. Estados terminales y fallos son consultables. |
| G1-05 | Implementar almacenamiento seguro de conexiones OAuth | CHAT-01 | Tokens cifrados, renovación, revocación y secretos por entorno. Pruebas demuestran que no aparecen en respuesta, URL, log ni contexto del modelo. |
| G1-06 | Corregir artefactos y documentación de G1 | G1-01 | Enlaces/test de contratos apuntan a rutas existentes, archivo tsbuildinfo deja de versionarse y guía local deja de recomendar MCP. |

## SyncAcademia

Las tareas SA-01..18 mantienen su ID original y su estado actual en Linear. Esta tabla indica el resultado requerido al actualizar su alcance. SA-16 sobre eventos y SA-17 sobre ChronoStudy se mantienen y se coordinan con consumidores sin detener los recorridos independientes.

| ID | Resultado y alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| SA-04..06 | Recibir PDF autorizado y procesarlo como trabajo persistente | CHAT-12, G1-02, G1-04 | DocumentId, período y finalidad se verifican. Se rechazan identidad y archivo ajenos. El estado refleja procesamiento real. |
| SA-07..09 | Extraer, revisar y confirmar horario | SA-06, CHAT-14 | PDF digital produce borrador con ambigüedades. Corrección y versión esperada se validan. Confirmar no duplica carga ni sobrescribe una versión nueva. |
| SA-10 | Exponer agenda propia | SA-09, G1-02 | Ocurrencias y zona horaria corresponden a carga confirmada. Otro estudiante no accede. |
| SA-11..12 | Mantener y consultar evaluaciones, planes y feriados | SA-03, G1-03 | Cada fecha conserva fuente, vigencia, cobertura y advertencias. Dato ausente no se presenta como confirmado. |
| SA-13..14 | Mantener y consultar laboratorios y recursos | SA-03, G1-03 | Capacidad, servicios y estados tienen semántica acordada. Disponibilidad orientativa se distingue de reserva real. |
| SA-15 | Aplicar permisos, versiones, errores e idempotencia | G1-02, G1-03, SA-09 | Se rechazan operaciones no autorizadas y reintentos duplicados. Errores de fuente, conflicto y datos insuficientes son distinguibles. |
| SA-18 | Validar recorrido integrado académico | SA-10, SA-12, SA-14, SA-15, CHAT-17 | Archivo real pasa a agenda consultable tras reinicio, con caso ambiguo, acceso denegado y reintento. |
| SA-19 | Incorporar OCR para horarios y planes escaneados | G1-04, SA-06 | PDF escaneado genera texto y borrador revisable. Baja confianza se marca. No se confirma automáticamente una fecha ambigua. |
| SA-20 | Definir y ofrecer conexión Canvas | G1-03, G1-05 | Contrato cubre autorizar, callback, estado, renovar, desconectar y permisos de lectura. Falta de developer key se informa como bloqueo externo. |
| SA-21 | Sincronizar Canvas mediante OAuth | SA-20, G1-02, G1-04 | Con cuenta autorizada importa cursos/entregas definidos y conserva fuente y fecha. Revocación o falta de permisos produce error recuperable. Doble se identifica como tal. |
| SA-22 | Publicar agenda en Google Calendar | G1-05, SA-09, CHAT-14 | Crea o actualiza eventos autorizados sin duplicados, guarda vínculo externo y permite revocar o corregir. Se acuerda propiedad de bloques con G3. |
| SA-23 | Conciliar modelo de recursos y datos | G1-03, SA-13 | Estados, capacidad y servicios coinciden entre contrato, migración y API. Migración conserva datos existentes. |

## SyncNotes

Las tareas SN-01..20 mantienen su ID original y su estado actual en Linear. SN-17 sobre eventos conserva consumidores y nombres acordados. Su publicación no se deduce del cambio de idioma de rutas HTTP.

| ID | Resultado y alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| SN-04..06 | Recibir archivo y procesar incorporación real | CHAT-12, G1-02, G1-04 | El worker lee archivo autorizado y llama extractores. Solo marca éxito tras guardar contenido consultable. Falla claramente si falta el archivo. |
| SN-07..09 | Extraer PDF/Excel y crear fragmentos | SN-06 | Corpus digital representativo conserva texto, tablas, fórmulas y localizadores suficientes para citar. Reinicio no pierde fragmentos. |
| SN-10..12 | Proteger y consultar material | G1-02, SN-09 | Propietario y audiencia se verifican por operación. Filtros/paginación no filtran material ajeno. |
| SN-13..14 | Responder con evidencia o abstenerse | SN-12 | Cada afirmación académica tiene cita verificable. Falta de evidencia se distingue de fallo técnico y no genera fuentes inventadas. |
| SN-15..16 | Retirar acceso y alinear errores/idempotencia/retención | G1-03, SN-10 | Retirada bloquea consultas nuevas. Escrituras exigen clave cuando el contrato la requiere. Límite de archivo y retención coinciden en todas las capas. |
| SN-18..20 | Integrar con chat y validar entrega | CHAT-16, SN-14, SN-16 | PDF/Excel real llega a respuesta citada o abstención. Dos usuarios y revocación se prueban. Se documentan límites reales. |
| SN-21 | Añadir OCR a PDF escaneado | G1-04, SN-07 | Documento escaneado produce fragmentos con localización y aviso de confianza. Error OCR deja trabajo fallido recuperable. |
| SN-22 | Incorporar generación con IA controlada | SN-13, CHAT-09 | Usa fragmentos autorizados y presupuestos de modelo. Respuesta sin respaldo se abstiene. Pruebas comparan citas con corpus. |
| SN-23 | Generar guías de estudio | SN-22, G1-04 | Trabajo produce guía revisable con fuentes y versión. Falta de evidencia o cancelación se informa sin publicar contenido. |
| SN-24 | Transcribir audio y generar resumen | G1-04, SN-22 | Límite de duración/tamaño se acuerda con muestras reales. Transcripción y resumen conservan vínculo con audio y fragmentos. Reinicio recupera el trabajo. |
| SN-25 | Conectar Notion y Google Docs | G1-05, G1-03 | Conectar, leer/importar y publicar usan permisos del proveedor, destino elegido y confirmación. Desconectar corta accesos futuros. |
| SN-26 | Compartir material por curso/sección/grupo | G1-02, SN-10 | Pertenencia proviene del proveedor acordado y se verifica al consultar. Compartir requiere confirmación. Salida del grupo o revocación bloquea nuevas lecturas. |
| SN-27 | Conciliar materialType y estados del modelo | G1-03, SN-03 | Campo y estados tienen significado único en contrato, migración y API. Datos existentes migran sin pérdida. |

## Refactorización y cierre técnico de Grupo 1

| ID | Resultado y alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| G1-07 | Establecer base de pruebas reproducible | G1-06 | Prueba de contrato corregida. PostgreSQL de ensayo permite ejecutar pruebas omitidas, migraciones y seed. Se registra resultado de e2e y Docker. |
| G1-08 | Configurar formato y reglas de tipos | G1-07 | Prettier y lint se ejecutan. Se aplica ancho objetivo de 100 columnas y regla de any sin cambios funcionales. |
| G1-09 | Centralizar códigos y mensajes contractuales | G1-08 | Códigos de error conservan comportamiento. Pruebas de respuestas y consumidores pasan. |
| G1-10 | Dividir módulos grandes por responsabilidad | G1-09, SA-18, SN-19 | Importación, consultas y controladores separan presentación, aplicación, dominio e infraestructura donde aporta claridad. Cada PR conserva comportamiento y pruebas. |
| G1-11 | Ordenar y traducir documentación Swagger | G1-03, G1-10 | Swagger refleja rutas, ejemplos, permisos y errores vigentes. Descripciones en inglés siguen la convención acordada. |

## Dependencias y decisiones externas

1. UCAB debe habilitar una developer key para probar Canvas real. Se solicita acceso de lectura según operaciones. La existencia de una API de Secretaría requiere confirmación institucional y no condiciona la carga por archivo.
2. G3 y G1 acuerdan propietario del cálculo de estudio y de los eventos de Calendar. El chat muestra el resultado del servicio responsable.
3. G4 o el proveedor de pertenencias acordado debe exponer membresía verificable antes de aceptar SN-26 con grupos reales.
4. G2/G3 revisan rutas HTTP nuevas y eventos que ya consumen. Una transición incompatible requiere versión y plan de migración.
5. Se fija un límite único de archivo en bytes, después de medir PDF, Excel y audio representativos. El límite de audio de 60 minutos y 100 MiB sigue pendiente de aceptación.
6. El proveedor de autenticación de AURA sigue pendiente. Canvas OAuth no lo sustituye automáticamente.
7. El correo y otras herramientas de los agentes requieren operaciones, permisos, efectos y confirmaciones definidos antes de añadirlas al catálogo. Se incorporarán como tareas de plataforma al concretar los recorridos solicitados.

## Validación de este plan y preparación de Linear

Antes de crear o actualizar issues, comparar cada fila con su issue AUR existente y registrar si se amplía, divide o permanece igual. Completar cada ficha con allowlist de archivos, comando de validación aplicable y evidencia. En G1 ejecutar Prisma validate/generate, build, lint, test, migraciones/seed cuando aplique, e2e y Docker para recorridos integrados. En plataforma definir comandos propios al crear aplicaciones. Las verificaciones de seguridad usan al menos dos usuarios y credenciales vencidas, inválidas o sin permiso.

No se asignan fechas arbitrarias ni se marcan tareas Done por compilar. El reporte de Samuel aporta hallazgos de una copia de `develop`; antes de cambiar el estado de una issue se contrasta con el commit que se vaya a integrar. La publicación en Linear se hará después de revisar las fichas resultantes y sus relaciones.

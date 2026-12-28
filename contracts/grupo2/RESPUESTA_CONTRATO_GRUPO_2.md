# Respuesta del Grupo 2 al contrato marco v0.1

**Versión:** 0.1.0 - 2026-12-09. **Estado:** propuesta de G2 para revisión de PM y líderes; nada implementado. Con G3 hay acuerdo sobre el reparto de responsabilidades (sección 4.2); ninguna interfaz técnica está acordada.  
**Marco:** [CONTRATO_MARCO_INTEGRACION_V0_1.md](../../docs/CONTRATO_MARCO_INTEGRACION_V0_1.md). **Origen de los requisitos:** documento «CicloSaber UCAB y RefCheck UCAB» del Grupo 2. **Nombre:** CicloSaber pasa a llamarse Boomerang (g2.boomerang).

## 1. Qué se entrega

| Archivo | Contenido |
| --- | --- |
| `BOOMERANG.md` | Ficha de interfaz de g2.boomerang, con una ficha por operación (19). |
| `REFCHECK.md` | Ficha de interfaz de g2.refcheck, con una ficha por operación (16). |
| `boomerang.openapi.json` | Contrato HTTP, OpenAPI 3.1.1: esquemas, ejemplos, errores por operación y extensiones de efecto, permiso, confirmación y agente. |
| `refcheck.openapi.json` | Ídem para RefCheck. |
| `grupo2.asyncapi.json` | Contrato lógico de mensajes, AsyncAPI 3.0.0: tres eventos publicados y un consumo tentativo, reservado, de un evento de G1. |

Las fichas enlazan este resumen y el marco con la misma disposición de carpetas que usa G1 (dos niveles por encima); ajustar los enlaces si el repositorio se organiza de otro modo.

G1 se usó solo como referencia de estructura. Diferencias deliberadas: cada operación declara únicamente los errores que le aplican (el marco lo pide así), hay una ficha completa por operación con los 17 campos de la plantilla, la descripción para el agente vive en OpenAPI (`x-agent`) y los eventos tienen datos propios en vez de un sobre genérico.

## 2. Lectura de los requisitos frente al marco

El marco pide declarar lo observable (entradas, resultados, permisos, límites) y deja el diseño interno al grupo. Por eso el grafo ponderado, el modelo de programación entera, GROBID y la regresión logística no aparecen en los contratos: aparece lo que un consumidor ve de ellos.

### 2.1 Requisitos funcionales

| Requisito | Cómo queda en el contrato |
| --- | --- |
| RF-G-01 Autenticación institucional | Sin operación propia. La identidad de entrada es la del mecanismo común de plataforma (pendiente, P-1). La restricción a cuentas UCAB y los roles pasan a ser requisitos de G2 hacia ese mecanismo. |
| RF-G-02 Revocación y eliminación | `boomerang_eliminar_datos`, `refcheck_eliminar_auditoria`, `refcheck_eliminar_datos`. Cada servicio borra lo suyo; la eliminación de la cuenta global es de plataforma (P-8). |
| RF-CS-01 a 03 Oferta, demanda, preferencias, tutor voluntario | `boomerang_consultar_perfil`, `boomerang_actualizar_perfil`, `boomerang_consultar_catalogo_temas`, `boomerang_mantener_tema`. |
| RF-CS-04 y 05 Disponibilidad y ventanas comunes | `boomerang_consultar_disponibilidad` (ventanas propias). El cruce entre pares es interno a la ronda. |
| RF-CS-06 a 08 Grafo, ciclos, optimización semanal | Internos. Observables por `boomerang_listar_rondas`, `boomerang_consultar_ronda`, `boomerang_iniciar_ronda` (manual) y los intercambios propuestos. |
| RF-CS-09 Notificación y confirmación | `boomerang_responder_intercambio` con confirmación explícita; evento `boomerang.intercambio.actualizado.v1`. El correo con enlace firmado queda como canal alterno propio (P-4). |
| RF-CS-10 Rechazos y vencimientos | Estado `cancelled` con `cancelReason`; `boomerang_cancelar_intercambio`; `queuePriority`. |
| RF-CS-11 Agendamiento en Calendar | Efecto de la última aceptación; observable como `confirmed` → `scheduled`, `meetingUrl` y `location`. |
| RF-CS-12 Valoración y balance | `boomerang_valorar_sesion`, `boomerang_consultar_balance`; evento `boomerang.sesion.finalizada.v1`. |
| RF-CS-13 Seguimiento e historial | `boomerang_listar_intercambios`, `boomerang_consultar_intercambio`. |
| RF-CS-14 Mapa de demanda | `boomerang_consultar_mapa_demanda`, con conteos menores a 5 suprimidos. |
| Nuevo (2026-12-09): gamificación | `boomerang_consultar_puntos`, `boomerang_listar_movimientos_puntos`: puntos por sesión enseñada y realizada. Puntos por material y mercado de puntos: reservados (G-6, I-8). |
| RF-RC-01 a 03 Fuente, extracción en memoria, segmentación | `refcheck_iniciar_auditoria` (Google Docs por referencia o lista pegada) y `refcheck_consultar_operacion`. |
| RF-RC-04 y 05 Índices abiertos y catálogo local | Internos. Observables en `checkedSources`, `sourceCoverage` y `refcheck_consultar_fuentes`. Añadido el 2026-12-09: `refcheck_consultar_catalogo_local` (consultar) y `refcheck_mantener_registro_local` (agregar o corregir, administración). |
| RF-RC-06 a 08 Puntaje, siete estados, discrepancias | `refcheck_consultar_auditoria`, `refcheck_listar_referencias`, `refcheck_consultar_referencia`. |
| RF-RC-09 Casos dudosos | `refcheck_resolver_referencia`, con confirmación explícita. |
| RF-RC-10 Exportación CSL | `refcheck_exportar_bibliografia`. |
| RF-RC-11 Cruce de citas | `refcheck_consultar_cruce_citas`. |
| RF-RC-12 Reporte compartible | `refcheck_compartir_reporte`, `refcheck_revocar_comparticion`, `refcheck_listar_auditorias`. |

### 2.2 Requisitos no funcionales

| Requisito | Reflejo en el contrato | Qué no demuestra el contrato |
| --- | --- | --- |
| RNF-01 Privacidad | Alcance free/busy; cuerpo del manuscrito sin persistencia; eventos sin contenido. | Requiere prueba sobre la implementación. |
| RNF-02 Seguridad | HTTPS en integración; tokens fuera de peticiones y eventos; enlaces protegidos por identidad. | Cifrado en reposo y firma de enlaces son internos. |
| RNF-03 Rendimiento | Ronda ≤ 600 s de optimizador para 500 inscritos; 60 referencias en < 120 s; `progress` en los trabajos. | Tiempos sin medir. |
| RNF-04 Exactitud | Umbrales visibles en `Audit.scoring`. | Depende del conjunto etiquetado (E-4). |
| RNF-05 Fiabilidad | `Idempotency-Key`, deduplicación de eventos, errores reintentables declarados. | Caché y espera exponencial son internos. |
| RNF-06 Determinismo | Declarado en `boomerang_iniciar_ronda` y `refcheck_exportar_bibliografia`. | Caso de aceptación por ejecutar. |
| RNF-07 Usabilidad | Fuera del contrato de integración (ver ajuste 3 de la sección 3). | — |
| RNF-08 Mantenibilidad | El servicio lógico no obliga a un despliegue propio (marco, sección 2). | Cobertura de pruebas es interna. |

## 3. Ajustes de la propuesta original al integrarse

Cambios que este contrato introduce respecto del documento de G2. Son propuestas: el grupo debe ratificarlas.

1. **Inicio de sesión.** La propuesta preveía Google OAuth propio. El marco fija un mecanismo de identidad único; los permisos de Google quedan solo como autorización de fuentes externas.
2. **«Eliminar la cuenta».** Cada servicio de G2 elimina sus datos; la cuenta es de plataforma.
3. **Interfaz web propia.** La propuesta describe panel, vista lado a lado y tablero. El contrato expone los datos que esas vistas necesitan y propone un subconjunto como herramientas del agente; qué interfaz las presenta queda por decidir (P-9).
4. **Confirmación por correo.** Se mantiene como canal alterno, pero la aceptación integrada pasa por la confirmación explícita de plataforma.
5. **Enlace de solo lectura para el tutor.** Se propone una concesión nominal a un correo institucional, con enlace que exige autenticarse, en lugar de un enlace que por sí solo dé acceso. Decisión de G2 por ratificar (I-4).
6. **Cercanía de evaluaciones.** Sin acuerdo con otro servicio, el peso usa la fecha `neededBy` que declara el estudiante.
7. **Referencias sin clasificar por caída de fuentes.** La auditoría falla completa antes que emitir diagnósticos negativos sin consultar Crossref y OpenAlex. Regla simple para v0.1; G2 puede cambiarla por resultados parciales por referencia (I-5).

8. **Nombre.** CicloSaber pasa a llamarse Boomerang (das conocimiento y regresa). Cambian serviceId (`g2.boomerang`), rutas (`/api/v1/boomerang`), permisos, operationId, tipos de evento y nombres de archivo. Los códigos RF-CS del documento original se conservan como referencia. El marco y su catálogo aún dicen `g2.ciclosaber` (I-9).
9. **Gamificación (requisito nuevo).** Se añadió un registro de puntos: se acreditan al que enseña por cada sesión realizada. Quedan reservados, sin operación ni esquema de entrada: puntos por material aportado, y cualquier mercado, canje o transferencia de puntos.
10. **Catálogo de biblioteca.** Se añadió consulta del índice local y alta manual de registros con procedencia documentada, para no depender por completo del acuerdo con la Biblioteca. No se incluyó la alternativa de extraer en bloque los registros del portal del SIB: el documento de G2 indica que ese portal no admite acceso automatizado, así que hacerlo exige autorización de la Biblioteca; sin ella, el contrato no puede declararla como fuente legítima (marco, secciones 4 y 6).

## 4. Dependencias y decisiones pendientes

No hay ninguna interfaz técnica acordada con plataforma ni con otros grupos. Con G3 solo está aceptado el reparto de responsabilidades (sección 4.2). Mientras un pendiente afecte un campo obligatorio de una operación, esa operación no puede pasar de declarada a integrable; las demás no se bloquean.

### 4.1 Plataforma común (marco, sección 11)

| # | Decisión pendiente | Qué necesita G2 | Operaciones afectadas |
| --- | --- | --- | --- |
| P-1 | Identidad y delegación verificables | Identificador estable del estudiante; restricción al dominio UCAB; roles (estudiante, coordinación con su escuela, administrador); nombre visible; correo institucional verificado. | Todas. Roles: `boomerang_consultar_mapa_demanda`, `boomerang_mantener_tema`, `boomerang_iniciar_ronda`. Correo: `refcheck_compartir_reporte` y la lectura del tutor. |
| P-2 | Mecanismo de confirmación | Cómo se emite y verifica la confirmación ligada a usuario, operación y versión; nombre definitivo de la cabecera. | Las 13 operaciones `explicit` de ambos servicios. |
| P-3 | Custodio de las autorizaciones de Google | Quién guarda los tokens de free/busy y del documento elegido; qué interfaz aloja Google Picker; cómo se revoca. | `boomerang_consultar_disponibilidad`, `boomerang_iniciar_ronda`, `refcheck_iniciar_auditoria`, `boomerang_eliminar_datos`, `refcheck_eliminar_datos`. |
| P-4 | Canal de notificación | Si las propuestas y recordatorios llegan por correo de G2, por el chat de plataforma o por ambos; a qué interfaz llevan los enlaces firmados. | `boomerang_iniciar_ronda`, `boomerang_responder_intercambio`, `boomerang_cancelar_intercambio` y los eventos. |
| P-5 | Identificadores académicos comunes y su proveedor | `subjectId`, `campusId`, `schoolId` y la relación asignatura-escuela. | Perfil, catálogo de temas, intercambios y mapa de demanda de Boomerang. |
| P-6 | Transporte, bindings y autorización de suscripciones | Broker, entrega, cola de fallos y reconciliación. | Los tres eventos de `grupo2.asyncapi.json`. |
| P-7 | Entorno, direcciones y credenciales de integración | Hosts por entorno. | Todas, para pasar a integrable. |
| P-8 | Política común de retención y eliminación | Cómo se coordina la eliminación de cuenta entre servicios; ratificar retenciones. | Las tres operaciones de eliminación; retenciones de ambas fichas. |
| P-9 | Superficie de usuario | Si G2 mantiene interfaz web propia junto al canal conversacional. | Operaciones no expuestas al agente (eliminación, coordinación, administración). |
| P-10 | Catálogo de códigos de error | G2 reutiliza los nombres de la propuesta de G1 y añade dos. | Tabla de errores de ambas fichas. |

### 4.2 Otros grupos

El análisis original (2026-12-09) solo contó con las fichas y contratos de G1. El 2026-12-28 se añadieron los acuerdos A-03 y A-04 con G3. Siguen sin revisarse los contratos de G4 y el catálogo `CONTRATOS_SERVICIOS_V0_1.md`.

#### Acuerdos con G3

El reparto funcional consta en el [registro de G3](https://github.com/Carlos19men/AURA/blob/39854fc/docs/REQUERIMIENTOS_GRUPO_3.md#L58-L59). Lo pendiente impide declarar integrable cualquiera de los dos recorridos; las simulaciones de G3 no lo sustituyen.

| ID | Aceptado: reparto de responsabilidades | Pendiente: interfaz técnica |
| --- | --- | --- |
| A-03 · RefCheck y VeritasAcademia | RefCheck verifica existencia y metadatos de las obras, cruza citas y referencias y prepara la bibliografía. VeritasAcademia contrasta afirmaciones, revisa avisos de retiro y sugiere estudios. El estudiante podrá autorizar la reutilización de una auditoría; la revisión independiente de G3 se conserva. | Cómo acreditar que la auditoría terminó (el trabajo caduca a los 7 días y la auditoría a los 90), su vigencia y versión, la finalidad y revocación del permiso, y el orden, las omisiones y los avisos de la bibliografía exportada. |
| A-04 · Boomerang y ChronoStudy | Boomerang busca horarios comunes para tutorías y acepta compartir disponibilidad. ChronoStudy organiza el estudio individual. | Permisos, franjas que se comparten, conversión de estados de intercambio y sesión, y cómo informar una cancelación. |

#### Otros asuntos

Nada de lo siguiente se ha solicitado ni pactado.

| # | Con quién | Asunto | Estado en el contrato de G2 |
| --- | --- | --- | --- |
| G-1 | G1 (g1.syncacademia) | Leer evaluaciones (`syncacademia_consultar_agenda`) para el peso de cercanía de RF-CS-06. La ficha de G1 solo nombra a G3 como consumidor de su agenda. | No se consume. Reservado; hoy se usa `neededBy` declarado. |
| G-2 | G1 (g1.syncacademia) | Usar su catálogo orientativo de espacios para sugerir aulas. | No se consume. El aula es texto libre sin garantía. |
| G-3 | G1 y quien calcule disponibilidad | Boomerang lee Google Calendar free/busy; G1 lista Google Calendar como ampliación condicionada y remite el cálculo de disponibilidad total a un acuerdo con G3. El marco pide acordar quién provee qué cuando una responsabilidad se comparte. | Sin resolver. Boomerang declara su lectura propia; si otro servicio ofreciera disponibilidad, habría que decidir cuál es la fuente. |
| G-4 | Posibles consumidores (p. ej. un planificador) | Interés en sesiones agendadas de Boomerang. | Evento publicado solo hacia plataforma; ningún otro consumidor declarado. |
| G-5 | G4 | Solapes o consumos con sus servicios. | Sin revisar: G2 debe leer sus fichas antes de la reunión de integración. Lo relativo a G3 pasó a A-03 y A-04. |
| G-6 | Quien responda por el servicio de subida de material (en los contratos disponibles, g1.syncnotes; G2 mencionó hablar con Franklin) | Acreditar puntos cuando un estudiante aporta material: consumir `syncnotes.material.indexado.v1` o el cambio de audiencia; autorización de G2 como suscriptor; consulta de reconciliación; qué hecho da puntos. Además, si habrá un mercado o canje de puntos compartido y quién sería dueño del saldo. | Consumo declarado como reservado en `grupo2.asyncapi.json`; `pointsPerMaterialContribution=null`. Nada pactado: es una conversación por tener. |

### 4.3 Institucionales y externas

| # | Tercero | Qué se necesita | Efecto si no se obtiene |
| --- | --- | --- | --- |
| E-1 | Administrador de Google Workspace UCAB | Registrar la aplicación como interna del dominio; delegación de dominio para eventos y Meet desde cuenta de servicio. | Modo de prueba con pocos usuarios; cuenta institucional ordinaria como alternativa. |
| E-2 | Biblioteca UCAB (SIB) | Acuerdo de acceso: OAI-PMH, SRU o exportación periódica. También es quien puede autorizar cualquier extracción en bloque de su catálogo. | Solo carga manual (`basis=manual_load`): cobertura parcial declarada en cada auditoría; RF-RC-05 cubierto a medias. |
| E-3 | Google, Crossref, OpenAlex | Cuotas y condiciones de uso. | Limitan tamaño de ronda y de auditoría; los límites propuestos deben medirse contra ellas. |
| E-4 | Conjunto etiquetado de al menos 300 referencias | Calibrar umbrales y medir RNF-04. | Umbrales sin fijar; `scoring` con valores provisionales. |
| E-5 | Catálogo de temas y horario operativo de sedes | Construcción manual por G2. | Oferta a nivel de asignatura completa; ventanas sin recorte por sede. |

### 4.4 Internas de G2

| # | Decisión | Nota |
| --- | --- | --- |
| I-1 | Designar responsable técnico y suplente por servicio | La ficha no asigna nombres. |
| I-2 | Ratificar todos los números propuestos | Tiempos, tamaños, frecuencias, plazos y retenciones figuran en `x-input-limits` de cada OpenAPI. |
| I-3 | Reglas de sesión | Cuándo una sesión cuenta en el balance; ventana de valoración; efecto de cancelaciones repetidas. |
| I-4 | Modelo de compartición con el tutor | Concesión nominal (propuesta) o enlace firmado con expiración. |
| I-5 | Política ante caída parcial de índices | Fallo completo (propuesta) o resultado parcial por referencia. |
| I-6 | Exposición al agente de las operaciones de eliminación | Hoy propuestas como no expuestas. |
| I-7 | Escala de la calificación declarada | Se asumió 0-20; confirmar. |
| I-8 | Reglas de puntos | Cuántos puntos por sesión (el ejemplo usa 1 por minuto, ilustrativo); si el aprendiz o el tutor voluntario ganan distinto; si un material retirado revierte puntos; si habrá ranking; para qué sirven los puntos. |
| I-9 | Ratificar el nuevo ID `g2.boomerang` | El marco propone `g2.ciclosaber` y pide que cada líder ratifique nombre e ID: comunicarlo a PM para actualizar el marco y el catálogo antes de que otro grupo integre. |

## 5. Qué puede avanzar en paralelo

- Simular las interfaces con los ejemplos de OpenAPI y construir adaptadores.
- Desarrollar el optimizador y el clasificador contra datos sintéticos.
- Gestionar E-1 y E-2, que tienen plazos ajenos al proyecto.
- Leer las fichas de G4, resolver lo pendiente de A-03 y A-04 y cerrar G-1 a G-6 antes de enlazar servicios.

## 6. Validación realizada y sus límites

Se comprobó de forma automática que: ambos documentos son OpenAPI 3.1 válidos; el documento de mensajes cumple el esquema de AsyncAPI 3.0.0; todos los ejemplos de solicitud, respuesta, error y evento validan contra sus esquemas (219 en OpenAPI y 6 en AsyncAPI); toda referencia interna resuelve; cada operación explícita exige la cabecera de confirmación y cada escritura la clave de idempotencia; y cada operación de OpenAPI tiene su ficha con la misma ruta.

Lo anterior describe la revisión del paquete original. La comprobación repetible sobre este repositorio está en [verificacion/INFORME.md](verificacion/INFORME.md), con comandos, versiones, resultados y defectos abiertos.

No se comprobó nada contra un servidor: no hay implementación, identidad, acceso a Google ni a las fuentes bibliográficas. Los estados de preparación siguen siendo «declarada» para todas las operaciones.

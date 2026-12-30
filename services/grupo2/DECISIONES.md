# API-02 · Decisiones del Grupo 2

Registro del 28 de diciembre de 2026 · Responsable de seguimiento Ángel Patiño · Revisión Ricardo Beltrán.

[Contratos 0.1.0](../../contracts/grupo2/RESPUESTA_CONTRATO_GRUPO_2.md) · [Marco](../../docs/CONTRATO_MARCO_INTEGRACION_V0_1.md) · [Casos de uso](../../docs/CASOS_DE_USO_Y_SERVICIOS.md) · [Seguridad](https://github.com/Carlos19men/AURA/blob/2eb2a5f38ee82964f22465053a6dd8ec8dfde097/services/grupo2/SEGURIDAD.md) · [Acuerdo funcional con G3](https://github.com/Carlos19men/AURA/blob/39854fc/docs/REQUERIMIENTOS_GRUPO_3.md#L58-L59).

Solo el reparto funcional con G3 está aceptado. Las demás decisiones son propuestas de trabajo. Una simulación permite desarrollar en local. Para habilitar una integración, registrar aquí respuesta, fecha, versión de contrato y prueba con el consumidor en INT-04. Las preguntas pendientes aún no se han enviado desde este registro.

## Responsables propuestos para coordinar

| Servicio | Titular y suplente | Prioridad y coste relativo | Límite de partida, riesgo y prueba de aceptación |
| --- | --- | --- | --- |
| RefCheck | Ángel, Ricardo | H1 lista pegada. H2 Docs y fuentes. Alto por documentos y consultas. | 300 referencias, una auditoría simultánea y cinco por hora por estudiante. Evitar falsos negativos si una fuente cae. Verificar 60 referencias en menos de 120 s, precisión ≥95 % y cobertura de recuperación >85 % sobre al menos 300 referencias etiquetadas. |
| Boomerang | Ricardo, Ángel | H1 perfiles y propuestas. H2 Calendar y optimización. Alto por cómputo y agenda. | 500 participantes, optimización ≤600 s y ronda ≤1800 s. Probar aceptación y cancelación concurrentes sin doble invitación ni puntos repetidos. |
| Base compartida | Ángel, Ricardo | H0, previo a ambos flujos. Medio por persistencia y autorización. | 120 llamadas por minuto por estudiante y servicio por proceso en API-05. Medir fuera de una sola réplica. Probar rechazo entre servicios y recuperación tras reinicio. |

Los titulares coordinan dependencias. La implementación sigue los turnos acordados. Entorno y permisos de despliegue de ambos pendientes de comprobación con plataforma. La existencia de cambios en [#25](https://github.com/Carlos19men/AURA/pull/25) y [#26](https://github.com/Carlos19men/AURA/pull/26) acredita contribuciones de Ricardo, no credenciales del entorno.

## Registro de decisiones

Fecha de apertura común 2026-12-28. La última columna identifica la evidencia de partida y la condición que permite sustituir el doble. Los nombres abreviados se refieren a las operaciones del [OpenAPI de RefCheck](../../contracts/grupo2/refcheck.openapi.json) o [Boomerang](../../contracts/grupo2/boomerang.openapi.json).

| ID y estado | Pregunta y alternativas | Propuesta local y operaciones afectadas | Responde y coordina | Evidencia y prueba para habilitar |
| --- | --- | --- | --- | --- |
| D01 · Pendiente | ¿El identificador es g2.ciclosaber o g2.boomerang? ¿E09 y A04 incluyen Estudiante Tutor oficial además de ciclos y cadenas? ¿E10 exige DOCX? | Mantener g2.boomerang y RF-CS para tutoría entre pares. En iniciar auditoría usar texto y Docs simulado. Aplazar programa oficial, PDF, DOCX y TXT como archivos. | PM y líderes con Ángel | [Casos](../../docs/CASOS_DE_USO_Y_SERVICIOS.md). Ratificar catálogo, alcance y ejemplos invocables desde chat. |
| D02 · Pendiente | ¿Quién acredita correo UCAB, titularidad, escuela, rol, revocación y confirmación? ¿Chat o vista externa? | Para todas las rutas, credenciales sintéticas por audiencia g2.refcheck o g2.boomerang. En integración denegar confirmaciones sin verificador. No asumir que ADMIN acredita una escuela. | Plataforma con Ángel | [CHAT-09](https://github.com/Carlos19men/AURA/pull/22) y [controles](https://github.com/Carlos19men/AURA/blob/2eb2a5f38ee82964f22465053a6dd8ec8dfde097/services/grupo2/SEGURIDAD.md). Probar emisor, audiencia, expiración, autorización denegada y confirmación de un uso ligada al actor, entrada y versión. |
| D03 · Pendiente | ¿G1 o plataforma emiten subjectId, campusId y schoolId? ¿Fecha declarada o agenda? | Perfiles, temas, disponibilidad y rondas con catálogo ficticio, horario de sede fijo y neededBy declarado. Sin lectura de agenda, materiales ni aulas. | G1 y registro académico con Ricardo | [Perfil y temas](../../contracts/grupo2/BOOMERANG.md). Validar correspondencia, asignatura retirada, horario de sede y regla RF-CS-06. |
| D04 · Pendiente | ¿Quién custodia OAuth y organiza invitaciones? ¿Correo institucional o aviso alternativo? | Picker y Docs simulados para auditoría. Free/busy, Meet y correo ficticios para disponibilidad, programación y cancelación. No emitir invitaciones reales. | Plataforma y administración Google con Ángel para Docs y Ricardo para Calendar | [Marco](../../docs/CONTRATO_MARCO_INTEGRACION_V0_1.md). Aprobar cuotas, organizador, correo firmado y RF-CS-09. Probar revocación, reintento sin duplicar y cancelación compensada. |
| D05 · Parcial | ¿Exportación institucional o servicio incremental? ¿Quién etiqueta el corpus? | Catálogo local, fuentes y auditoría con cinco MARCXML de prueba y cobertura parcial. Sin sincronización ni rastreo masivo. | Biblioteca y revisores académicos con Ángel | [Ficha 223667](https://sib.ucab.edu.ve/cgi-bin/koha/opac-detail.pl?biblionumber=223667). Acordar licencia, cuotas, altas, bajas y periodicidad. Validar descarga de cinco fichas desde AURA, restauración y métricas de RC-09. |
| D06 · Función aceptada, interfaz pendiente | ¿Cómo acreditar revisión terminada y permiso por borrador? ¿Delegar exportación o conservarla en G3? | Auditoría, referencias y exportación de API-06 con consentimiento sintético. VeritasAcademia sigue independiente. | G3 y plataforma con Ángel | [Lector de G3](https://github.com/Carlos19men/AURA/blob/39854fc/services/grupo3/src/veritas/refcheck.ts). Pasar INT-01, incluidas las decisiones A-03 de abajo. |
| D07 · Función aceptada, interfaz pendiente | ¿Releer las sesiones o suscribirse a eventos? ¿Qué versión confirma un plan? | Disponibilidad e intercambios sintéticos. Proyectar intervalos al recalcular sin publicar datos de participantes. | G3 y plataforma con Ricardo | [Adaptador de G3](https://github.com/Carlos19men/AURA/blob/39854fc/services/grupo3/src/chronostudy/boomerang.ts). Pasar INT-02, incluidas las decisiones A-04 de abajo. |
| D08 · Pendiente | ¿Qué fecha, duración, prioridad, cupos y puntuación rigen? ¿Cuándo acreditar una sesión discutida? | Perfiles, rondas, respuesta, cancelación, valoración y balance con reloj fijo. Ensayar 45 y 60 minutos, ciclos de 2 o 3 y cadena voluntaria. Priorizar urgencia declarada, afinidad y reputación. Sin puntos por material. | G2 y PM con Ricardo | [Reglas](../../contracts/grupo2/BOOMERANG.md). Ratificar horario semanal, nota 0–20, pesos y puntos por sesión. Probar que not_held nunca deja un crédito indebido. |
| D09 · Pendiente | ¿Qué entorno, plazo de retención y transporte se autorizan? ¿Quién borra la cuenta? | PostgreSQL aislado, mensajes en memoria y datos ficticios. Recibos 24 h, trabajos 7 días, auditorías hasta 90 días. Borrado por servicio separado del de cuenta. | Plataforma y operaciones con Ángel | [Eventos](../../contracts/grupo2/grupo2.asyncapi.json). Confirmar esquema, puerto, TLS, cuotas, cifrado, purga, copias y responsables. Probar restauración, consumidor duplicado y entrega fuera de orden. |
| D10 · Pendiente | ¿Incorporar 422 y 500 al borrador o cambiar la respuesta? ¿Qué herramientas publica el agente? | Mantener 0.1.0 sin cambios. Pruebas locales de cabeceras inválidas en borrados y revocación. No registrar automáticamente las 26 candidatas. | PM, plataforma y consumidores con Ricardo | [Matriz y diferencias](https://github.com/Carlos19men/AURA/blob/2eb2a5f38ee82964f22465053a6dd8ec8dfde097/services/grupo2/SEGURIDAD.md). Acordar códigos y transición. Validar los contratos y repetir con el consumidor antes de cambiar exposición. |

## Acuerdos con el Grupo 3

RefCheck comprueba existencia, metadatos, correspondencia entre citas y referencias y bibliografías. VeritasAcademia evalúa afirmaciones, respaldo, correcciones, retiros y alternativas. Boomerang organiza tutorías y ChronoStudy estudio individual. Ambas reutilizaciones son opcionales.

| Decisión técnica pendiente | Propuesta que se prueba con dobles | Si falla |
| --- | --- | --- |
| A-03 · Finalidad y vigencia | En el ensayo se aplica [la propuesta de G3](https://github.com/Carlos19men/AURA/pull/36#issuecomment-8190270300). Para el mismo titular, borrador, auditoría y versión rige el primer vencimiento del permiso, la operación completada (7 días) o la auditoría (90 días). Revalidar al entregar. | Si falta la prueba o vence durante la lectura o el análisis, descartar el vínculo y ofrecer una revisión independiente con nueva confirmación. |
| A-03 · Evidencia | Solo DOI único verificado con procedencia mínima. Probar año discrepante incluso con probabilidad 0,97. | Excluir duplicados, discrepancias y casos dudosos. |
| A-03 · Edición y omisiones | Propuesta pendiente de acuerdo con G3. Cada servicio exporta su propio resultado. APA 7 por autor, año y título, IEEE por orden de aparición. | RefCheck identifica las no resueltas como `as_written` y enumera los duplicados omitidos. VeritasAcademia omite las no resueltas con advertencia y cantidad. G3 todavía usa el orden de origen para APA. |
| A-04 · Intervalos | Usar intervalos semiabiertos y zona de sede. Una propuesta sin aceptar no ocupa. Una sesión de intercambio confirmado sí ocupa. | Ausencia de ventana no implica ocupación. |
| A-04 · Cancelación y refresco | Releer al recalcular y antes de confirmar. Deduplicar por sesión y comprobar versiones. Cancelar libera solo la tutoría. | Ante cambio, permiso revocado o más de 5 s, conservar plan anterior y ofrecer carga manual. |

## Prototipo de navegación para revisar con plataforma

| Participante y vista | Acción visible y operación | Qué observar en la sesión de prueba |
| --- | --- | --- |
| Estudiante · Alta | Editar perfil y temas, guardar con versión y consultar disponibilidad | Diferencia entre falta de Calendar y agenda vacía. |
| Estudiante · Tutorías | Listar intercambios, abrir detalle, responder y cancelar | Separar propuesta, confirmación y cita agendada. |
| Estudiante · Auditoría | Iniciar, consultar operación, abrir referencias, comparar candidato, resolver y exportar | Distinguir duda de discrepancia y cobertura parcial. |
| Estudiante y tutor · Informe | Compartir, consultar y revocar | Tutor sin edición ni redistribución y acceso denegado tras revocar. |
| Coordinación · Tablero | Consultar mapa de demanda | Solo escuela autorizada y grupos de al menos cinco. |
| Titular · Privacidad | Eliminar auditoría, datos de RefCheck o perfil de Boomerang tras confirmación | Mostrar alcance, estado y efecto sobre terceros antes de confirmar. |

Ángel coordina las sesiones con estudiante y tutor. Ricardo revisa tutorías y tablero con coordinación. Observaciones pendientes. Registrar por recorrido fecha, rol, resultado, incidencia y responsable sin datos privados.

## Relevo

- API-01 está en [79cb7f7](https://github.com/Carlos19men/AURA/commit/79cb7f70dea7d24deeaceca589a7cf174bd4b066). En API-03 y API-05 Ricardo adelantó el arranque y los controles. El [PR 26](https://github.com/Carlos19men/AURA/pull/26) se apoya en el [PR 25](https://github.com/Carlos19men/AURA/pull/25).
- API-04 puede usar los controles de esa cadena. API-06 y las primeras historias de H1 pueden ejecutarse con datos sintéticos. Cada responsable debe adjuntar evidencia al habilitar una conexión externa. Antes de INT-04 revisar D01 a D10, en especial la clave exclusiva de G2, los límites entre réplicas y los permisos de entorno.

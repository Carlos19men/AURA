# Casos de uso y servicios responsables

**Versión:** 0.1 · 2026-12-06. Borrador para ratificar con los líderes.  
**Base:** [backlog colaborativo](BORRADOR_BACKLOG_COLABORATIVO.md) y aclaraciones posteriores sobre chat, autenticación, archivos y enrutamiento.

![Diagrama de casos de uso](DIAGRAMA_CASOS_DE_USO.svg)

[Fuente editable PlantUML](DIAGRAMA_CASOS_DE_USO.puml). El SVG fue compuesto directamente; PlantUML contiene los mismos actores, identificadores y asociaciones para futuras ediciones.

## Interpretación

- Actores de esta vista: estudiante y administrador del proyecto. No se introducen todavía actores externos de Pool.
- C00 es acceso común. La identidad y sus verificaciones se acuerdan antes de implementar; acceder no autoriza automáticamente Calendar o Drive.
- E01 es el canal principal del estudiante. Los demás óvalos son objetivos que se solicitan desde ese canal, con controles de carga, selección y confirmación cuando hagan falta.
- Las líneas son asociaciones actor-caso, no flujo ni orden temporal. No se usa una relación UML include para afirmar incorrectamente que cada conversación ejecuta todas las funciones.
- Azul indica alcance base propuesto, no implementado ni ratificado conjuntamente. Ámbar indica capacidades cuyas reglas o alcance requieren mayor definición.
- G1: SyncAcademia/SyncNotes. G2: CicloSaber/RefCheck. G3: ChronoStudy/Veritas. G4: Comunidades/Pool.
- Las capacidades comunes tienen responsable por asignar. El agente coordina; no absorbe la lógica del negocio ni da acceso general a archivos.

## Estudiante: casos y proveedores

| Caso | Objetivo y resultado esperado | Proveedor principal | Colaboración y límite | Base del backlog |
| --- | --- | --- | --- | --- |
| C00 | Acceder con identidad reconocida y permisos aplicables. | Capacidad común, líder pendiente. | G4 consume identidad para pertenencias; no es propietario exclusivo del acceso. Verificación institucional pendiente. | COM-01/02; PEN-01/03. |
| E01 | Consultar y solicitar acciones mediante conversación. | Agente común, líder pendiente. | Cada grupo publica capacidades autorizadas; respuesta distingue propuesta, resultado y tarea pendiente. | COM-04/07/08. |
| E02 | Consultar horario, clases, evaluaciones y fechas conocidas. | G1: SyncAcademia. | Proporciona contexto a G3. Cambio personal no corrige la fuente compartida. | RF-01/02/05/06/08/09; PEN-05. |
| E03 | Conocer espacios, recursos y franjas habituales de laboratorios/biblioteca. | G1: SyncAcademia, ampliación de recursos de referencia. | Administrador incorpora fuentes; G3 puede proponer un bloque compatible. Biblioteca física no es el catálogo bibliográfico de G2. No hay reserva ni garantía de ocupación. | RF-11/14; biblioteca como espacio. |
| E04 | Encontrar grupos por materia, sección o tema. | G4: Comunidades. | G1 puede proporcionar curso/sección con permiso. Recomienda; no incorpora automáticamente. | RS-RF-03/04/06/07. |
| E05 | Consultar apuntes y obtener respuestas con fuentes y atribución. | G1: SyncNotes. | G4 proporciona pertenencia; búsqueda limitada al material autorizado. | RF-15/17/18/19; PEN-08. |
| E06 | Adjuntar archivos o vincular documentos para una finalidad explícita. | Recepción común; procesamiento por dominio. | Horario/planes: G1 SyncAcademia; apuntes/audio: G1 SyncNotes; bibliografía: G2 RefCheck; afirmaciones: G3 Veritas. No se envía todo PDF a todos los servicios. | RF-01/07/15/23; G2-RC-01; G3-VE-01. |
| E07 | Compartir apuntes en curso, sección o grupo con audiencia definida. | G1: SyncNotes. | G4 resuelve grupo/pertenencia. Publicar material privado requiere elección explícita; herencia de permisos pendiente. | RF-15/25; BASE-09; PEN-08. |
| E08 | Solicitar, revisar y ajustar un plan; reportar cumplimiento y conocer consecuencias estimadas. | G3: ChronoStudy. | G1 aporta fechas/restricciones; el estudiante decide ajustes; G3 conserva el estado. Traslado de cálculo RF-12/13 por ratificar G1-G3. | G3-CH-01/06/08; PEN-06. |
| E09 | Encontrar tutorías y conocer cómo aprovecharlas. | G2: CicloSaber. | Información incorporada de Estudiante Tutor; G1 aporta curso/necesidad si procede. Sesiones, reservas y ciclos permanecen pendientes. | G2-CS-01/03; PEN-09. |
| E10 | Revisar bibliografía y recibir diagnóstico/correcciones. | G2: RefCheck. | DOCX/Google Docs como vías a validar; PDF pendiente. Privacidad, formato y fuentes accesibles por acordar. | G2-RC-01/06/08; PEN-10/11. |
| E11 | Contrastar afirmaciones y consultar evidencia o advertencias de fuentes. | G3: Veritas. | Propuesta: G2 resuelve referencias; G3 mantiene contraste y retracciones. Criterios, entradas y suficiencia de evidencia pendientes. | G3-VE-01/06; PEN-11/12. |
| E12 | Solicitar guías, transcripción o síntesis de grabaciones. | G1: SyncNotes. | Flujo asíncrono con seguimiento; límites, publicación y revisión pendientes. Guía y transcripción son resultados distintos. | RF-20/25; RNF-10/12. |
| E13 | Crear un grupo y ejercer moderación dentro de ese grupo. | G4: Comunidades. | Actor sigue siendo estudiante con permisos locales. Entrada, expulsión, transferencia y reportes pendientes. No concede rol administrador global. | RS-RF-03/05/08; PEN-02/08/13. |
| E14 | Consultar sugerencias, ver motivos y configurar avisos. | Cada servicio produce recomendaciones; entrega común. | G1 recursos/apuntes; G2 apoyos; G3 carga/plan; G4 grupos. Canales, frecuencia y preferencias por acordar; oportunidades de Pool diferidas. | COM-06; PEN-16. |
| E15 | Explorar oportunidades de servicio comunitario, tesis o pasantías. | G4: Pool. | Módulo diferido. Postularse, adjuntar soportes y seguimiento se conservan en backlog, pero no son alcance aprobado de esta vista. | PP-RF-01/08; PEN-14. |

E06 y E12 agrupan capacidades para la vista general. En diagramas detallados se separarán por finalidad, sin implicar que todas se ejecutan juntas.

## Administrador: casos y proveedores

El administrador es una persona del equipo con permisos de gestión del proyecto. No es una autoridad institucional por el mero hecho de cargar un documento.

| Caso | Objetivo y resultado esperado | Proveedor principal | Colaboración y límite | Base del backlog |
| --- | --- | --- | --- | --- |
| A01 | Incorporar documentos de referencia con fuente y vigencia. | Administración común; destino según contenido. | G1 académico/espacios, G2 tutorías/fuentes locales, G3 criterios documentados cuando se acuerden. No confundir con aportes personales de E06. | COM-03; BASE-03/04. |
| A02 | Revisar procedencia y publicar información apta para el alcance del proyecto. | Función común de revisión, aplicada por cada dominio. | Estado de revisión, versión y responsable identificables; no certifica matrícula, tutores o políticas sin respaldo. | COM-03; PEN-04. |
| A03 | Mantener espacios, recursos, condiciones y franjas habituales. | G1: SyncAcademia. | G3 consume restricciones; excepciones conocidas se incorporan, las no comunicadas quedan fuera. No gestiona reserva real. | RF-09/11/14; BASE-07. |
| A04 | Mantener oferta conocida del programa Estudiante Tutor. | G2: CicloSaber. | Incluye materias, condiciones/contactos y horarios si están disponibles. No acredita tutores sin información de respaldo. | G2-CS-01/03. |
| A05 | Corregir, sustituir o retirar información obsoleta conservando procedencia. | Cada dominio sobre sus registros; soporte común de trazabilidad. | No altera contenidos personales silenciosamente. Política de propagación y conflictos por definir. | COM-03; PEN-04/05. |
| A06 | Gestionar permisos globales y accesos administrativos. | Identidad/autorización común, responsable pendiente. | Facultades exactas por aprobar; moderador de grupo no es administrador. | COM-01/02; PEN-01/02/03. |
| A07 | Consultar fallos, trabajos pendientes e integraciones no disponibles. | Operación común y estados de cada servicio. | Alcance mínimo propuesto; no concede leer contenido privado por defecto. | COM-08/10; CL-RNF-05; PEN-03. |
| A08 | Mantener oportunidades o revisar entidades/propuestas. | G4: Pool. | Diferido. No sustituye automáticamente a coordinación o entidades externas: actores pendientes. | PP-RF-01/02/06; PEN-14. |

## Distribución de responsabilidades que requiere ratificación

1. G1 mantiene contexto académico y apuntes; G3 mantiene el cálculo y estado del plan.
2. G4 mantiene comunidades y pertenencia; G1 controla acceso y procedencia del contenido.
3. G2 mantiene diagnóstico bibliográfico y formato; G3 mantiene análisis de afirmaciones y evidencia.
4. El componente común mantiene acceso, canal conversacional y recepción/seguimiento; cada servicio aplica sus permisos y reglas.
5. Quien produce el dato informa cambios relevantes a consumidores autorizados. Un archivo subido no es por sí mismo una autorización de procesamiento global.

## Próximo nivel de detalle

Para cada caso se documentarán actor, precondiciones, flujo principal, alternativas, permisos, resultado y servicios participantes. El diagrama de arquitectura posterior representará esos proveedores y sus intercambios. Esta vista de casos de uso no fija aún protocolos, bases de datos, despliegues ni tecnologías.


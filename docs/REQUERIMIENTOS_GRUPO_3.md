# Requerimientos del Grupo 3

**Borrador para revisión.** Desde el chat de AURA, el estudiante podrá organizar sus repasos con **ChronoStudy** y revisar las fuentes de un trabajo con **VeritasAcademia**.

Se conservan los 18 códigos de la propuesta original. Un **requerimiento funcional (RF)** describe qué debe hacer el servicio. Un **requerimiento no funcional (RNF)** indica en qué condiciones debe funcionar.

[Flujos de interacción](FLUJOS_GRUPO_3.md) · [Seis bocetos en el chat de AURA](BOCETOS_GRUPO_3.html)

## ChronoStudy · Plan de estudio

> «Tengo un parcial el viernes y trabajo por las tardes. ¿Cuándo puedo repasar?»

El estudiante indica los temas, las fechas de evaluación y sus horarios. El plan muestra qué estudiar, cuándo hacerlo y cuánto tiempo queda por asignar.

| Código | Qué se necesita | Cómo comprobarlo |
| --- | --- | --- |
| RF-CS-01 | Registrar horarios de estudio y compromisos como clases, traslados o trabajo. | Entre las 8:00 y las 11:00, una clase de 9:00 a 10:00 deja dos bloques libres de una hora. |
| RF-CS-02 | Descartar los intervalos demasiado cortos. | Con un mínimo de 25 minutos, se descarta un intervalo de 20 y se conserva uno de 25. |
| RF-CS-03 | Espaciar los repasos antes de la evaluación. | El parcial es el viernes. Si solo hay dos espacios libres, el lunes y el miércoles, el plan distribuye los dos repasos entre esos días. |
| RF-CS-04 | Evitar cruces entre sesiones y con otras actividades. | Si dos sesiones de 30 minutos compiten por el único bloque libre de media hora, se programa una y se indican los 30 minutos pendientes. |
| RF-CS-05 | Estimar el tiempo según el peso de la evaluación, la dificultad y el dominio del tema. Limitar las sesiones a 50 minutos y dejar al menos 10 de descanso. | Si se estiman 80 minutos para una evaluación, el plan muestra ese total. En 90 minutos libres caben dos sesiones de 40 y una pausa de 10. |
| RF-CS-06 | Ajustar el plan ante una sesión perdida o un cambio de fecha. | Si se adelanta un examen, el estudiante indica cuánto domina el tema (de 0 a 5) y confirma el ajuste. Los repasos se reubican antes de la nueva fecha o quedan pendientes. El plan anterior sigue disponible. |
| RF-CS-07 | Descargar el plan para llevarlo al calendario personal. | Al importar el archivo `.ics`, las sesiones conservan el tema, la fecha y la hora del plan elegido. |
| RNF-CS-01 | Permitir la consulta desde el teléfono y la computadora. | En ambos dispositivos se leen el tema y el horario de cada sesión sin que se corte el contenido. |
| RNF-CS-02 | Permitir la consulta del plan sin conexión después de importarlo. | Al activar el modo avión, las sesiones siguen visibles en el calendario del dispositivo. Los cambios posteriores requieren una nueva importación. |

## VeritasAcademia · Revisión de fuentes

> «¿Puedo localizar las fuentes que cité? ¿Alguna fue retirada? ¿Hay estudios con otra perspectiva?»

El estudiante autoriza la revisión de un borrador, consulta el avance y recibe un informe. Una búsqueda sin resultados no demuestra que la referencia sea inventada.

| Código | Qué se necesita | Cómo comprobarlo |
| --- | --- | --- |
| RF-VA-01 | Extraer las afirmaciones principales y las citas de un PDF con texto, un documento de Word (`.docx`) o un archivo `.txt`. | Un borrador con una afirmación y dos citas produce el mismo resultado en los tres formatos. El informe muestra la afirmación y ambas citas. |
| RF-VA-02 | Buscar cada referencia en fuentes académicas abiertas. | Para cada referencia, el informe indica si se encontró una coincidencia, hubo varias posibles, no se encontró ninguna o falló la consulta. |
| RF-VA-03 | Advertir si una publicación fue corregida o retirada. | El aviso identifica el artículo, el tipo de cambio, la fuente y la fecha de consulta. Si faltan datos, se indica que el estado es desconocido. |
| RF-VA-04 | Dar una puntuación orientativa según el tipo de publicación. | El informe distingue artículos de revista, trabajos de congreso y versiones preliminares. Si se desconoce el tipo, deja la puntuación en blanco. Esta valoración no certifica la veracidad del contenido. |
| RF-VA-05 | Sugerir estudios que ayuden a contrastar las ideas del borrador. | Cada sugerencia explica qué se puede comparar, por ejemplo, los resultados en otra población. Si no hay alternativas, la lista queda vacía. |
| RF-VA-06 | Preparar la bibliografía en el estilo elegido, APA 7.ª edición o IEEE. | Para un único libro de Ana Pérez, la entrada comienza por «Pérez, A.» en APA y por «[1] A. Pérez» en IEEE. Se advierte si se omitieron referencias. |
| RNF-VA-01 | Permitir el acceso desde un navegador de escritorio con la cuenta universitaria. | El estudiante puede consultar su informe al iniciar sesión. Otra cuenta no puede abrirlo aunque conozca el enlace. |
| RNF-VA-02 | Utilizar solo fuentes académicas abiertas y gratuitas. | La búsqueda funciona con el acceso gratuito a OpenAlex o Crossref. Si ambas fallan, se informa que la revisión no pudo completarse. |
| RNF-VA-03 | Descargar el informe y la bibliografía en texto simple. | Los dos archivos `.txt` se abren en un editor de texto y conservan los acentos y los nombres de los autores. |

## Reglas comunes

- **Privacidad.** Solo el titular puede consultar sus planes, borradores e informes. Las fuentes externas reciben únicamente los datos bibliográficos necesarios.
- **Confirmación.** El estudiante da su autorización antes de crear o ajustar un plan o de revisar un borrador. Un cambio de horario no modifica el plan automáticamente.
- **Resultados incompletos.** AURA muestra lo que pudo obtener y explica qué faltó y por qué.

## Coordinación con otros equipos

Los [diagramas de arquitectura y comunicación](ARQUITECTURA_GRUPO_3.md) muestran cómo se crea un plan, cómo se revisa un borrador y qué conexiones requieren aprobación.

| Equipo | Responsabilidades aceptadas | Pendiente de acordar |
| --- | --- | --- |
| Grupo 1 · SyncAcademia | SyncAcademia aporta clases y evaluaciones. ChronoStudy calcula el tiempo libre y organiza el plan. También admite horarios ingresados a mano. | Identificadores, permisos, ponderaciones, tiempos de consulta y avisos de cambios. |
| Grupo 2 · Boomerang | Boomerang busca horarios comunes para tutorías. ChronoStudy organiza el estudio individual. | El Grupo 2 acepta compartir disponibilidad. Falta precisar los permisos, las franjas que se compartirán y cómo informar de una cancelación. |
| Grupo 2 · RefCheck | RefCheck verifica las referencias, las contrasta con las citas y prepara la bibliografía. VeritasAcademia contrasta las afirmaciones, revisa los avisos de retiro y sugiere estudios alternativos. | El estudiante podrá autorizar la reutilización de una revisión previa. Falta acordar cómo comprobar su vigencia y cómo presentar la bibliografía. Se conservan RF-VA-02 y RF-VA-06 en el modo independiente. |

Los límites de tiempo y los formatos de esta propuesta proceden de las fichas de [ChronoStudy](../contracts/grupo3/CHRONOSTUDY.md) y [VeritasAcademia](../contracts/grupo3/VERITAS.md). Quedan sujetos a revisión.

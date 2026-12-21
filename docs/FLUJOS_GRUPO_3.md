# Flujos de interacción del Grupo 3

**AURA · Propuesta para revisión** · [Abrir los seis bocetos](BOCETOS_GRUPO_3.html)

Una estudiante con sesión iniciada quiere organizar un repaso o revisar un borrador. Pide ayuda en el chat de AURA, comprueba los datos en la respuesta y decide si continúa. El chat conserva la conversación. Cada servicio solo recibe los datos necesarios para la operación autorizada.

Los números identifican **seis momentos de dos conversaciones independientes**. El menú del prototipo permite abrir cualquier ejemplo. Recorrer los bocetos no confirma acciones. El prototipo usa datos ficticios y funciona sin conexión. Los cambios duran hasta que se recarga la página o se reinicia el ejemplo.

## ChronoStudy · Organizar los repasos

> «Tengo un parcial de grafos el viernes. ¿Cuándo puedo repasar?»

```mermaid
flowchart TD
    accTitle: Crear y ajustar un plan de estudio
    accDescr: La estudiante comprueba los datos, confirma la creación y consulta el plan. Puede descargarlo o proponer cambios. Solo una nueva confirmación crea otra versión.
    A["01 · Revisar disponibilidad"] --> B{"¿Datos completos?"}
    B -->|No| C["Corregir el dato señalado"]
    C --> A
    B -->|Sí| D{"¿Confirma la creación?"}
    D -->|No| E["Volver al chat sin crear el plan"]
    D -->|Sí| F["02 · Consultar plan y tiempo pendiente"]
    F -->|Descargar| G["Importar la copia al calendario"]
    F -->|Ajustar| H["03 · Revisar cambios y dominio"]
    H -->|Descartar| F
    H -->|Confirmar| I["Crear otra versión y conservar la anterior"]
    I --> F
    classDef moment fill:#ddf2ea,stroke:#19705e,color:#143f37,stroke-width:2px
    classDef choice fill:#eef3fb,stroke:#53739b,color:#233f63
    classDef result fill:#f6f8fa,stroke:#667e8d,color:#233a49
    class A,F,H moment
    class B,D choice
    class C,E,G,I result
```

| Momento | Qué hace la estudiante | Cómo responde AURA |
| --- | --- | --- |
| [01 · Disponibilidad](BOCETOS_GRUPO_3.html#disponibilidad) | Revisa el tema, la fecha y el peso del parcial, la dificultad, el dominio, la franja de estudio y los compromisos. Puede corregirlos antes de confirmar. | Descuenta el tiempo ocupado y señala errores junto al dato. Solo al confirmar solicita un plan privado. Si se retira antes, no se crea nada. |
| [02 · Plan de estudio](BOCETOS_GRUPO_3.html#plan) | Comprueba los repasos y las pausas. Descarga la versión que ve o pide un ajuste. | Muestra la fecha, el tema, el tiempo pendiente y la versión. La descarga genera una copia de calendario `.ics` que se puede consultar sin conexión tras importarla. Los cambios posteriores requieren otra importación. |
| [03 · Replanificación](BOCETOS_GRUPO_3.html#replanificacion) | Indica qué cambió, revisa el nuevo horario y actualiza su dominio de 0 a 5. Descarta el cambio o confirma una nueva versión. | Al descartar, vuelve al plan anterior. Al confirmar, muestra el resultado en 02 y permite consultar la versión anterior. Un aviso de cambio por sí solo nunca modifica el plan. |

**Ejemplo comprobable.** El lunes 18 de enero de 2027, de 08:00 a 10:00, hay una clase hasta las 08:30. En los 90 minutos restantes caben dos repasos de 40 minutos y una pausa de 10. Si el tiempo resulta insuficiente, AURA muestra los minutos pendientes. Si no cabe ninguna sesión, ofrece ampliar la franja. Las horas corresponden a Caracas.

**Estimación provisional.** Se parte de 20 minutos y se añade el peso en puntos porcentuales multiplicado por la mitad de la suma de la dificultad y el dominio que falta para llegar a 5. Se redondea al múltiplo de cinco más cercano y se respeta la duración mínima elegida. Para un examen de 20 %, dificultad 3 y dominio 2, el cálculo es `20 + 20 × (3 + 5 − 2) / 2 = 80` minutos. Si el dominio sube a 4, se estiman 60. El grupo debe validar esta regla con estudiantes.

**Recuperación.** Una hora final anterior a la inicial se corrige sin perder los demás datos. El ejemplo usa un horario ingresado a mano. Si más adelante se conecta SyncAcademia, una agenda desactualizada exige revisar los cambios antes de confirmar. Ante una caída se ofrece la carga manual. La falta de permiso detiene la consulta vinculada.

## VeritasAcademia · Revisar un borrador

> «¿Puede revisar las fuentes de mi ensayo sobre la memoria?»

```mermaid
flowchart TD
    accTitle: Autorizar y consultar la revisión de un borrador
    accDescr: La estudiante selecciona un borrador y autoriza su revisión. AURA conserva la misma operación al recuperar el estado. Si falla, se requiere una autorización nueva. Si termina, se puede abrir el informe.
    A["04 · Elegir el borrador"] --> B{"¿Archivo admisible?"}
    B -->|No| C["Explicar el límite y cambiar el archivo"]
    C --> A
    B -->|Sí| D{"¿Autoriza la revisión?"}
    D -->|No| E["Volver al chat sin analizar"]
    D -->|Sí| F["05 · Consultar el estado"]
    F -->|En cola o en proceso| F
    F -->|Fallo| G["Explicar el motivo y ofrecer otro intento"]
    G -->|Reintentar| A
    F -->|Terminada| H["06 · Consultar el informe y sus límites"]
    H -->|Descargar| I["Informe o bibliografía en texto"]
    H -->|Corregir el borrador| A
    classDef moment fill:#ddf2ea,stroke:#19705e,color:#143f37,stroke-width:2px
    classDef choice fill:#eef3fb,stroke:#53739b,color:#233f63
    classDef result fill:#f6f8fa,stroke:#667e8d,color:#233a49
    class A,F,H moment
    class B,D choice
    class C,E,G,I result
```

| Momento | Qué hace la estudiante | Cómo responde AURA |
| --- | --- | --- |
| [04 · Carga del borrador](BOCETOS_GRUPO_3.html#borrador) | Selecciona, cambia o retira el archivo. Comprueba para qué se utilizará y decide si autoriza la revisión. | Acepta PDF con texto, Word `.docx` o texto `.txt`, hasta 10 mebibytes (MiB) y 100 citas. A las fuentes externas solo se envían datos bibliográficos. El prototipo comprueba extensión y tamaño, sin leer el contenido. |
| [05 · Progreso](BOCETOS_GRUPO_3.html#progreso) | Consulta el estado o sigue conversando. Si vuelve después de una desconexión, recupera la revisión en curso. | Distingue en cola, en proceso, terminada y fallida. Consulta la misma operación cada cinco segundos. No inventa un porcentaje ni ofrece cancelar un trabajo ya iniciado. Un fallo definitivo requiere otra autorización. |
| [06 · Informe](BOCETOS_GRUPO_3.html#informe) | Examina las afirmaciones, las referencias y sus avisos. Descarga el informe o la bibliografía en texto. Si corrige el borrador, vuelve a 04. | Distingue coincidencia, ambigüedad, ausencia de resultados y consulta no disponible. Identifica fuentes, fecha, correcciones o retiros y posibles estudios para comparar. Advierte qué referencias se omiten al exportar. |

**Ejemplo comprobable.** El borrador dice que el repaso espaciado mejora el recuerdo un 40 %. Encontrar el artículo citado no demuestra esa cifra. El informe presenta por separado la afirmación y los hallazgos bibliográficos. La puntuación describe el tipo de publicación. Para evaluar la cifra se necesita un pasaje comprobable de la fuente.

**Recuperación.** Un borrador sin citas produce un informe vacío con aviso. Si falla una consulta, se identifica lo que falta. Si fallan todas las fuentes, se explica el fallo y se vuelve a 04 para autorizar otro intento. Si el acceso se revoca o el informe caduca, no se muestran resultados privados.

## Cómo probar los bocetos

Abra el archivo HTML en el navegador. El menú **Flujos de interacción** lleva a cualquiera de los seis ejemplos. En móvil se accede desde el menú superior. En la barra de mensajes, el botón **+** muestra las solicitudes disponibles.

- En 01, elija **Editar**, cambie la hora de fin a las 09:30 y confirme. En 02 deben quedar 30 minutos de estudio pendientes. En 03, descarte un ajuste y compruebe que la primera versión no cambia.
- En 04, autorice el archivo de ejemplo. En 05, vuelva al chat y consulte el estado. Al terminar, abra 06 y compruebe que la segunda referencia se omite al descargar la bibliografía.
- **Probar escenarios** muestra dos casos de disponibilidad y cuatro de revisión. **Reiniciar ejemplo** recupera los datos iniciales.

## Criterios de revisión

- **Decisión informada.** Los datos y el efecto de crear un plan, reajustarlo o iniciar una revisión se ven antes de confirmar. Consultar y descargar no repiten la autorización.
- **Control.** Es posible volver sin aplicar un cambio, recuperar el plan anterior y corregir un dato inválido. Una revisión en curso mantiene su identidad al salir del chat y volver.
- **Legibilidad.** Los seis momentos se pueden recorrer con teclado. La consulta del plan funciona en móvil y escritorio. El informe se puede consultar desde un navegador de escritorio. El estado se expresa con texto además de color.
- **Alcance.** Los bocetos simulan respuestas. No implementan identificación, almacenamiento, análisis científico ni llamadas a proveedores. La reutilización de RefCheck sigue pendiente de acuerdo y no forma parte del recorrido activo.

[Requerimientos](REQUERIMIENTOS_GRUPO_3.md) · [Arquitectura y acuerdos](ARQUITECTURA_GRUPO_3.md) · [ChronoStudy](../contracts/grupo3/CHRONOSTUDY.md) · [VeritasAcademia](../contracts/grupo3/VERITAS.md)

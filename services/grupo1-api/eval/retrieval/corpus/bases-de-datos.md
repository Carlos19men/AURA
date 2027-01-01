# Apuntes de Bases de Datos - Semestre I-2027

Curso de Bases de Datos impartido por la profesora Mariana Castillo en la sección 02, los martes y jueves de 10:00 a 12:00 en el aula 304 del edificio de Computación. El texto guía principal es Silberschatz, Korth y Sudarshan.

## Plan de evaluación y políticas del curso

La evaluación se distribuye en seis actividades obligatorias que suman 100%, con nota mínima aprobatoria de 10 sobre 20 puntos en la escala venezolana.

| Actividad | Ponderación | Fecha | Modalidad |
| --- | --- | --- | --- |
| Quiz 1 (Modelado ER y relacional) | 10% | 08/04/2027 | Individual presencial |
| Parcial 1 (Diseño y normalización) | 20% | 22/04/2027 | Individual escrito |
| Quiz 2 (SQL y vistas) | 10% | 20/05/2027 | Individual en laboratorio |
| Parcial 2 (Transacciones e índices) | 20% | 03/06/2027 | Individual escrito |
| Laboratorio de índices y concurrencia | 15% | 10/06/2027 | Parejas en PostgreSQL |
| Proyecto práctico SQL | 25% | 17/06/2027 | Grupos de 3 estudiantes |

Las entregas tardías del proyecto práctico sufren una penalización del 10% de la nota obtenida por cada día calendario de retraso, hasta un máximo de tres días. Pasado ese plazo el sistema cierra y la calificación queda en cero.

### Políticas de recuperación de parciales

El diferido del Parcial 1 requiere presentar justificativo médico o laboral en un plazo máximo de 48 horas hábiles tras la fecha del examen. La prueba sustitutiva se aplica únicamente en la semana siguiente en horario acordado con la cátedra.

La recuperación del Parcial 2 exige haber asistido al menos al 75% de las clases previas y no se permite para mejorar una nota ya aprobada. Solo pueden optar quienes hayan sacado entre 05 y 09 puntos en la evaluación original.

## Modelado entidad-relación

Una entidad fuerte posee existencia propia y cuenta con una clave primaria propia que identifica de forma unívoca cada ocurrencia dentro del conjunto de entidades. Ejemplos típicos son Estudiante, Profesor o Asignatura.

Una entidad débil no tiene suficientes atributos propios para formar una clave primaria completa y depende existencialmente de una entidad propietaria. Se identifica combinando la clave de la entidad fuerte con su discriminador parcial.

En un diagrama entidad-relación existen atributos simples (no divisibles), compuestos (formados por subcomponentes como dirección) y multivaluados (que admiten varios valores simultáneos como teléfonos). Los atributos derivados se calculan a partir de otros datos almacenados.

La cardinalidad indica cuántas instancias de una entidad se asocian con otra: uno a uno, uno a varios o varios a varios. Por su parte, la participación total obliga a que cada entidad participe en al menos una relación, mientras que la participación parcial admite entidades sin vínculo.

Una superclave es cualquier conjunto de atributos que identifica de manera única a una tupla. Una clave candidata es una superclave mínima sin atributos redundantes, y la clave primaria es la clave candidata elegida por el diseñador.

## Modelo relacional y álgebra relacional

### Reglas de integridad

La integridad de entidad prohíbe que cualquier atributo que forme parte de la clave primaria contenga un valor nulo. Esta restricción garantiza que cada fila de una tabla pueda distinguirse sin ambigüedad.

La integridad referencial exige que toda clave foránea coincida con un valor existente en la clave primaria de la tabla referenciada, o bien sea nula si el esquema lo permite. Así se evitan referencias huérfanas entre relaciones.

### Operadores del álgebra relacional

Los operadores básicos del álgebra relacional son selección (filtra filas según una condición), proyección (conserva solo columnas indicadas), unión, diferencia de conjuntos y producto cartesiano. Todos reciben relaciones y devuelven una nueva relación.

La reunión natural combina tuplas de dos tablas que coinciden en los atributos con el mismo nombre y elimina la columna duplicada. La reunión externa izquierda conserva todas las filas de la tabla izquierda y rellena con nulos cuando no hay pareja a la derecha.

```sql
SELECT d.nombre AS departamento, COUNT(e.id) AS total_empleados
FROM departamentos d
JOIN empleados e ON e.departamento_id = d.id
WHERE e.activo = TRUE
GROUP BY d.nombre
HAVING COUNT(e.id) >= 5;
```

## Normalización

Una dependencia funcional total ocurre cuando un atributo no clave depende de toda la clave primaria compuesta en conjunto. Si se elimina cualquiera de los atributos de la clave, la dependencia deja de cumplirse.

Una dependencia funcional parcial sucede cuando un atributo no clave depende únicamente de una parte propia de una clave primaria compuesta. Esta condición es la causa principal de redundancia en tablas mal diseñadas.

La Primera Forma Normal (1FN) requiere que todos los atributos contengan valores atómicos e indivisibles. No se permiten listas ni grupos repetitivos dentro de una misma celda de la tabla.

La Segunda Forma Normal (2FN) exige estar en 1FN y eliminar todas las dependencias funcionales parciales. Todo atributo no primo debe depender funcionalmente de la clave primaria completa.

La Tercera Forma Normal (3FN) requiere estar en 2FN y eliminar las dependencias transitivas, es decir, ningún atributo no clave puede depender de otro atributo no clave.

La Forma Normal de Boyce-Codd (FNBC) refuerza la 3FN exigiendo que, para toda dependencia funcional no trivial X -> Y, X sea obligatoriamente una superclave. La FNBC siempre elimina la redundancia por dependencias funcionales, aunque no siempre preserva todas las dependencias.

Un mal diseño sin normalizar provoca tres anomalías clásicas: de inserción (no poder registrar un dato sin otro), de actualización (tener que modificar el mismo valor en varias filas) y de eliminación (perder información adicional al borrar un registro).

Para verificar que una descomposición binaria de R en R1 y R2 es sin pérdida de información, debe cumplirse que la intersección de sus atributos determine a una de las dos subrelaciones:

```text
(R1 ∩ R2) -> R1   o   (R1 ∩ R2) -> R2
```

## Consultas SQL, vistas y disparadores

La cláusula WHERE filtra las filas individuales antes de que se realice cualquier agrupación con GROUP BY. Por el contrario, HAVING filtra los grupos ya formados después de aplicar las funciones de agregación.

El comando DELETE elimina filas de forma selectiva según una condición y permite deshacer la operación con ROLLBACK. TRUNCATE vacía toda la tabla rápidamente sin registrar fila por fila, mientras que DROP elimina por completo la estructura y los datos de la tabla.

Una subconsulta no correlacionada se ejecuta una sola vez y su resultado se pasa a la consulta principal. En cambio, una subconsulta correlacionada referencia columnas de la consulta externa y se reevalúa por cada fila candidata.

Una vista lógica es una consulta almacenada que se evalúa dinámicamente cada vez que se consulta y no ocupa espacio propio para los datos. Una vista materializada almacena físicamente el resultado precalculado para acelerar lecturas complejas.

```sql
CREATE MATERIALIZED VIEW resumen_ventas_mensual AS
SELECT DATE_TRUNC('month', fecha) AS mes, SUM(monto) AS total
FROM ventas
GROUP BY DATE_TRUNC('month', fecha);

REFRESH MATERIALIZED VIEW resumen_ventas_mensual;
```

Un disparador BEFORE se ejecuta antes de modificar la tabla y resulta útil para validar o transformar valores antes de escribirlos. Un disparador AFTER corre una vez aplicada la modificación y suele emplearse para registrar auditorías o propagar cambios.

## Índices y almacenamiento físico

Un índice agrupado ordena físicamente las filas de la tabla en disco según la clave del índice, por lo que solo puede existir uno por tabla. Su lectura secuencial es muy veloz para consultas por rango.

Un índice no agrupado mantiene una estructura separada con punteros hacia las filas reales de la tabla sin alterar su orden físico. Una tabla puede tener múltiples índices no agrupados según las consultas frecuentes.

El árbol B+ es un índice balanceado donde todas las claves y punteros a los datos viven en el nivel de hojas, enlazadas entre sí como lista secuencial. Esto permite responder tanto búsquedas puntuales como rangos con costo predecible.

El índice hash estático aplica una función hash sobre la clave para ubicar directamente la cubeta en disco en tiempo constante promedio. Sin embargo, no soporta eficientemente consultas por rango ni desigualdades.

El costo aproximado en accesos a página de disco para buscar un rango de R registros en un árbol B+ de altura H con hojas de capacidad promedio B registros es:

```text
Costo_E/S ≈ H + ceil(R / B)
```

| Estructura de índice | Búsqueda puntual | Búsqueda por rango | Mantenimiento en escritura |
| --- | --- | --- | --- |
| Árbol B+ | O(log n) | Muy eficiente | Moderado (divisiones) |
| Hash estático | O(1) promedio | Ineficiente | Bajo (riesgo de rebalse) |
| Mapa de bits | Rápido con baja cardinalidad | Bueno con operadores lógicos | Costoso en tablas con muchas actualizaciones |

## Transacciones y control de concurrencia

### Propiedades ACID y anomalías

Las transacciones garantizan cuatro propiedades ACID: atomicidad (todo o nada), consistencia (preserva invariantes del esquema), aislamiento (ejecución concurrente equivalente a una serial) y durabilidad (los cambios confirmados sobreviven a fallos).

Entre los fenómenos de lectura no deseados están la lectura sucia (leer datos no confirmados), la lectura no repetible (obtener valores distintos al releer la misma fila) y la lectura fantasma (aparecen filas nuevas que cumplen el mismo filtro).

| Nivel de aislamiento | Lectura sucia | Lectura no repetible | Lectura fantasma |
| --- | --- | --- | --- |
| Read Uncommitted | Posible | Posible | Posible |
| Read Committed | Evitada | Posible | Posible |
| Repeatable Read | Evitada | Evitada | Posible |
| Serializable | Evitada | Evitada | Evitada |

### Bloqueo de dos fases e interbloqueos

El bloqueo de dos fases básico (2PL) divide la transacción en una fase de crecimiento, donde solo adquiere bloqueos, y una fase de contracción, donde solo los libera. Garantiza seriabilidad en conflictos pero puede sufrir abortos en cascada.

El bloqueo de dos fases estricto (Strict 2PL) obliga a retener todos los bloqueos exclusivos hasta que la transacción ejecuta COMMIT o ROLLBACK. De esta forma evita los abortos en cascada causados por leer datos sin confirmar.

La detección de interbloqueos utiliza un grafo de espera dirigido entre transacciones activas. Si el grafo contiene un ciclo, el gestor aborta a una transacción víctima para romper la espera circular.

En la prevención de interbloqueos por marcas de tiempo, el protocolo esperar-morir (wait-die) permite que una transacción más vieja espere a una más joven, pero aborta a la más joven si solicita un recurso retenido por una más vieja.

Por el contrario, el protocolo herir-esperar (wound-wait) obliga a la transacción más joven a abortar cuando una más vieja pide su recurso, mientras que la transacción más joven sí puede esperar a la más vieja.

## Recuperación ante fallos

El registro de escritura anticipada (WAL) establece que toda entrada de bitácora que describe un cambio debe escribirse en almacenamiento estable antes de que la página de datos modificada se vuelque al disco.

En la técnica de actualización diferida, las modificaciones de una transacción solo se escriben en el disco después de que esta confirma (COMMIT). Por ello durante la recuperación solo hace falta la fase de rehacer (REDO) y nunca deshacer.

En la técnica de actualización inmediata, las páginas modificadas pueden escribirse en disco incluso antes de que la transacción confirme. Si ocurre una caída, el gestor debe ejecutar tanto deshacer (UNDO) para transacciones incompletas como rehacer (REDO) para las confirmadas.

Los puntos de control (checkpoints) reducen el tiempo de recuperación volcando al disco las páginas sucias y marcando en la bitácora el punto desde el cual el gestor debe reiniciar el análisis tras un fallo.

## Optimización de consultas

La optimización basada en reglas aplica heurísticas fijas, como empujar las selecciones hacia las hojas del árbol de consulta lo antes posible. No consulta estadísticas reales sobre el tamaño o distribución de los datos.

La optimización basada en costos estima el gasto de E/S y CPU de distintos planes alternativos usando estadísticas de cardinalidad e histogramas. Escoge el plan con menor costo estimado antes de ejecutarlo.

En las estrategias físicas de reunión, el nested loop join recorre cada fila de la tabla externa comparándola con la interna y funciona bien con tablas pequeñas o índices selectivos. El hash join construye una tabla hash sobre la relación menor y suele ser superior en reuniones grandes sin índices.

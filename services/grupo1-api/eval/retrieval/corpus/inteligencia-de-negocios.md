# Apuntes de Inteligencia de Negocios

Semestre 2026-2 — Sección 01 — Profesora: Ing. Daniela Morales. Aula: Laboratorio de Analítica 204. Estos apuntes recogen la teoría, ejercicios de clase, consultas SQL/DAX y las reglas del plan de evaluación acordadas la primera semana.

## Plan de evaluación y normas del curso

El cronograma oficial de Inteligencia de Negocios quedó dividido en cuatro evaluaciones acumulativas que suman el cien por ciento de la nota final. No se aplicará redondeo automático hacia arriba si el estudiante acumula inasistencias injustificadas mayores al veinte por ciento.

| Evaluación | Tipo | Ponderación | Fecha | Modalidad |
| --- | --- | --- | --- | --- |
| Parcial 1 | Teórico-práctico | 20% | 14 de octubre de 2026 | Presencial individual |
| Laboratorio ETL | Proyecto corto | 25% | 4 de noviembre de 2026 | Parejas en Pentaho |
| Parcial 2 | Modelado dimensional y DAX | 25% | 25 de noviembre de 2026 | Presencial con Power BI |
| Proyecto Final | Tablero ejecutivo | 30% | 11 de diciembre de 2026 | Defensa en equipo de tres |

El examen de recuperación de Inteligencia de Negocios solo cubre la nota del Parcial 1 o del Parcial 2, nunca la del Laboratorio ETL ni la del Proyecto Final. Se realiza el 16 de diciembre de 2026 en el aula 204 y reemplaza únicamente la calificación más baja entre ambos parciales.

La política de entrega tardía para el Laboratorio ETL permite subir el archivo hasta 24 horas después del cierre con una penalización fija de 3 puntos sobre 20. Pasado ese margen de un día, el enlace del aula virtual se deshabilita sin excepciones.

La política de entrega tardía para el Proyecto Final es distinta: no admite prórroga de 24 horas y cualquier retraso posterior a las 18:00 del 11 de diciembre descuenta 5 puntos sobre 20 por cada bloque de 12 horas. Si un integrante no asiste a la defensa oral, su nota individual queda en cero aunque el grupo haya entregado el archivo `.pbix`.

Las horas de consulta presencial con la profesora Morales se realizan los martes de 14:00 a 16:00 en el cubículo 12 del edificio de Informática. Para dudas urgentes sobre fuentes de datos del proyecto, también responde correos enviados con el asunto `[IN-2026]`.

## Fundamentos de Inteligencia de Negocios

La Inteligencia de Negocios agrupa los procesos, arquitecturas y herramientas que transforman datos operativos dispersos en información estructurada para apoyar la toma de decisiones estratégicas y tácticas. Su propósito principal no es registrar transacciones diarias, sino ofrecer visibilidad histórica y comparativa sobre el rendimiento de la organización.

En la pirámide analítica del negocio se distinguen tres niveles principales de madurez según las preguntas que responden:

- Analítica descriptiva: resume qué ocurrió en el pasado mediante reportes periódicos e indicadores clave.
- Analítica diagnóstica: indaga por qué ocurrió una desviación usando desgloses multidimensionales y correlaciones.
- Analítica prescriptiva: sugiere qué acciones concretas tomar bajo ciertas restricciones del entorno comercial.

La diferencia central entre un sistema transaccional y una bodega de datos radica en el patrón de carga. Los entornos operativos priorizan escrituras rápidas, alta concurrencia de usuarios y tablas normalizadas para evitar redundancia en cada factura o pedido.

Por el contrario, una bodega de datos se optimiza para lecturas masivas, consultas agregadas sobre millones de filas y retención histórica de varios años. Según la definición clásica de Bill Inmon, un repositorio corporativo de este tipo debe ser orientado a temas, integrado, variable en el tiempo y no volátil.

### Enfoques de arquitectura de bodegas

El enfoque descendente propuesto por Inmon construye primero un repositorio empresarial único y altamente normalizado antes de derivar mercados de datos departamentales. Garantiza coherencia global en toda la compañía, pero exige una inversión inicial elevada y plazos largos antes de entregar valor visible.

El enfoque ascendente defendido por Ralph Kimball parte de procesos de negocio específicos para crear mercados dimensionales independientes unidos mediante dimensiones conformadas. Permite despliegues iterativos más rápidos, aunque requiere disciplina arquitectónica para evitar definiciones incompatibles de clientes o productos entre áreas.

Un mercado de datos departamental suele almacenar información focalizada en una sola unidad, como ventas, compras o recursos humanos. Cuando estos mercados se alimentan de hojas de cálculo aisladas sin dimensiones compartidas, terminan convirtiéndose en silos analíticos que generan cifras contradictorias en la junta directiva.

## Modelado dimensional

El modelado dimensional organiza los datos en dos tipos de estructuras claramente diferenciadas para facilitar la navegación por parte de analistas de negocio. Esta técnica busca reducir el número de uniones necesarias en cada consulta y mejorar el tiempo de respuesta de los tableros.

### Tablas de hechos y granularidad

Una tabla de hechos almacena las métricas numéricas de un evento comercial junto con las claves foráneas que apuntan a las dimensiones descriptivas. Antes de elegir columnas o indicadores, el diseñador debe declarar explícitamente la granularidad, que define exactamente qué representa una sola fila de la tabla.

Los tres tipos de tablas de hechos que revisamos en clase se comportan de manera diferente frente al paso del tiempo:

- Hechos transaccionales: registran un evento puntual como cada línea de factura emitida en caja.
- Hechos de instantánea periódica: capturan el estado acumulado al cierre de un intervalo fijo, por ejemplo el saldo bancario mensual.
- Hechos de instantánea acumulativa: actualizan una misma fila a medida que un proceso avanza por hitos como solicitud, aprobación y despacho.

Las métricas numéricas dentro de una tabla de hechos se clasifican en aditivas, semiaditivas y no aditivas según cómo se pueden resumir. Las métricas aditivas, como el monto vendido o la cantidad de unidades, se suman válidamente a lo largo de todas las dimensiones disponibles.

Las métricas semiaditivas, como el inventario disponible en almacén, pueden sumarse entre tiendas o categorías, pero nunca a través de la dimensión de tiempo porque duplicarían la existencia real. En cambio, las métricas no aditivas, como el margen porcentual o el precio unitario, no admiten suma directa en ninguna dimensión y deben recalcularse a partir de sus componentes base.

### Dimensiones y esquemas

Una dimensión contiene atributos textuales o categóricos que dan contexto a los hechos y sirven para filtrar, agrupar y etiquetar reportes. La dimensión de fecha suele generarse de forma artificial e incluir columnas como trimestre fiscal, número de semana, indicador de fin de semana y feriados nacionales.

Una dimensión degenerada es un identificador operativo que reside directamente en la tabla de hechos porque no posee atributos descriptivos adicionales que justifiquen crear una tabla separada. El ejemplo típico visto en clase es el número de factura o el código de ticket de caja.

En un esquema en estrella, la tabla de hechos ocupa el centro y se conecta directamente con dimensiones completamente desnormalizadas de un solo nivel. Este diseño sacrifica algo de espacio en disco, pero minimiza los cruces entre tablas y resulta mucho más sencillo de entender para herramientas de visualización.

En un esquema en copo de nieve, las dimensiones se normalizan en subtablas jerárquicas adicionales, por ejemplo separando producto, subcategoría y categoría en tres niveles distintos. Aunque ahorra almacenamiento al eliminar texto repetido, incrementa la cantidad de uniones requeridas y puede volver más lentas las consultas analíticas.

Una dimensión conformada es aquella que se mantiene idéntica en estructura, significado y claves entre varios mercados de datos de la organización. Gracias a ella se pueden cruzar indicadores de ventas con datos de inventario o soporte sin distorsionar el análisis corporativo.

### Dimensiones de cambio lento

Cuando los atributos de un cliente o producto cambian con el tiempo, como su ciudad de residencia o su segmento comercial, las técnicas de dimensiones de cambio lento definen cómo preservar o actualizar la historia.

| Técnica | Acción sobre el registro | Historia conservada | Impacto en almacenamiento |
| --- | --- | --- | --- |
| Tipo 1 | Sobrescribe el valor anterior | Ninguna | Mínimo, misma cantidad de filas |
| Tipo 2 | Inserta una nueva fila con vigencia | Completa e ilimitada | Alto, duplica el registro por cambio |
| Tipo 3 | Agrega una columna para el valor previo | Solo el último cambio | Bajo, ensancha la tabla |

El Tipo 2 requiere obligatoriamente tres columnas técnicas adicionales para no perder trazabilidad temporal: fecha de inicio de vigencia, fecha de fin de vigencia y una bandera booleana que marca el registro actual. El uso de claves subrogadas enteras independientes de la clave natural del sistema fuente evita colisiones al versionar filas.

A diferencia del Tipo 2, el Tipo 6 es un enfoque híbrido que combina las estrategias 1, 2 y 3 dentro de la misma tabla dimensional. Conserva el historial completo en filas nuevas, mantiene una columna con el valor anterior y además sobrescribe una columna con el valor actual en todas las versiones históricas del cliente.

## Integración de datos y procesos ETL

El proceso clásico de extracción, transformación y carga mueve información desde múltiples fuentes heterogéneas hasta la bodega de datos siguiendo un flujo batch programado. En esta arquitectura, las reglas de limpieza y estandarización se ejecutan en un servidor intermedio antes de que los registros ingresen al repositorio destino.

En contraste, el enfoque moderno de extracción, carga y transformación invierte el orden de los dos últimos pasos para aprovechar la potencia de los motores columnares en la nube. Primero deposita los datos crudos tal como llegan de la fuente y luego ejecuta las transformaciones dentro del mismo almacén analítico.

El área de preparación temporal funciona como una zona de aterrizaje intermedia donde se limpian duplicados, se corrigen formatos de fecha y se unifican códigos de moneda. Por norma de diseño, los usuarios finales y los tableros de visualización nunca deben consultar directamente esta zona intermedia.

En el Laboratorio ETL usamos dos mecanismos distintos para extraer registros modificados desde la base operativa sin leer toda la tabla cada madrugada:

- Carga incremental por marca de agua: compara una columna `fecha_actualizacion` con la última ejecución exitosa.
- Captura de datos de cambio: lee el registro de transacciones del motor para detectar inserciones, actualizaciones y borrados físicos.

```sql
-- Consulta de carga incremental por marca de agua usada en el laboratorio
INSERT INTO staging_ventas (id_venta, id_cliente, monto, fecha_actualizacion)
SELECT v.id_venta, v.id_cliente, v.monto, v.fecha_actualizacion
FROM ventas_origen v
WHERE v.fecha_actualizacion > :ultima_fecha_exitosa
  AND v.estado <> 'ANULADA';
```

La calidad de los datos se evalúa antes de publicar el lote mediante seis dimensiones básicas que acordamos verificar en el script de auditoría: exactitud, completitud, consistencia, unicidad, validez y oportunidad. Un lote que presente más de dos por ciento de valores nulos en claves foráneas debe abortar la carga y enviar una alerta al equipo de ingeniería.

## Procesamiento analítico y cubos

El procesamiento analítico en línea permite explorar datos multidimensionales de forma interactiva a velocidades de segundos mediante agregaciones precalculadas. Para recorrer las jerarquías de negocio, el analista cuenta con cinco operaciones básicas:

- Subir de nivel (`roll-up`): agrupa los datos hacia un nivel jerárquico más resumido, por ejemplo de mes a trimestre.
- Bajar de detalle (`drill-down`): navega desde un resumen hacia un nivel más fino, como pasar de región a sucursal.
- Cortar por una dimensión (`slice`): fija un único valor de una dimensión para obtener una vista plana del cubo.
- Recortar un subcubo (`dice`): selecciona rangos o múltiples valores en dos o más dimensiones al mismo tiempo.
- Rotar ejes (`pivot`): intercambia la posición de filas y columnas para reorientar la lectura de los totales.

El almacenamiento físico del cubo sigue tres arquitecturas clásicas que ofrecen compromisos opuestos entre velocidad de consulta y frescura de la información. El modo multidimensional almacena los datos y las agregaciones en una estructura matricial propietaria fuera de la base relacional, ofreciendo la respuesta más rápida.

El modo relacional mantiene tanto los hechos como los resúmenes en tablas SQL estándar, lo que permite manejar volúmenes enormes sin límite práctico de memoria pero con consultas más lentas. El modo híbrido guarda los datos detallados en tablas relacionales y únicamente las agregaciones frecuentes en el motor multidimensional para equilibrar ambos mundos.

## Indicadores de gestión y visualización

Un indicador clave de rendimiento es una métrica cuantitativa alineada directamente con un objetivo estratégico de la empresa, acompañada de una meta y una periodicidad de revisión. No todo número que aparece en una pantalla merece ese nombre; por ejemplo, el total de clics sin contexto de conversión funciona apenas como una métrica operativa.

Los criterios SMART ayudan a redactar metas confiables para cualquier tablero gerencial antes de empezar a maquetar gráficos: específico, medible, alcanzable, relevante y delimitado en el tiempo. Un enunciado como "mejorar las ventas" incumple el criterio porque carece de porcentaje objetivo y fecha límite de evaluación.

### Fórmulas de negocio en Power BI y DAX

En el Parcial 2 evaluaremos el cálculo correcto de variación interanual y margen bruto usando medidas dinámicas en DAX en lugar de columnas calculadas pesadas. La fórmula de margen bruto porcentual divide la diferencia entre ingresos y costos entre los ingresos totales:

$$\text{Margen Bruto (\%)} = \frac{\text{Ingresos} - \text{Costos}}{\text{Ingresos}} \times 100$$

La rotación de inventario mide cuántas veces la empresa vende y repone su existencia promedio durante un periodo determinado. Un valor alto suele señalar ventas dinámicas o bajo exceso de stock, aunque si sube demasiado puede advertir riesgo de quiebre en anaquel:

$$\text{Rotación de Inventario} = \frac{\text{Costo de Ventas}}{\text{Inventario Promedio}}$$

```dax
Ventas Año Anterior =
CALCULATE(
    SUM(HechoVentas[Monto]),
    SAMEPERIODLASTYEAR(DimFecha[Fecha])
)
```

Al momento de diseñar el tablero ejecutivo del Proyecto Final, conviene aplicar la regla de la jerarquía visual en forma de Z: los tres o cuatro indicadores principales van en la franja superior, las tendencias temporales ocupan el bloque central y las tablas de detalle quedan en la parte inferior.

La elección del tipo de gráfico debe responder a la relación de los datos y no al gusto estético del diseñador. Para mostrar la evolución continua de una variable en el tiempo se recomienda un gráfico de líneas, mientras que para comparar magnitudes entre categorías discretas conviene usar barras horizontales o verticales.

El uso de gráficos de torta se desaconseja estrictamente cuando hay más de cuatro o cinco categorías o cuando las proporciones son parecidas entre sí. El ojo humano distingue con mucha menor precisión los ángulos que las longitudes alineadas sobre una misma base común.

## Gobernanza y ética en los datos

Un catálogo de datos corporativo documenta el linaje, la definición de negocio, la frecuencia de actualización y el propietario técnico de cada tabla publicada. Esta herramienta evita que dos gerencias presenten números distintos bajo el mismo nombre de indicador durante una reunión ejecutiva.

El control de acceso basado en filas permite que un único tablero publicado sirva a distintos gerentes regionales mostrando únicamente las sucursales que les corresponden. En lugar de duplicar diez archivos separados por zona, la regla filtra dinámicamente la dimensión geográfica usando el correo del usuario autenticado.

En materia de privacidad, las técnicas de anonimización eliminan de forma irreversible los identificadores personales como cédula, correo o teléfono antes de incorporar registros a un entorno de analítica abierta. Por su parte, la seudonimización sustituye esos identificadores por un código temporal reversible únicamente mediante una tabla clave resguardada por seguridad.

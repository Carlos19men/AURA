# Apuntes de Investigación de Operaciones

Semestre 2026-II · Profesor: Ing. Carlos Mendoza · Sección 02 · Aula 3-B04. Estos apuntes resumen la teoría, los algoritmos, las fórmulas de clase y el plan de evaluación de la materia Investigación de Operaciones.

## 1. Plan de evaluación y logística

En Investigación de Operaciones la nota final se distribuye en evaluaciones teóricas, prácticas computacionales y un proyecto aplicado en equipo. La asistencia a las prácticas de laboratorio los viernes no otorga puntos extra, pero es requisito para defender el taller grupal.

| Evaluación | Ponderación | Fecha tentativa | Tema principal |
| --- | --- | --- | --- |
| Parcial 1 | 20% | 16 de octubre de 2026 | Modelado LP y método Simplex |
| Taller de software (Python/PuLP) | 15% | 30 de octubre de 2026 | Resolución y análisis de sensibilidad |
| Parcial 2 | 25% | 20 de noviembre de 2026 | Dualidad, transporte y asignación |
| Parcial 3 | 20% | 11 de diciembre de 2026 | Redes, PERT/CPM y teoría de colas |
| Proyecto final integrador | 20% | 18 de diciembre de 2026 | Caso real de optimización e inventarios |

El Parcial 1 de Investigación de Operaciones tiene una duración de 90 minutos y se permite llevar calculadora científica no programable y una hoja de fórmulas escrita a mano por una sola cara.

El Parcial 2 de Investigación de Operaciones dura 110 minutos, no permite hoja de fórmulas impresa, pero el profesor entrega las tablas de precios sombra y el cuadro inicial del método de transporte.

Las entregas tardías del taller de software sufren una penalización de 2 puntos menos por cada día calendario de retraso y no se aceptan pasadas 72 horas de la fecha límite.

Las consultas con el profesor Mendoza se atienden los martes de 2:00 p. m. a 4:00 p. m. en el cubículo 214 del edificio de Ingeniería Industrial; para dudas por correo se debe colocar "[IO-2026-II]" en el asunto.

## 2. Programación Lineal (PL)

### 2.1 Componentes de un modelo

Un modelo de programación lineal consta de tres elementos obligatorios: variables de decisión no negativas, una función objetivo lineal que se maximiza o minimiza, y un conjunto de restricciones lineales expresadas como desigualdades o igualdades.

Las suposiciones clásicas de la programación lineal son proporcionalidad (cada unidad aporta la misma tasa), aditividad (sin efectos cruzados entre variables), divisibilidad (se admiten valores reales fraccionarios) y certidumbre (los parámetros son constantes conocidas).

Cuando un problema exige que las variables de decisión tomen únicamente valores enteros, deja de ser programación lineal continua y pasa a llamarse programación lineal entera (PLE), donde el redondeo de la solución óptima continua puede producir infactibilidad.

### 2.2 Variables de holgura, exceso y artificiales

Una variable de holgura (slack) se suma al lado izquierdo de una restricción de tipo menor o igual que (≤) para convertirla en igualdad y representa el recurso no utilizado.

Una variable de exceso (surplus) se resta al lado izquierdo de una restricción de tipo mayor o igual que (≥) para convertirla en igualdad y representa el excedente por encima del requerimiento mínimo.

Una variable artificial se añade a restricciones de tipo ≥ o = únicamente para construir una solución básica factible inicial en el método Simplex, y no posee significado físico ni económico en el problema real.

## 3. Método Simplex y sus variantes

### 3.1 Algoritmo Simplex Primal

El método Simplex primal parte siempre de una solución básica factible y se desplaza entre vértices adyacentes del politopo factible hasta alcanzar la optimalidad, buscando mejorar el valor de la función objetivo en cada iteración.

En maximización con Simplex primal, la variable que entra a la base es la que tiene el coeficiente más negativo en la fila Z (criterio de optimalidad); si todos los coeficientes en la fila Z son mayores o iguales a cero, se ha alcanzado el óptimo.

La regla de la razón mínima en Simplex primal selecciona la variable que sale de la base dividiendo los valores del lado derecho (RHS) entre los coeficientes estrictamente positivos de la columna pivote y eligiendo el menor cociente.

### 3.2 Método de la Gran M vs. Método de Dos Fases

El método de la Gran M penaliza las variables artificiales en la función objetivo usando una constante positiva suficientemente grande M (se resta M en maximización y se suma M en minimización), resolviendo el modelo en un solo tableau.

El método de Dos Fases evita los errores numéricos de elegir un valor arbitrario para M: en la Fase I minimiza la suma de las variables artificiales y, si el óptimo es cero, las elimina para optimizar la función objetivo original en la Fase II.

### 3.3 Casos especiales en Simplex

Se presenta degeneración cuando una o más variables básicas toman valor cero, lo cual puede ocasionar empates en la razón mínima y, en casos raros, ciclado entre las mismas bases sin mejorar Z.

Existen soluciones óptimas alternativas (múltiples) cuando una variable no básica posee un costo reducido igual a cero en el tableau óptimo, lo que significa que cualquier combinación convexa de los dos vértices óptimos también es óptima.

Un problema es no acotado en maximización cuando la variable entrante tiene todos los coeficientes de su columna menores o iguales a cero, impidiendo aplicar la razón mínima y haciendo crecer Z hacia infinito.

Un problema es infactible cuando, al concluir la Fase I del método de Dos Fases o el método de la Gran M, permanece al menos una variable artificial en la base con valor estrictamente mayor que cero.

## 4. Dualidad y análisis de sensibilidad

Todo problema de programación lineal primal tiene asociado un problema dual: si el primal maximiza con restricciones ≤, el dual minimiza con restricciones ≥, y el número de restricciones del dual coincide con el número de variables del primal.

El teorema de la dualidad fuerte establece que si el problema primal posee una solución óptima finita, entonces el dual también tiene una solución óptima finita y ambos alcanzan exactamente el mismo valor en su función objetivo.

El teorema de la holgura complementaria indica que, en el óptimo, el producto de cada variable primal por la holgura o exceso de su restricción dual correspondiente es igual a cero.

El precio sombra (o valor dual) de una restricción mide en cuánto cambia el valor óptimo de Z cuando el lado derecho de dicha restricción aumenta en una unidad, siempre que se mantenga dentro del rango de factibilidad.

```text
Maximizar Z = 40x1 + 30x2
Sujeto a:
  2x1 + x2 <= 100   (horas de corte)
  x1 + 2x2 <= 80    (horas de ensamblaje)
  x1, x2 >= 0
```

En Python con la librería PuLP, este problema se formula creando un objeto LpProblem con LpMaximize, declarando las variables LpVariable con lowBound=0 y llamando a prob.solve() para obtener el estado óptimo.

```python
import pulp
prob = pulp.LpProblem("Carpinteria", pulp.LpMaximize)
x1 = pulp.LpVariable("x1", lowBound=0)
x2 = pulp.LpVariable("x2", lowBound=0)
prob += 40 * x1 + 30 * x2
prob += 2 * x1 + x2 <= 100
prob += x1 + 2 * x2 <= 80
prob.solve()
```

### 4.1 Simplex Dual vs. Simplex Primal

El método Simplex dual se aplica cuando la tabla inicial ya cumple la condición de optimalidad en la fila Z, pero es infactible porque al menos un lado derecho (RHS) es negativo; primero elige la variable saliente y luego la entrante.

A diferencia del Simplex primal, en el Simplex dual la variable que sale es aquella con el valor RHS más negativo, y la variable que entra se escoge minimizando el valor absoluto del cociente entre el coeficiente de la fila Z y los coeficientes estrictamente negativos de la fila pivote.

## 5. Problema de transporte y asignación

El problema de transporte busca enviar unidades desde m orígenes con oferta conocida hasta n destinos con demanda conocida minimizando el costo total de envío; está balanceado cuando la suma total de ofertas iguala la suma total de demandas.

Cuando el problema de transporte está desbalanceado, se añade un origen ficticio (si falta oferta) o un destino ficticio (si falta demanda) con costos unitarios de transporte iguales a cero para equilibrar el modelo.

- Método de la Esquina Noroeste: asigna lo máximo posible empezando en la celda superior izquierda (1,1) sin mirar los costos unitarios; es muy rápido pero suele producir soluciones iniciales costosas.
- Método del Costo Mínimo: prioriza sistemáticamente las celdas con el menor costo unitario disponible en la tabla hasta agotar ofertas y demandas.
- Método de Aproximación de Vogel (VAM): calcula penalizaciones restando los dos menores costos de cada fila y columna, y asigna en la celda más barata de la línea con mayor penalización.

El problema de asignación es un caso particular del problema de transporte donde m es igual a n y todas las ofertas y demandas valen exactamente 1; se resuelve de forma eficiente mediante el método Húngaro.

El método Húngaro consta de cuatro pasos principales: restar el mínimo de cada fila, restar el mínimo de cada columna, cubrir todos los ceros con la cantidad mínima de líneas rectas y ajustar los elementos descubiertos si el número de líneas es menor que n.

## 6. Modelos de redes y gestión de proyectos

El problema de la ruta más corta encuentra el trayecto de menor distancia o costo entre un nodo fuente y un nodo destino; cuando todos los arcos tienen pesos no negativos se utiliza el algoritmo de Dijkstra.

El algoritmo de flujo máximo (Ford-Fulkerson) calcula la mayor cantidad de flujo que puede enviarse desde un nodo origen hasta un sumidero respetando las capacidades individuales de cada arco mediante la búsqueda de rutas de aumento en la red residual.

El método de la ruta crítica (CPM) asume duraciones de actividades determinísticas (conocidas con certeza) y permite calcular tiempos tempranos, tiempos tardíos y holguras para identificar qué tareas no pueden retrasarse sin atrasar todo el proyecto.

El método PERT, en contraste con CPM, maneja incertidumbre en las duraciones usando tres estimaciones por actividad: tiempo optimista (a), tiempo más probable (m) y tiempo pesimista (b).

La fórmula del tiempo esperado de una actividad en PERT es:

$$t_e = \frac{a + 4m + b}{6}$$

La varianza de una actividad en PERT se calcula como $\sigma^2 = \left(\frac{b - a}{6}\right)^2$, y la varianza total del proyecto se obtiene sumando únicamente las varianzas de las actividades pertenecientes a la ruta crítica.

## 7. Teoría de colas (Líneas de espera)

Un sistema de colas se describe mediante la notación de Kendall $A/B/c/K/N/D$, donde $A$ indica la distribución de llegadas, $B$ la distribución del tiempo de servicio y $c$ el número de servidores en paralelo.

En un modelo $M/M/1$ las llegadas siguen un proceso de Poisson con tasa $\lambda$, los tiempos de servicio son exponenciales con tasa $\mu$, existe un único servidor y la condición de estabilidad exige que la utilización $\rho = \lambda / \mu$ sea estrictamente menor que 1.

| Métrica | Modelo M/M/1 (1 servidor) | Significado práctico |
| --- | --- | --- |
| $\rho = \lambda / \mu$ | Factor de utilización | Probabilidad de que el servidor esté ocupado |
| $L_q = \frac{\rho^2}{1 - \rho}$ | Clientes promedio en cola | Personas esperando sin ser atendidas |
| $W_q = \frac{\lambda}{\mu(\mu - \lambda)}$ | Tiempo promedio en cola | Demora antes de iniciar el servicio |
| $W = \frac{1}{\mu - \lambda}$ | Tiempo promedio en el sistema | Suma del tiempo en cola más el servicio |

En un modelo $M/M/c$ existen varios servidores idénticos compartiendo una sola fila de espera común; la condición de estabilidad cambia a $\rho = \lambda / (c\mu) < 1$, lo cual reduce notablemente el tiempo de espera frente a tener $c$ colas separadas independientes.

La ley de Little ($L = \lambda W$) es válida para casi cualquier sistema de colas en estado estable independientemente de las distribuciones de llegada o servicio, relacionando el número promedio de clientes con su tiempo promedio de permanencia.

## 8. Modelos de inventarios

El modelo clásico de cantidad económica de pedido (EOQ) busca equilibrar los costos anuales de ordenar y de mantener inventario asumiendo demanda constante y conocida, entrega instantánea y ausencia de faltantes.

$$Q^* = \sqrt{\frac{2DS}{H}}$$

En la fórmula del EOQ, $D$ representa la demanda anual en unidades, $S$ es el costo fijo por emitir una orden de compra y $H$ es el costo anual de mantener una unidad almacenada.

El modelo EOQ con descuentos por cantidad no siempre tiene su óptimo en el punto $Q^*$ de cada tramo de precio; se debe verificar si $Q^*$ es factible dentro del intervalo y también evaluar los costos totales en los puntos de quiebre superiores para elegir el menor costo total anual.

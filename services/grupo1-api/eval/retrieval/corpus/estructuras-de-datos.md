# Estructuras de Datos — Apuntes de Clase

Apuntes tomados durante el trimestre en la materia Estructuras de Datos. Incluyen el plan de evaluación, políticas del curso, implementaciones en pseudocódigo y notas de laboratorio sobre arreglos, listas, pilas, colas, árboles, grafos y tablas hash.

## Plan de Evaluación y Políticas del Curso

En el trimestre 2026-II de Estructuras de Datos el profesor indicó que la nota definitiva se calcula sobre 100 puntos exactos, sin redondeo automático hacia arriba si el estudiante queda en 9,4 puntos.

| Evaluación | Peso (%) | Fecha | Modalidad |
| --- | --- | --- | --- |
| Primer Parcial | 20% | 14 de octubre de 2026 | Escrito individual |
| Segundo Parcial | 25% | 18 de noviembre de 2026 | Escrito individual |
| Tercer Parcial | 25% | 9 de diciembre de 2026 | Escrito individual |
| Proyecto 1: Simulador de Colas | 15% | 30 de octubre de 2026 | Parejas en repositorio |
| Proyecto 2: Motor de Grafos | 15% | 2 de diciembre de 2026 | Parejas en repositorio |

El Primer Parcial de Estructuras de Datos evalúa exclusivamente análisis asintótico, arreglos dinámicos, listas enlazadas y pilas; se realiza en el aula A-204 durante 110 minutos sin calculadora ni formulario impreso.

El Segundo Parcial de Estructuras de Datos abarca árboles binarios de búsqueda, AVL, montículos binarios y tablas hash; a diferencia del primero, dura 120 minutos y se permite una hoja tamaño carta manuscrita por una sola cara.

El Tercer Parcial de Estructuras de Datos cubre grafos, recorridos, árboles de expansión mínima y caminos más cortos; se realiza en el laboratorio L-105 con una duración de 120 minutos y sin apuntes.

### Políticas de Entrega y Reprogramación

La política de entregas tardías para los proyectos de Estructuras de Datos aplica un descuento de 15% por cada día calendario de retraso hasta un máximo de tres días; pasado ese lapso la entrega recibe cero puntos sin excepción.

La política de reprogramación de parciales en Estructuras de Datos exige consignar constancia médica o laboral validada ante coordinación dentro de las 48 horas hábiles siguientes a la fecha del examen; no aplica bajo ningún concepto para los proyectos.

El profesor atiende consultas de Estructuras de Datos los martes y jueves de 2:00 pm a 4:00 pm en el cubículo 312 del edificio de Ingeniería, o por el canal oficial del curso en Discord.

## Análisis Asintótico y Complejidad

La notación O grande (Big-O) establece una cota superior asintótica para el tiempo de ejecución o el consumo de memoria de un algoritmo cuando el tamaño de la entrada n tiende a infinito.

La notación Omega grande (Ω) define una cota inferior asintótica, garantizando que el algoritmo necesitará al menos esa cantidad de operaciones en el mejor caso o para entradas suficientemente grandes.

La notación Theta grande (Θ) representa una cota ajustada simultáneamente por arriba y por abajo, lo cual significa que el crecimiento real del algoritmo coincide con esa función salvo constantes multiplicativas.

El teorema maestro permite resolver recurrencias de la forma siguiente para algoritmos de divide y vencerás:

```text
T(n) = a * T(n / b) + f(n), con a >= 1 y b > 1
```

Por ejemplo, cuando `a = 2`, `b = 2` y `f(n) = Θ(n)`, el costo de combinar las mitades domina de forma equilibrada cada nivel del árbol de recursión y resulta en `T(n) = Θ(n log n)`.

Un error común en los parciales es confundir complejidad temporal amortizada con complejidad temporal en el peor caso individual.

## Estructuras Lineales

### Arreglos Dinámicos y Listas Enlazadas

Un arreglo dinámico almacena elementos en posiciones contiguas de memoria, permitiendo acceso directo en tiempo constante O(1) mediante aritmética de índices.

Cuando un arreglo dinámico se llena por completo, duplica su capacidad reservando un nuevo bloque y copiando los elementos existentes; aunque esa inserción puntual cuesta O(n), el costo amortizado de insertar al final sigue siendo O(1).

Una lista simplemente enlazada guarda cada dato en un nodo independiente con un apuntador al siguiente nodo; insertar al inicio cuesta O(1), pero acceder al elemento en la posición k requiere recorrer la lista en O(n).

Una lista doblemente enlazada añade un apuntador al nodo anterior en cada elemento, facilitando la eliminación de un nodo conocido en O(1) a cambio de consumir más memoria por nodo.

Una lista circular enlazada conecta el último nodo nuevamente con el primero, por lo que resulta útil para planificar turnos rotativos donde no existe un final estricto.

### Pilas y Colas

Una pila sigue la disciplina LIFO (último en entrar, primero en salir), donde tanto las operaciones de apilar como las de desapilar se realizan exclusivamente sobre el tope en tiempo O(1).

Entre las aplicaciones típicas de una pila estudiadas en clase se encuentran:

- Evaluación de expresiones aritméticas en notación postfija.
- Verificación de balanceo de paréntesis, corchetes y llaves en un compilador.
- Simulación de la pila de llamadas de funciones recursivas y retroceso en búsquedas.

Una cola simple basada en arreglo sigue la disciplina FIFO (primero en entrar, primero en salir), pero al desencolar elementos del frente deja espacios desperdiciados al inicio que no se reutilizan.

Una cola circular resuelve el desperdicio de espacio en arreglos usando aritmética modular para envolver los índices del frente y del final:

```text
final = (final + 1) % capacidad
frente = (frente + 1) % capacidad
```

Una cola de doble extremo permite insertar y eliminar elementos tanto por el frente como por el final en tiempo constante O(1) cuando se implementa con una lista doblemente enlazada.

## Algoritmos de Ordenamiento

El algoritmo Merge Sort divide recursivamente el arreglo en dos mitades hasta llegar a subarreglos de tamaño uno y luego los mezcla en orden; garantiza O(n log n) en el mejor, promedio y peor caso, es estable, y requiere O(n) de memoria auxiliar.

El algoritmo Quick Sort elige un pivote, particiona los elementos menores a la izquierda y mayores a la derecha y ordena ambos lados de forma recursiva; su tiempo promedio es O(n log n), pero en el peor caso degrada a O(n²) si se escoge mal el pivote, y no es estable.

| Algoritmo | Mejor caso | Promedio | Peor caso | Memoria auxiliar | Estable |
| --- | --- | --- | --- | --- | --- |
| Insertion Sort | O(n) | O(n²) | O(n²) | O(1) | Sí |
| Merge Sort | O(n log n) | O(n log n) | O(n log n) | O(n) | Sí |
| Quick Sort | O(n log n) | O(n log n) | O(n²) | O(log n) | No |
| Heap Sort | O(n log n) | O(n log n) | O(n log n) | O(1) | No |

Insertion Sort es muy eficiente cuando el arreglo ya está casi ordenado porque el ciclo interno se detiene rápido, lo que explica por qué algunas bibliotecas híbridas lo usan para subarreglos pequeños.

Heap Sort transforma el arreglo en un montículo binario y extrae repetidamente el elemento máximo hacia el final del arreglo; no requiere memoria adicional significativa, aunque en la práctica suele tener peor localidad de caché que Quick Sort.

## Árboles y Montículos

Un árbol binario de búsqueda (ABB) cumple la propiedad de que para cada nodo, todos los valores en su subárbol izquierdo son estrictamente menores y todos los valores en su subárbol derecho son estrictamente mayores.

Si las claves se insertan en un ABB en orden estrictamente creciente sin balanceo, la estructura degenera en una lista enlazada y las búsquedas pasan de O(log n) a O(n).

El recorrido en orden (inorden) de un árbol binario de búsqueda visita primero el subárbol izquierdo, luego la raíz y por último el subárbol derecho, produciendo los elementos ordenados de menor a mayor.

El recorrido en preorden visita la raíz antes que sus hijos y resulta útil para serializar o reconstruir la estructura exacta de un árbol, mientras que el recorrido en postorden visita los hijos antes que la raíz y se emplea para liberar memoria de abajo hacia arriba.

### Árboles Balanceados: AVL y Rojo-Negro

Un árbol AVL mantiene un factor de equilibrio igual a la altura del subárbol derecho menos la altura del subárbol izquierdo, exigiendo que para todo nodo ese valor permanezca estrictamente en {-1, 0, 1}.

Cuando una inserción o eliminación rompe el equilibrio en un árbol AVL, se aplican rotaciones simples (izquierda o derecha) o rotaciones dobles (izquierda-derecha o derecha-izquierda) para restaurar la altura logarítmica en O(log n).

Un árbol Rojo-Negro es otro árbol binario auto-balanceable que utiliza un bit de color por nodo y permite un balanceo un poco más laxo que el AVL; en consecuencia, sus búsquedas pueden ser ligeramente más lentas, pero realiza menos rotaciones durante inserciones y eliminaciones frecuentes.

La altura máxima garantizada de un árbol Rojo-Negro con n nodos no supera `2 * log2(n + 1)`, mientras que un AVL mantiene una cota más estricta cercana a `1.44 * log2(n + 2)`.

### Montículos Binarios

Un min-heap es un árbol binario completo almacenado en un arreglo donde la clave de cada nodo padre es menor o igual que la de sus hijos, garantizando que el elemento mínimo siempre se encuentre en la raíz.

Un max-heap invierte esa relación de orden: la clave de cada nodo padre es mayor o igual que la de sus hijos, de modo que el máximo se consulta en O(1) en la raíz y se extrae en O(log n).

Para un nodo ubicado en el índice `i` de un montículo indexado desde cero, las posiciones de sus parientes directos se calculan con estas expresiones:

```text
padre(i) = floor((i - 1) / 2)
hijo_izq(i) = 2 * i + 1
hijo_der(i) = 2 * i + 2
```

La operación de construir un montículo desde un arreglo desordenado aplicando hundimiento de abajo hacia arriba tiene complejidad temporal lineal O(n), no O(n log n).

## Tablas Hash

Una tabla hash transforma una clave arbitraria en un índice válido del arreglo mediante una función de dispersión determinista y de cálculo rápido, buscando ofrecer inserciones y búsquedas en O(1) promedio.

El factor de carga de una tabla hash se define como la razón `α = n / m`, donde `n` es la cantidad de elementos almacenados y `m` es el tamaño total de la tabla o número de cubetas.

En la resolución de colisiones por encadenamiento separado, cada casilla de la tabla apunta a una lista enlazada donde se almacenan todas las claves que colisionaron en ese mismo índice; la tabla puede aceptar un factor de carga mayor que 1.

En el direccionamiento abierto (sondeo lineal, cuadrático o doble hashing), todas las claves se guardan directamente dentro del mismo arreglo buscando la siguiente casilla libre según una secuencia de prueba; por ello el factor de carga nunca puede superar 1.

El sondeo lineal en direccionamiento abierto sufre de agrupamiento primario, fenómeno donde bloques contiguos de casillas ocupadas crecen cada vez más rápido y degradan el tiempo de búsqueda.

Cuando el factor de carga supera un umbral fijado en la práctica (por ejemplo 0,75 en direccionamiento abierto), se ejecuta un rehashing: se crea una nueva tabla de tamaño aproximado al doble (preferiblemente un número primo) y se reinsertan todas las claves existentes.

## Grafos y Algoritmos sobre Grafos

Un grafo `G = (V, E)` consta de un conjunto de vértices `V` y un conjunto de aristas `E`; si los pares de vértices son ordenados se trata de un grafo dirigido, y si una arista conecta ambos extremos sin sentido preferencial es no dirigido.

La matriz de adyacencia consume O(|V|²) de memoria sin importar cuántas aristas existan, pero permite verificar si hay una arista entre dos vértices específicos en O(1); conviene usarla para grafos densos.

La lista de adyacencia consume O(|V| + |E|) de memoria y resulta mucho más eficiente en espacio para grafos dispersos, donde la mayoría de los pares de vértices no están conectados.

### Recorridos y Caminos Mínimos

El recorrido en anchura (BFS) explora los vértices nivel por nivel utilizando una cola FIFO, por lo que en grafos no ponderados garantiza encontrar el camino con menor número de aristas desde el vértice origen.

El recorrido en profundidad (DFS) avanza tan lejos como sea posible por una rama antes de retroceder, usando una pila explícita o recursión; es la base para detectar ciclos, calcular componentes fuertemente conexas y obtener el orden topológico en grafos acíclicos dirigidos.

El algoritmo de Dijkstra calcula caminos más cortos desde un vértice origen hacia todos los demás en grafos con pesos no negativos, utilizando una cola de prioridad para expandir siempre el vértice tentativo más cercano.

El algoritmo de Bellman-Ford también resuelve caminos más cortos desde un único origen, pero a diferencia de Dijkstra admite aristas con pesos negativos y es capaz de detectar ciclos de peso negativo alcanzables desde el origen en tiempo O(|V| · |E|).

En el laboratorio de Estructuras de Datos se destacó que para construir un árbol de expansión mínima en grafos conexos no dirigidos se pueden emplear Kruskal (ordenando aristas y usando conjuntos disjuntos Union-Find) o Prim (creciendo el árbol desde un vértice inicial con una cola de prioridad).

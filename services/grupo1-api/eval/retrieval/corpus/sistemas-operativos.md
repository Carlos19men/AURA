# Apuntes de Sistemas Operativos — Semestre 2026-2

## Información general y plan de evaluación

Estos apuntes corresponden a la cátedra de Sistemas Operativos dictada por el Prof. Carlos Mendoza en la Escuela de Ingeniería en Informática, los lunes y miércoles de 2:00 p. m. a 4:00 p. m. en el laboratorio B-204.

El objetivo principal de la materia es comprender cómo el núcleo del sistema administra el procesador, la memoria principal, el almacenamiento secundario y la sincronización entre procesos concurrentes en entornos Linux y POSIX.

| Evaluación | Fecha | Porcentaje | Contenido |
| --- | --- | --- | --- |
| Parcial 1 | 19/10/2026 | 25% | Procesos, hilos y planificación de CPU |
| Parcial 2 | 23/11/2026 | 25% | Sincronización, interbloqueos y memoria |
| Proyecto práctico | 07/12/2026 | 30% | Simulador de planificador en C |
| Laboratorios semanales | Continuo | 20% | Cinco prácticas en Linux con gcc |

El proyecto práctico de Sistemas Operativos se entrega en parejas mediante un repositorio Git y debe compilar sin advertencias usando la bandera `-Wall` en Ubuntu 24.04.

Para el primer parcial de Sistemas Operativos solo se permite llevar una hoja tamaño carta manuscrita con fórmulas de tiempo de espera y retorno, sin ejemplos resueltos.

Para el segundo parcial de Sistemas Operativos se prohíbe llevar formulario manuscrito porque el profesor entrega una hoja impresa con las primitivas de semáforos y la estructura de tabla de páginas.

Los laboratorios semanales tienen una tolerancia máxima de quince minutos para entregar el archivo comprimido; después de ese margen la calificación se penaliza con cuatro puntos menos.

## Procesos e hilos

Un proceso es un programa en ejecución que posee su propio espacio de direcciones aislado, un bloque de control de proceso (PCB) y recursos asignados por el sistema operativo como descriptores de archivo.

### Estados de un proceso

El modelo clásico de cinco estados contempla: nuevo, listo, en ejecución, bloqueado y terminado. Un proceso pasa de ejecución a bloqueado únicamente cuando espera un evento externo o una operación de entrada/salida.

Un proceso pasa de ejecución a listo cuando se agota su cuanto de tiempo asignado por el temporizador de hardware o cuando llega un proceso de mayor prioridad en un sistema expropiativo.

En Linux, la llamada al sistema `fork()` duplica el proceso actual creando un hijo con un identificador PID distinto, mientras que `exec()` reemplaza la imagen de memoria del proceso sin cambiar su PID.

### Hilos y concurrencia

Un hilo es la unidad básica de ejecución dentro de un proceso y comparte el código, el segmento de datos y los archivos abiertos con sus hermanos, pero mantiene su propia pila de ejecución y sus registros de CPU.

Los hilos a nivel de usuario (ULT) son gestionados por una biblioteca sin intervención del núcleo, lo que hace muy rápido el cambio de contexto, pero si un hilo se bloquea en una llamada al sistema se detiene todo el proceso.

Los hilos a nivel de núcleo (KLT) son planificados directamente por el sistema operativo, permitiendo aprovechar múltiples núcleos y evitando que el bloqueo de un hilo paralice al resto del proceso, aunque con mayor sobrecarga.

```c
#include <unistd.h>
#include <stdio.h>

int main() {
    pid_t pid = fork();
    if (pid == 0) {
        printf("Soy el hijo con PID %d\n", getpid());
    }
    return 0;
}
```

## Planificación de CPU

El planificador a corto plazo selecciona qué proceso de la cola de listos recibirá la CPU a continuación y se ejecuta con muchísima frecuencia, generalmente cada pocos milisegundos.

El planificador a mediano plazo gestiona el intercambio (swapping) entre memoria principal y disco secundario para controlar el grado de multiprogramación del sistema.

### Fórmulas de rendimiento

```text
Tiempo de retorno (Turnaround) = Tiempo de finalización - Tiempo de llegada
Tiempo de espera (Waiting)     = Tiempo de retorno - Ráfaga de CPU
Tiempo de respuesta (Response) = Primer instante en CPU - Tiempo de llegada
```

El efecto convoy ocurre en el algoritmo FCFS cuando varios procesos cortos quedan detenidos detrás de un proceso muy largo, disparando el tiempo promedio de espera del sistema.

El algoritmo SJF no expropiativo selecciona el proceso con la menor ráfaga de CPU estimada y minimiza teóricamente el tiempo promedio de espera, pero requiere predecir la duración de la siguiente ráfaga.

El algoritmo SRTF es la versión expropiativa de SJF: si llega un proceso cuya ráfaga restante es menor que la del proceso actual, el planificador interrumpe al proceso en curso y cede la CPU al recién llegado.

Round Robin asigna un cuanto fijo `q` a cada proceso en orden circular. Si `q` es demasiado grande el algoritmo degenera en FCFS; si `q` es demasiado pequeño la sobrecarga por cambios de contexto degrada el rendimiento.

| Algoritmo | Expropiativo | Ventaja principal | Riesgo principal |
| --- | --- | --- | --- |
| FCFS | No | Implementación sencilla con cola FIFO | Efecto convoy |
| SJF | No | Menor tiempo de espera promedio | Inanición de procesos largos |
| SRTF | Sí | Mejor respuesta a procesos cortos | Alta sobrecarga si hay muchas llegadas |
| Round Robin | Sí | Equidad en sistemas interactivos | Sensibilidad al tamaño del cuanto |

La inanición o postergación indefinida se corrige en planificación por prioridades aplicando la técnica de envejecimiento, que incrementa gradualmente la prioridad de los procesos que llevan mucho tiempo esperando.

## Sincronización y concurrencia

Una condición de carrera sucede cuando dos o más procesos o hilos acceden de forma concurrente a datos compartidos y el resultado final depende del orden exacto en que se intercalen sus instrucciones.

La sección crítica es el fragmento de código donde un proceso modifica recursos compartidos. Toda solución válida debe garantizar exclusión mutua, progreso y espera acotada.

Un mutex (candado de exclusión mutua) tiene propiedad estricta: únicamente el hilo que adquirió el candado puede liberarlo, lo cual protege secciones críticas cortas y evita liberaciones accidentales.

Un semáforo binario no exige propiedad estricta: un hilo distinto al que ejecutó `wait()` puede ejecutar `signal()`, por lo que también sirve para señalizar eventos entre productor y consumidor.

```c
// Operación clásica de espera en semáforo contador
while (S <= 0) {
    // espera activa
}
S--;
```

La inversión de prioridad ocurre cuando un hilo de baja prioridad sostiene un recurso necesario para uno de alta prioridad, y un hilo de prioridad media impide que el de baja termine; se mitiga con herencia de prioridad.

## Interbloqueos (Deadlocks)

Un interbloqueo ocurre cuando un conjunto de procesos queda esperando indefinidamente por eventos que solo pueden ser provocados por otro proceso del mismo conjunto.

### Condiciones de Coffman

Para que exista un interbloqueo deben cumplirse simultáneamente cuatro condiciones necesarias:

- Exclusión mutua: al menos un recurso no es compartible.
- Retención y espera: un proceso sostiene un recurso mientras pide otro.
- Sin expropiación: los recursos no se quitan por la fuerza.
- Espera circular: existe un ciclo de procesos esperando recursos entre sí.

El algoritmo del banquero evita interbloqueos verificando antes de conceder cada recurso si el sistema permanecería en un estado seguro donde todos los procesos puedan finalizar en algún orden.

La detección de interbloqueos permite que el sistema asigne recursos libremente y ejecuta periódicamente un grafo de espera para romper ciclos terminando procesos o expropiando recursos cuando ya ocurrió el bloqueo.

## Gestión de memoria

La vinculación de direcciones puede realizarse en tiempo de compilación (direcciones absolutas), en tiempo de carga (reubicables) o en tiempo de ejecución mediante una unidad de gestión de memoria (MMU).

### Paginación y segmentación

La paginación divide la memoria física en marcos de tamaño fijo y el espacio lógico en páginas del mismo tamaño, eliminando la fragmentación externa pero dejando fragmentación interna en la última página.

La segmentación divide el programa en unidades lógicas de tamaño variable como código, pila y datos, evitando la fragmentación interna pero introduciendo fragmentación externa en la memoria principal.

El búfer de traducción adelantada (TLB) es una caché asociativa de alta velocidad que almacena traducciones recientes de número de página a número de marco para acelerar el acceso a memoria.

```text
Tiempo efectivo de acceso (EAT) = α * (t_TLB + t_mem) + (1 - α) * (t_TLB + 2 * t_mem)
```

En la fórmula anterior, `α` representa la tasa de aciertos del TLB, `t_TLB` es el tiempo de búsqueda en la caché asociativa y `t_mem` es el tiempo de acceso a la memoria principal.

### Memoria virtual y reemplazo de páginas

Un fallo de página se produce cuando un proceso intenta acceder a una página marcada como no válida en su tabla de páginas porque reside en el espacio de intercambio en disco y no en RAM.

La anomalía de Belady ocurre en el algoritmo de reemplazo FIFO cuando aumentar el número de marcos de memoria asignados provoca paradójicamente un mayor número de fallos de página.

El algoritmo LRU reemplaza la página que lleva más tiempo sin ser utilizada y no sufre la anomalía de Belady porque pertenece a la clase de algoritmos de pila.

El algoritmo de segunda oportunidad (reloj) aproxima a LRU usando un bit de referencia: si la página más antigua tiene el bit en 1, se pone en 0 y se le da una nueva oportunidad antes de expulsarla.

## Sistemas de archivos y E/S

El inodo en sistemas tipo Unix almacena los metadatos de un archivo (permisos, propietario, tamaño, marcas de tiempo y punteros a bloques de datos), pero no guarda el nombre del archivo.

El nombre del archivo se almacena en la entrada del directorio correspondiente, la cual asocia una cadena de texto con el número de inodo del archivo o subdirectorio.

En la asignación enlazada cada bloque de datos contiene un puntero al siguiente bloque, lo que elimina la fragmentación externa pero penaliza gravemente el acceso aleatorio al archivo.

En la asignación indexada todos los punteros a los bloques del archivo se reúnen en un bloque índice separado, permitiendo acceso aleatorio eficiente sin necesidad de bloques contiguos.

La planificación de disco SSTF atiende siempre la petición más cercana a la posición actual del cabezal, reduciendo el tiempo de búsqueda promedio pero pudiendo causar inanición en cilindros extremos.

El algoritmo de disco SCAN (ascensor) mueve el cabezal en una dirección atendiendo todas las peticiones pendientes hasta llegar al extremo del disco y luego invierte su sentido.

El algoritmo C-SCAN es una variante de SCAN que solo atiende peticiones en un sentido; al llegar al final del disco regresa rápidamente al inicio sin atender nada en el retorno, ofreciendo tiempos de espera más uniformes.

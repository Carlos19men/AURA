# Apuntes de Redes de Computadoras — Semestre 2026-2

Estos apuntes recogen la materia vista en la cátedra de Redes de Computadoras durante el período 2026-2, dictada en la Escuela de Ingeniería Informática. Incluyen el plan de evaluación oficial, el modelo de capas, protocolos de transporte y red, direccionamiento IPv4, enrutamiento, control de acceso al medio y ejemplos prácticos de laboratorio.

## Plan de evaluación y reglas de la materia

El semestre consta de cuatro evaluaciones principales con sus respectivas fechas definitivas. La nota mínima aprobatoria es 10 puntos sobre 20 y no se promedian decimales por debajo de 9,50 para redondear.

| Evaluación | Contenido | Porcentaje | Fecha |
| --- | --- | --- | --- |
| Parcial 1 | Capas física, enlace y modelo OSI/TCP-IP | 25% | 14 de octubre de 2026 |
| Parcial 2 | Capa de red, IPv4, subredes y enrutamiento | 30% | 18 de noviembre de 2026 |
| Laboratorio práctico | Configuración de VLAN, OSPFv2 y Wireshark | 25% | 2 de diciembre de 2026 |
| Proyecto integrador | Diseño de topología de campus en Packet Tracer | 20% | 9 de diciembre de 2026 |

El parcial 1 de Redes de Computadoras tiene una duración de 90 minutos y se permite llevar una hoja manuscrita de fórmulas por un solo lado. Está prohibido el uso de calculadoras programables o teléfonos celulares durante la prueba.

El parcial 2 de Redes de Computadoras tiene una duración de 120 minutos y exige resolver todos los cálculos de máscaras de subred en binario paso a paso. En esta prueba sí se permite calculadora científica básica no programable, pero no hoja de fórmulas.

El examen de reparación de Redes de Computadoras sustituye únicamente la calificación más baja entre el parcial 1 y el parcial 2, siempre que el estudiante haya asistido al menos al 75% de las clases teóricas. La fecha fijada para la reparación es el 16 de diciembre de 2026 y abarca todo el temario teórico.

La política de entregas tardías del proyecto integrador aplica una penalización del 15% sobre la nota obtenida por cada día calendario de retraso. Después de transcurridas 72 horas desde la hora límite, el repositorio del grupo queda cerrado y la calificación es cero.

Para el laboratorio práctico de Redes de Computadoras no existen entregas tardías porque la evaluación se realiza en vivo en el salón de telecomunicaciones. Los grupos son de máximo tres integrantes y cada estudiante debe defender individualmente al menos una captura de tráfico.

## Fundamentos y modelos de referencia

Una red de computadoras se define como un conjunto de nodos autónomos interconectados mediante enlaces cableados o inalámbricos que intercambian mensajes siguiendo reglas compartidas. Su desempeño suele medirse mediante rendimiento útil, retardo extremo a extremo y tasa de pérdida de paquetes.

### Modelo OSI y pila TCP/IP

El modelo OSI organiza las funciones de comunicación en siete capas jerárquicas: física, enlace de datos, red, transporte, sesión, presentación y aplicación. Cada capa ofrece servicios a la capa superior y oculta los detalles internos de implementación mediante interfaces bien definidas.

La pila TCP/IP condensa las capas superiores en una sola capa de aplicación y agrupa la comunicación con el medio en la capa de acceso a la red. En la práctica, el diseño de Internet se basa en cuatro niveles operativos: acceso a la red, Internet, transporte y aplicación.

El proceso de encapsulamiento agrega una cabecera distinta conforme los datos descienden por la pila del emisor antes de llegar al medio físico. En cada nivel la unidad de datos recibe un nombre diferente: segmento en transporte, paquete en red, trama en enlace y bits en la capa física.

### Retardo en redes de paquetes

El retardo nodal total que experimenta un paquete en un enrutador se descompone en cuatro sumandos independientes. La fórmula base utilizada en clase para estimar el tiempo por salto es:

```text
d_nodal = d_proc + d_cola + d_trans + d_prop
d_trans = L / R
d_prop = d / s
```

El retardo de transmisión depende exclusivamente del tamaño del paquete en bits (`L`) dividido entre el ancho de banda del enlace en bits por segundo (`R`). En contraste, el retardo de propagación depende de la distancia física del medio (`d`) y la velocidad de señal en ese cable (`s`), aproximadamente `2 x 10^8 m/s` en fibra óptica.

El retardo de cola ocurre cuando los paquetes llegan más rápido de lo que el enlace de salida puede despachar y deben esperar en el búfer del enrutador. Si la tasa de llegada supera de forma sostenida la capacidad de salida, el búfer se llena y se produce descarte de paquetes.

## Capa física y capa de enlace de datos

La capa física se encarga de convertir las tramas binarias en señales eléctricas, ópticas o electromagnéticas sobre el medio de transmisión. También define las características mecánicas de los conectores, la codificación de línea y la sincronización de reloj entre transmisor y receptor.

### Detección y control de errores

La verificación por redundancia cíclica (CRC) trata la secuencia de bits de una trama como coeficientes de un polinomio binario y la divide entre un polinomio generador conocido por ambas partes. El residuo de esa división aritmética en módulo 2 se añade al final de la trama para detectar errores de ráfaga.

El bit de paridad par agrega un único bit adicional de modo que el número total de unos en la palabra transmitida resulte siempre par. Aunque es extremadamente económico en procesamiento, no logra detectar cuando dos bits cambian simultáneamente durante la misma transmisión.

### Acceso múltiple al medio

CSMA/CD se emplea en redes Ethernet tradicionales por cable compartido para detectar colisiones mientras se transmite una trama. Cuando un nodo advierte la colisión, interrumpe su envío, transmite una señal de congestión y espera un tiempo aleatorio calculado mediante retroceso exponencial binario.

CSMA/CA se utiliza en redes inalámbricas IEEE 802.11 porque las radios no pueden escuchar colisiones en el aire mientras transmiten simultáneamente. Para reducir el riesgo, las estaciones emplean un temporizador de espera previo y opcionalmente intercambian tramas cortas de solicitud y permiso antes de enviar datos.

### Conmutación Ethernet y VLAN

Un conmutador de capa 2 mantiene una tabla de direcciones MAC que aprende dinámicamente observando la dirección de origen de cada trama entrante. Si la dirección de destino aún no figura en la tabla, el equipo difunde la trama por todos los puertos activos excepto el puerto por donde ingresó.

Las redes de área local virtuales (VLAN) bajo el estándar IEEE 802.1Q segmentan un mismo conmutador físico en múltiples dominios de difusión independientes. El enlace troncal entre dos conmutadores añade una etiqueta de 4 bytes en la cabecera Ethernet para identificar a qué VLAN pertenece cada trama.

Para evitar bucles físicos en topologías conmutadas redundantes se ejecuta el protocolo de árbol de expansión (STP). STP elige un puente raíz con el menor identificador de puente y bloquea lógicamente los puertos redundantes que generarían tormentas de difusión.

## Capa de red y direccionamiento IPv4

La capa de red ofrece el servicio de reenvío lógico entre redes heterogéneas mediante direcciones IP jerárquicas y tablas de rutas. A diferencia de la conmutación local, el enrutamiento examina la dirección IP de destino para decidir el siguiente salto en el camino hacia el receptor.

### Subredes y CIDR

El enrutamiento entre dominios sin clase (CIDR) reemplaza las clases rígidas A, B y C por un prefijo de longitud variable escrito como `/n`. Para calcular cuántas direcciones de host utilizables caben en una subred IPv4 se aplica la expresión:

```text
hosts_utilizables = 2^(32 - n) - 2
```

Siempre se restan dos direcciones a cada subred IPv4 convencional porque la primera dirección identifica a la red completa y la última se reserva para difusión dirigida. Por ejemplo, un bloque `/26` ofrece 64 direcciones totales y exactamente 62 direcciones asignables a equipos finales.

### NAT y DHCP

La traducción de direcciones de red (NAT) permite que múltiples equipos con direcciones privadas RFC 1918 compartan una sola dirección IPv4 pública al salir hacia Internet. El enrutador NAT mantiene una tabla de correspondencia que asocia cada par de IP privada y puerto origen con un puerto externo único.

DHCP asigna automáticamente dirección IP, máscara de subred, puerta de enlace predeterminada y servidor DNS a un cliente recién conectado. El intercambio clásico comprende cuatro mensajes consecutivos: descubrimiento, oferta, solicitud y confirmación.

### Protocolos de enrutamiento

RIPv2 es un protocolo de enrutamiento por vector de distancia que usa el conteo de saltos como única métrica y considera inalcanzable cualquier destino a 16 saltos. Realiza actualizaciones periódicas cada 30 segundos mediante multidifusión a la dirección `224.0.0.9`.

OSPFv2 es un protocolo de estado de enlace que construye un mapa completo de la topología dentro de un área y calcula la ruta óptima con el algoritmo de Dijkstra. Su métrica se basa en el costo inversamente proporcional al ancho de banda de cada enlace y envía actualizaciones a `224.0.0.5`.

| Característica | RIPv2 | OSPFv2 |
| --- | --- | --- |
| Tipo de algoritmo | Vector de distancia (Bellman-Ford) | Estado de enlace (Dijkstra) |
| Métrica principal | Número de saltos (máx. 15) | Costo según ancho de banda |
| Distancia administrativa | 120 | 110 |
| Dirección multidifusión | `224.0.0.9` | `224.0.0.5` |
| Convergencia | Lenta | Rápida |

BGP se encarga del enrutamiento entre sistemas autónomos distintos en la columna vertebral de Internet y opera como un protocolo de vector de rutas. A diferencia de los protocolos internos, prioriza políticas administrativas y atributos como la lista de sistemas autónomos antes que el ancho de banda puro.

### IPv6

IPv6 amplía el espacio de direccionamiento a 128 bits escritos en ocho bloques hexadecimales separados por dos puntos. Además elimina la fragmentación en enrutadores intermedios y reemplaza el protocolo ARP por mensajes de descubrimiento de vecinos sobre ICMPv6.

## Capa de transporte

La capa de transporte habilita la comunicación lógica directamente entre procesos de aplicación que se ejecutan en hosts distintos. Para multiplexar varias conversaciones en una misma dirección IP, ambos protocolos principales identifican cada flujo mediante números de puerto de 16 bits.

### TCP frente a UDP

TCP es un protocolo orientado a conexión que garantiza entrega confiable, ordenada y sin duplicados mediante números de secuencia, acuses de recibo y retransmisiones. Antes de transferir datos de usuario establece una conexión con el saludo de tres vías: SYN, SYN-ACK y ACK.

UDP no establece conexión previa ni ofrece mecanismos de retransmisión o control de congestión en el protocolo base. Su cabecera fija ocupa únicamente 8 bytes, por lo que resulta preferido para tráfico sensible a la latencia como DNS, voz sobre IP y transmisión en vivo.

### Control de flujo y control de congestión en TCP

El control de flujo evita que un emisor rápido sature el búfer de recepción de un host lento mediante el campo de ventana anunciada (`rwnd`). El receptor actualiza este valor en cada segmento ACK para informar cuánto espacio libre le queda en memoria.

El control de congestión protege la capacidad interna de la red ajustando dinámicamente la ventana de congestión (`cwnd`) mantenida en el emisor. El algoritmo arranca en arranque lento duplicando `cwnd` por cada tiempo de ida y vuelta hasta alcanzar el umbral, donde pasa a evitación de congestión con crecimiento lineal.

TCP Reno responde a la pérdida detectada por tres acuses de recibo duplicados reduciendo el umbral y `cwnd` a la mitad antes de entrar en recuperación rápida. Si la pérdida se detecta por vencimiento de temporizador, TCP Reno reinicia `cwnd` al valor mínimo de un segmento máximo (MSS).

## Capa de aplicación y seguridad básica

En la capa de aplicación residen los protocolos que interactúan directamente con el software del usuario final. Esta capa define la sintaxis de los mensajes, su semántica, los códigos de estado y las reglas de quién inicia cada intercambio.

### HTTP y DNS

HTTP/1.1 mantiene la conexión TCP persistente por defecto para reutilizarla en múltiples peticiones secuenciales al mismo servidor web. HTTP/2 añade multiplexación binaria sobre una sola conexión TCP, lo que permite enviar respuestas concurrentes y reducir el bloqueo de cabeza de línea a nivel de aplicación.

DNS traduce nombres de dominio legibles por humanos en direcciones IP utilizando una jerarquía distribuida de servidores raíz, de dominio superior y autoritativos. Las respuestas positivas se almacenan temporalmente en caché durante el tiempo de vida (`TTL`) indicado en cada registro.

### Seguridad en tránsito y filtrado

TLS protege las comunicaciones de aplicación ofreciendo confidencialidad mediante cifrado simétrico de sesión, integridad con códigos de autenticación y autenticación del servidor con certificados X.509. El certificado digital vincula la clave pública del sitio con su nombre de dominio y viene firmado por una autoridad certificadora confiable.

Un cortafuegos sin estado evalúa cada paquete de forma aislada comparando dirección IP, puerto y protocolo contra una lista estática de reglas de acceso. En contraste, un cortafuegos con estado mantiene registro de las conexiones TCP y UDP activas para autorizar automáticamente los paquetes de retorno pertenecientes a flujos legítimos.

### Comandos útiles de diagnóstico en laboratorio

Durante las prácticas de laboratorio en Linux y Packet Tracer se usan herramientas de consola para verificar conectividad y tablas locales. La captura en tiempo real con `tcpdump` permite filtrar tráfico por puerto antes de abrirlo en Wireshark:

```bash
ip addr show
ping -c 4 192.168.10.1
traceroute -n 10.0.20.1
sudo tcpdump -i eth0 port 53 -w dns_lab.pcap
```

El comando `traceroute` aprovecha el campo de tiempo de vida (`TTL`) de la cabecera IPv4 enviando sondas sucesivas con valores crecientes desde 1. Cada enrutador intermedio decrementa el contador y, al llegar a cero, devuelve un mensaje ICMP de tiempo excedido que revela su dirección IP.

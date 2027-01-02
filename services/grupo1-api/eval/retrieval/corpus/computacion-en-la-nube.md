# Apuntes de Computación en la Nube

## Plan de evaluación y logística del semestre

La asignatura de Computación en la Nube se dicta los martes y jueves a las 9:00 a.m. en el laboratorio 3B con el profesor Carlos Mendoza. Las consultas presenciales son los miércoles de 2:00 p.m. a 4:00 p.m. en el cubículo 12 del edificio de informática.

| Evaluación | Porcentaje | Fecha | Modalidad |
| --- | --- | --- | --- |
| Parcial 1 | 20% | 12/05/2026 | Presencial escrita |
| Parcial 2 | 20% | 30/06/2026 | Híbrida en laboratorio |
| Laboratorios prácticos | 15% | Semanal (semanas 2 a 11) | Individual en la nube |
| Talleres cortos | 15% | Semanas 4, 7 y 10 | Parejas en clase |
| Proyecto AWS final | 30% | 14/07/2026 | Grupo de 3 estudiantes |

En los laboratorios prácticos se aplica una penalización del 10% por cada día calendario de retraso. Pasados tres días desde la fecha límite, el laboratorio se califica automáticamente con cero puntos.

Para el proyecto AWS final no se aceptan entregas tardías bajo ninguna circunstancia. El formulario de entrega del aula virtual se cierra automáticamente a las 23:59 del día indicado.

El Parcial 1 es estrictamente presencial y sin apuntes ni dispositivos electrónicos. Evalúa los temas del 1 al 3 y tiene una duración máxima de 90 minutos.

El Parcial 2 se realiza en modalidad híbrida dentro del laboratorio con acceso permitido únicamente a la documentación oficial del proveedor. Cubre los temas del 4 al 6 y dura 120 minutos.

El proyecto final debe entregarse en un repositorio privado de GitHub con equipos de exactamente tres estudiantes. El profesor evaluará el commit marcado con la etiqueta `entrega-final-v1`.

## Modelos de servicio y despliegue

### Modelos de servicio

En el modelo IaaS (Infraestructura como Servicio), el proveedor gestiona el hardware físico, la red y la capa de virtualización. El usuario asume el control completo del sistema operativo, el middleware, las bibliotecas y las aplicaciones desplegadas.

En el modelo PaaS (Plataforma como Servicio), el proveedor también administra el sistema operativo y el entorno de ejecución. El desarrollador se concentra únicamente en subir su código fuente y gestionar los datos de su aplicación.

En el modelo SaaS (Software como Servicio), el cliente consume una aplicación lista para usar directamente desde el navegador web. No necesita administrar servidores, actualizaciones ni código fuente.

### Modelos de despliegue

La nube pública ofrece recursos compartidos entre múltiples clientes a través de internet y pertenece a un proveedor externo. Es la opción más común para arrancar rápido sin comprar servidores propios.

La nube privada dedica la infraestructura exclusivamente a una sola organización, ya sea dentro de su propio centro de datos o alojada por un tercero. Ofrece mayor control sobre cumplimiento normativo y aislamiento físico.

La nube híbrida combina una nube privada y una pública unidas mediante enlaces seguros como VPN o conexiones dedicadas. Permite mantener datos sensibles de forma local mientras se absorben picos de tráfico en la nube pública.

| Capa | En sitio (On-Premise) | IaaS | PaaS | SaaS |
| --- | --- | --- | --- | --- |
| Datos y acceso | Cliente | Cliente | Cliente | Cliente |
| Código de aplicación | Cliente | Cliente | Cliente | Proveedor |
| Sistema operativo | Cliente | Cliente | Proveedor | Proveedor |
| Virtualización | Cliente | Proveedor | Proveedor | Proveedor |
| Hardware y red física | Cliente | Proveedor | Proveedor | Proveedor |

## Virtualización y contenedores

### Hipervisores

Un hipervisor de tipo 1, llamado nativo o bare-metal, se instala directamente sobre el hardware físico del servidor sin un sistema operativo intermedio. Ejemplos comunes en centros de datos son VMware ESXi y KVM.

Un hipervisor de tipo 2, llamado hospedado, se ejecuta como una aplicación encima de un sistema operativo anfitrión convencional. Se usa principalmente para pruebas en laptops, con herramientas como VirtualBox.

### Contenedores y orquestación

Las máquinas virtuales virtualizan el hardware completo y cada una requiere su propio kernel, lo que consume más memoria y tiempo de arranque. Los contenedores comparten el kernel del anfitrión y aislan procesos usando namespaces y cgroups.

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

Las imágenes de contenedor son plantillas inmutables que se almacenan en registros como Docker Hub o Amazon ECR. Un contenedor es simplemente una instancia viva en ejecución creada a partir de una imagen específica.

En Kubernetes, el Pod es la unidad mínima desplegable que se puede crear y gestionar. Un Pod agrupa uno o más contenedores que comparten la misma dirección IP de red y volúmenes de almacenamiento.

Un Deployment en Kubernetes gestiona réplicas intercambiables sin identidad persistente, pensado para servicios sin estado. Un StatefulSet, en cambio, asigna nombres de red ordenados y almacenamiento persistente estable a cada réplica.

## Escalabilidad, elasticidad y balanceo de carga

### Escalabilidad y elasticidad

La escalabilidad vertical consiste en agregar más CPU o memoria RAM a una única instancia existente. Presenta un techo físico máximo y casi siempre obliga a reiniciar el servidor durante el cambio.

La escalabilidad horizontal añade más nodos o instancias idénticas en paralelo detrás de un repartidor de tráfico. Este enfoque elimina puntos únicos de fallo y permite crecer de forma mucho más flexible.

La elasticidad es la capacidad automática del sistema para aprovisionar o liberar recursos en tiempo real según la demanda observada. A diferencia de la planificación manual, responde solo a las variaciones actuales de carga.

### Balanceo de carga y algoritmos

Un balanceador de carga de capa 4 opera sobre TCP y UDP basándose únicamente en direcciones IP y puertos. No inspecciona el contenido de las peticiones HTTP, por lo que introduce muy poca latencia.

Un balanceador de carga de capa 7 inspecciona cabeceras HTTP, rutas URL, parámetros y cookies antes de enrutar cada solicitud. Esto permite enviar `/api` a un grupo de servidores y `/imagenes` a otro distinto.

El algoritmo Round Robin distribuye cada nueva solicitud de manera secuencial y circular entre los servidores del grupo. No toma en cuenta cuánta carga real tiene cada nodo en ese instante.

El algoritmo de menos conexiones dirige cada nueva petición al servidor que mantiene la menor cantidad de sesiones activas abiertas. Funciona mejor cuando unas solicitudes tardan mucho más que otras en completarse.

En un grupo de autoescalado, la política de seguimiento de objetivo mantiene una métrica en un valor deseado, por ejemplo 65% de uso de CPU. El servicio añade o retira instancias automáticamente para no alejarse de esa meta.

La política de autoescalado programada modifica la capacidad mínima y deseada en fechas y horas predecibles del calendario. Resulta ideal para eventos conocidos como los períodos de inscripción universitaria.

## Almacenamiento en la nube

El almacenamiento de objetos guarda cada archivo como un objeto independiente con una clave única y metadatos dentro de contenedores llamados buckets. Es ideal para imágenes, respaldos, videos y archivos estáticos de gran volumen.

El almacenamiento en bloque ofrece volúmenes crudos que se conectan a una sola instancia como si fueran un disco duro virtual. Proporciona baja latencia y alto rendimiento para bases de datos transaccionales.

El almacenamiento de archivos expone un sistema jerárquico compartido que múltiples instancias pueden montar simultáneamente mediante protocolos NFS o SMB. Sirve para carpetas comunes y código heredado que requiere acceso concurrente.

La clase S3 Standard ofrece acceso inmediato con disponibilidad muy alta, aunque cuesta más por gigabyte almacenado al mes. La clase Glacier está diseñada para archivar datos fríos con tiempos de recuperación que pueden tomar minutos u horas.

El versionado en buckets conserva copias anteriores de cada objeto ante sobrescrituras o borrados accidentales. Combinado con reglas de ciclo de vida, permite mover archivos antiguos automáticamente a clases de archivo más económicas.

## Arquitectura serverless y microservicios

En el modelo de funciones sin servidor (FaaS), el proveedor ejecuta código en respuesta a eventos y factura por milisegundos de cómputo consumidos. Cuando no llegan peticiones, la plataforma escala a cero y no genera cargos por capacidad ociosa.

El arranque en frío es la latencia adicional que ocurre cuando la plataforma necesita levantar un entorno de ejecución nuevo para una función inactiva. Puede mitigarse manteniendo paquetes ligeros o usando concurrencia aprovisionada.

Un API Gateway actúa como puerta de entrada única para los clientes externos frente a microservicios o funciones. Valida tokens de autenticación, aplica límites de tasa y enruta cada petición al backend correspondiente.

Una cola de mensajes entrega cada mensaje exactamente a un solo consumidor para desacoplar trabajos asíncronos. Un tópico de publicación y suscripción, por su parte, difunde una copia del evento a todos los suscriptores registrados.

El patrón Circuit Breaker interrumpe temporalmente las llamadas hacia un servicio dependiente que falla de forma repetida. Así evita que el agotamiento de conexiones se propague en cascada al resto de la plataforma.

## Seguridad, IAM y confiabilidad

El principio de menor privilegio establece que cada usuario, rol o servicio debe recibir únicamente los permisos estrictamente necesarios para realizar su labor. Reducir permisos sobrantes limita el impacto en caso de robo de credenciales.

En IAM, la autenticación confirma la identidad de quien solicita acceso mediante contraseña, llave o MFA. La autorización, en cambio, evalúa las políticas para decidir qué acciones concretas puede ejecutar sobre cada recurso.

Los grupos de seguridad son cortafuegos con estado que se asocian a nivel de instancia o interfaz de red y permiten el tráfico de respuesta automáticamente. Las ACL de red son sin estado, operan a nivel de subred y requieren reglas explícitas tanto de entrada como de salida.

El cifrado en reposo protege los datos guardados en discos o buckets usando algoritmos como AES-256. El cifrado en tránsito resguarda la información mientras viaja por la red mediante protocolos TLS.

```text
Disponibilidad (%) = ((Tiempo_total - Tiempo_inactividad) / Tiempo_total) * 100
Ejemplo mensual (730 h): 99.9% permite como máximo 43.8 minutos de caída.
```

El RTO (objetivo de tiempo de recuperación) define cuánto tiempo máximo puede tardar el equipo en restablecer un servicio tras una caída. El RPO (objetivo de punto de recuperación) fija la pérdida máxima tolerable de datos medida en tiempo desde el último respaldo.

| Nivel de SLA | Caída máxima mensual | Caída máxima anual |
| --- | --- | --- |
| 99.0% | 7.30 horas | 3.65 días |
| 99.9% | 43.80 minutos | 8.77 horas |
| 99.95% | 21.90 minutos | 4.38 horas |
| 99.99% | 4.38 minutos | 52.60 minutos |

## Observabilidad, costos y FinOps

Los tres pilares de la observabilidad son:

- Métricas: valores numéricos agregados en series de tiempo como CPU, latencia o tasa de errores.
- Logs: registros textuales detallados de cada evento ocurrido dentro de la aplicación o infraestructura.
- Trazas: seguimiento distribuido que muestra el recorrido completo de una solicitud a través de varios servicios.

Las alarmas de monitoreo disparan notificaciones automáticas cuando una métrica cruza un umbral crítico durante varios períodos seguidos. Configuraciones con períodos de evaluación evitan falsas alertas provocadas por picos momentáneos.

Las instancias bajo demanda se pagan por segundo o por hora sin ningún compromiso previo de permanencia. Las instancias reservadas exigen comprometerse por uno o tres años a cambio de descuentos de hasta un 72% sobre el precio estándar.

Las instancias spot aprovechan capacidad sobrante del proveedor con rebajas muy elevadas respecto al precio regular. Sin embargo, el proveedor puede reclamar esa capacidad con un aviso previo de apenas dos minutos.

```text
Costo_mensual = (N_instancias * Horas_mes * Precio_hora) + (GB_egreso * Tarifa_egreso)
Ejemplo: (2 * 730 * 0.05) + (100 * 0.09) = 73.00 + 9.00 = 82.00 USD/mes.
```

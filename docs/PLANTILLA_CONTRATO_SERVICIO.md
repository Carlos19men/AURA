# Ficha de interfaz pública de un servicio

**Uso:** cada grupo copia esta plantilla por servicio y declara su propia oferta. No se completa aquí el diseño interno. Las operaciones que aún no tengan entradas, resultados o permisos claros permanecen reservadas.  
**Marco aplicable:** [Contrato marco v0.1](CONTRATO_MARCO_INTEGRACION_V0_1.md).

## 1. Identificación

| Campo | Valor que completa el proveedor |
| --- | --- |
| serviceId y nombre público | Por completar. |
| Equipo, responsable técnico y suplente | Por completar. |
| Versión del contrato y estado de preparación | Por completar. |
| Finalidad y resultado observable | Por completar; evitar «asistente inteligente» como única descripción. |
| URL por entorno | Por completar; desarrollo e integración pueden diferir. |
| Documento OpenAPI y versión | Por completar. |
| Documento AsyncAPI, si aplica | Por completar o «no intercambia mensajes». |

## 2. Oferta y límites declarados por el grupo

| Aspecto | Declaración |
| --- | --- |
| Capacidades incluidas en esta entrega | Por completar. |
| Funciones futuras/reservadas | Por completar. |
| Datos que mantiene y quién puede corregirlos | Por completar. |
| Datos que obtiene de otro servicio | Proveedor, operación y condiciones; o «ninguno». |
| Fuentes externas y permisos requeridos | Por completar o «no aplica». |
| Resultado cuando falta una fuente o permiso | Por completar. |

## 3. Ficha por operación (repetir para cada una)

| Campo | Valor obligatorio, o «no aplica» justificado |
| --- | --- |
| operationId | Identificador único. |
| Método y ruta | Deben coincidir con OpenAPI. |
| Objetivo y consumidor | Qué permite hacer y quién la invoca. |
| Tipo de efecto | Consulta / propuesta / escritura / publicación / acción externa. |
| Precondiciones | Qué debe existir o estar autorizado antes. |
| Entrada | Referencia al esquema; campos, tipos, requeridos, unidades y ejemplo. |
| Identidad y permisos | Contexto verificado y autorización por recurso. |
| Confirmación | not_required / explicit / configured_authorization; justificación y verificación. |
| Resultado | Esquema, significado, ejemplo y condiciones de resultado vacío/parcial. |
| Fuentes y frescura | Procedencia y antigüedad permitida cuando aplique. |
| Modalidad | Directa o trabajo asíncrono. |
| Tiempo y límites | Números concretos: timeout, tamaño, frecuencia, paginación, etc., según corresponda. |
| Errores | Códigos, significado y respuesta esperada del consumidor. |
| Reintentos y duplicados | Qué es seguro reintentar y cómo se evitan efectos duplicados si existen. |
| Datos personales y retención | Qué se lee, guarda o transmite y durante cuánto tiempo. |
| Dependencias | Operaciones de otros servicios/proveedores y comportamiento ante caída. |
| Estado de entrega | Declarada / integrable / verificada / reservada. |

## 4. Archivos (solo si la operación los usa)

Registrar formato, tamaño/duración máxima, finalidad, propietario, audiencia, forma de recepción y conservación del original y derivados. Identificar el documentId o referencia autorizada esperada. Aclarar revisión humana y tratamiento de extracción ambigua si aplica. Si no se aceptan archivos, declararlo.

## 5. Trabajo asíncrono (solo si aplica)

Especificar respuesta 202, operationId/statusUrl, transiciones, resultado, permisos de consulta, duración máxima, needs_input si se usa, cancelación si existe y vencimiento del resultado. Aclarar si hay evento de finalización o consulta de estado, y cómo se recupera un resultado tras desconexión del chat.

## 6. Mensajes publicados/consumidos (repetir si aplica)

| Campo | Declaración |
| --- | --- |
| Tipo, versión y significado | Por completar. |
| Publica o consume | Por completar. |
| Productor y consumidores autorizados | Por completar. |
| Canal y transporte | Referencia al acuerdo común. |
| Esquema y ejemplo | Por completar. |
| Momento de emisión y versión del recurso | Por completar. |
| Reacción del consumidor | Qué cambia y qué no ejecuta automáticamente. |
| Duplicados, orden, reintentos y recuperación | Por completar. |
| Privacidad y acceso a recursos referenciados | Por completar. |

Si no hay intercambio por mensajes, indicarlo. El servicio puede integrarse mediante API sin inventar eventos.

## 7. Exposición al agente

Por operación indicar si puede ser herramienta del agente o es solo interna/administrativa. Para las expuestas: alias, descripción, cuándo usarla, qué preguntar al estudiante si faltan datos, limitaciones que explicar y confirmación. Los esquemas se referencian desde OpenAPI, no se duplican manualmente con otra semántica.

## 8. Evidencia y aprobación de integración

- Ejemplos de solicitud/respuesta que validan contra los esquemas.
- Casos aplicables: válido, vacío/insuficiente, sin permiso, fuente caída, duplicado o conflicto.
- Cómo ejecutar la prueba y qué resultado observa el consumidor.
- Dependencias que siguen pendientes y operaciones que afectan.
- Registro de revisión del proveedor, consumidores afectados y coordinación de integración/PM.

**Regla de completitud:** el proveedor no necesita revelar algoritmos ni tablas internas. Sí debe permitir que el consumidor construya una llamada, comprenda el resultado y maneje los errores sin adivinar su comportamiento.

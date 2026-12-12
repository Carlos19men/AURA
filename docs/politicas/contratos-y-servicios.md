# Política de contratos y servicios

Esta política establece cómo coordinar las APIs de los grupos con la plataforma
común. Los contratos en estado borrador son propuestas; solo una versión
ratificada por proveedor y consumidores afectados se considera vigente.

## Responsabilidad

- Cada grupo es responsable de su lógica de dominio, persistencia y API.
- La plataforma común es responsable del chat, la identidad de entrada y la
  experiencia de usuario.
- Los servicios se integran por contratos explícitos. Un repositorio compartido
  no implica compartir tablas ni leer directamente la base de otro servicio.
- Cada proveedor valida identidad, permisos y confirmaciones según el contrato;
  no debe confiar en que el chat o el modelo ya autorizó la operación.

## Contrato vigente

Antes de habilitar una integración, el contrato debe identificar propietario,
versión y estado, operaciones, esquemas de solicitud y respuesta, errores,
autorización, límites, tratamiento de archivos, idempotencia y eventos aplicables.
Los aspectos que no apliquen se declaran explícitamente.

## Cambios de interfaz

1. El proveedor documenta el cambio y su motivo en el contrato.
2. Identifica consumidores afectados y coordina compatibilidad y transición.
3. Valida ejemplos y comportamiento, incluyendo errores y permisos pertinentes.
4. El proveedor y los consumidores afectados aprueban la versión antes de
   integrarla como contrato vigente.
5. Se conserva la versión anterior mientras existan consumidores que dependan de
   ella, o se acuerda su retiro y fecha de migración.

No se debe modificar silenciosamente un esquema compartido ni marcar una API
como integrada solo porque su especificación valida sintácticamente.

## Llamadas y eventos

HTTP se utiliza para consultas y operaciones cuyo resultado se necesita en la
interacción actual. Los trabajos largos devuelven una referencia consultable y
un estado definido por el contrato. Los eventos se reservan para cambios que
otros servicios necesitan conocer; productor, consumidores, esquema, versión,
duplicados y recuperación deben quedar acordados antes de depender del evento.

No se requiere MCP. El chat invoca únicamente operaciones registradas y
aprobadas; el modelo no puede elegir destinos HTTP arbitrarios.

## Archivos y datos

Los archivos se referencian mediante identificadores con permisos y finalidad
limitada. No se envían secretos o contenido documental completo en eventos salvo
que el contrato de integración lo autorice expresamente. Se prefieren ejemplos
sintéticos en documentación y pruebas compartidas.

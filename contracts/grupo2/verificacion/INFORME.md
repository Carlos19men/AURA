# API-01 · Informe de verificación del paquete contractual

**Fecha:** 2026-12-28. **Base:** `develop` en `9955053`. **Versión de los contratos:** 0.1.0, borrador. **Estado:** verificado; pendiente de revisión de Ángel.

## Cómo repetirlo

Requiere Node.js 22 o superior. Las dependencias son locales a esta carpeta y no cambian el lockfile de la raíz.

```sh
cd contracts/grupo2/verificacion
npm ci
npm run verify
npm test
```

`verify` termina con código 1 si encuentra un defecto e indica archivo, operación y regla. Puede ejecutarse así en CI.

| Herramienta | Versión | Uso |
| --- | --- | --- |
| Node.js | 22.23.4 | Ejecución y pruebas |
| `@seriousme/openapi-schema-validator` | 2.12.0 | Documento OpenAPI 3.1.1 |
| `@asyncapi/specs` | 6.11.1 | Esquema oficial de AsyncAPI 3.0.0 |
| `ajv` y `ajv-formats` | 8.21.0 y 3.0.1 | Ejemplos contra sus esquemas |

## Resultado

| Comprobación | Esperado | Obtenido |
| --- | ---: | ---: |
| Operaciones de Boomerang | 19 | 19 |
| Operaciones de RefCheck | 16 | 16 |
| Candidatas al agente | 26 | 26 |
| Confirmaciones explícitas | 13 | 13 |
| Claves de idempotencia | 14 | 14 |
| Canales, de ellos reservados | 4 y 1 | 4 y 1 |
| Ejemplos HTTP | 219 | 219 |
| Ejemplos de mensajes | 6 | 6 |

El paquete no presenta defectos. Resuelven las 164 referencias internas de Boomerang, 137 de RefCheck y 16 de AsyncAPI. En las 35 operaciones coinciden ficha y OpenAPI en método, ruta, permiso, confirmación, exposición al agente, tiempo inicial y códigos de error.

Las pruebas alteran copias temporales y comprueban que cada defecto se detecta. El caso límite de API-01 rompe una referencia y quita `Idempotency-Key`; la verificación señala `refcheck_listar_auditorias` y `refcheck_iniciar_auditoria`.

## Diferencias con el contrato anterior

- Se incorporó `boomerang.openapi.json` del paquete original de G2, sin editarlo.
- Los otros cinco archivos de `develop` (las dos fichas, el resumen, `refcheck.openapi.json` y `grupo2.asyncapi.json`) son idénticos byte a byte a los entregados por G2. No hay cambios de semántica.
- Después de compararlo, `RESPUESTA_CONTRATO_GRUPO_2.md` se actualizó: corrige el enlace al marco y separa lo aceptado y lo pendiente de A-03 y A-04.

## Observaciones abiertas

- **Enlaces rotos en las fichas.** `BOOMERANG.md` y `REFCHECK.md` enlazan el marco y el resumen con rutas `../../` que no existen en este repositorio. Quedan fuera del área prevista de API-01.

## Cambiar un contrato

1. Editar el contrato y su ficha en el mismo cambio.
2. Ejecutar `npm run verify`. Hasta registrar la huella nueva se espera el defecto `fingerprint`; cualquier otro debe resolverse.
3. Ejecutar `node verify.mjs --update-fingerprints` y revisar el diff de `fingerprints.json`.
4. Si cambia un campo, permiso, error o evento, documentar impacto, consumidores, pruebas, transición y fecha de retiro de la versión anterior. Obtener revisión antes de habilitarlo.

Esta verificación es estática. No acredita coherencia entre ejemplos, comportamiento de un servidor ni integración.

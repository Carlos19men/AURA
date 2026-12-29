# API-06 · Casos compartidos de G2 y G3

Desde la raíz, ejecutar `npm run test:contracts -w grupo2-api` después de instalar dependencias. Las funciones `a03()` y `a04()` de `fixtures.mjs` devuelven objetos nuevos. Adaptan ejemplos 200 del OpenAPI 0.1.0 de [RefCheck](../../../../contracts/grupo2/refcheck.openapi.json) y [Boomerang](../../../../contracts/grupo2/boomerang.openapi.json) con reloj fijo en 2026-12-12 a las 14:00 UTC. Los permisos son sintéticos. Las proyecciones de `projections.mjs` expresan expectativas de prueba para D06 y D07 de API-02.

| Recorrido | Entrada o cambio | Resultado mínimo |
| --- | --- | --- |
| A-03 | Cabecera de titular y páginas de 50 y 1. Índice SIB manual parcial con páginas completas. | Un vínculo para 10.0000/unique con auditoría, referencia, versiones, fuente y fecha. |
| A-03 | DOI duplicado entre páginas, año distinto con 0,97, duda o falta DOI | Excluirlos. Sin manuscrito, nombres, candidatos ni referencias en bruto. |
| A-03 | Cambia versión, cursor repetido, consentimiento vencido, otro borrador, lectura incompleta o caído el proveedor | Descartar y ofrecer revisión independiente. |
| A-04 | Ventanas y dos consultas de intercambios por estado | Solo ventanas y sesiones con estado e intervalo. Una sesión propuesta de intercambio confirmado sí ocupa. Sin identidades, materia, ubicación ni URL. |
| A-04 | Tras cancelar desaparece del filtro de confirmadas. La otra sigue agendada. | Liberar solo ese tramo. Cero ventanas es una respuesta válida. Si cae la fuente, conservar el plan previo. |
| Ambos | Titular diferente o permiso revocado | No compartir datos. |
| Ambos | Falta un campo requerido | Rechazo por esquema. Una versión cambiada cumple el esquema y falla por regla de negocio. |

Las cuatro lecturas son cabecera, referencias, disponibilidad e intercambios. La segunda página y los dos filtros no son operaciones nuevas. INT-01 e INT-02 deben contrastar estos ejemplos con los consumidores reales.

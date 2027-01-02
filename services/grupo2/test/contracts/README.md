# API-06 · Casos compartidos de G2 y G3

Desde la raíz, ejecutar `npm run test:contracts -w grupo2-api` después de instalar dependencias. Las funciones `a03()` y `a04()` de `fixtures.mjs` devuelven objetos nuevos. Adaptan ejemplos 200 del OpenAPI 0.1.0 de [RefCheck](../../../../contracts/grupo2/refcheck.openapi.json) y [Boomerang](../../../../contracts/grupo2/boomerang.openapi.json) con reloj fijo en 2026-12-12 a las 14:00 UTC. Los permisos son sintéticos. Las proyecciones de `projections.mjs` expresan expectativas de prueba para D06 y D07 de API-02.

| Recorrido | Entrada o cambio | Resultado mínimo |
| --- | --- | --- |
| A-03 | Operación completada para la auditoría, cabecera de titular y páginas de 50 y 1. Índice SIB manual parcial con páginas completas. | Un vínculo para 10.0000/unique con auditoría, referencia, versiones, fuente y fecha. |
| A-03 | Vence el permiso, el comprobante de la operación o la auditoría. | Interrumpir la reutilización en el primer vencimiento. El indicador de finalización por sí solo resulta insuficiente. |
| A-03 | DOI duplicado entre páginas, año distinto con 0,97, duda o falta DOI | Excluirlos. Sin manuscrito, nombres, candidatos ni referencias en bruto. |
| A-03 | Cambia versión, cursor repetido, consentimiento vencido, otro borrador, lectura incompleta o caído el proveedor | Descartar y ofrecer revisión independiente. |
| A-04 | Ventanas y dos consultas de intercambios por estado | Solo ventanas y sesiones con estado e intervalo. Una sesión propuesta de intercambio confirmado sí ocupa. Sin identidades, materia, ubicación ni URL. |
| A-04 | Versiones distintas entre confirmadas y agendadas, incluso si una página está vacía. | Descartar la lectura y pedir reconfirmación. Una lectura nueva puede tener otra versión. |
| A-04 | Falta la versión, viene duplicada o malformada, o se recibe una lista o disponibilidad parcial. | Descartar la vista y ofrecer el plan manual. |
| A-04 | Tras cancelar desaparece del filtro de confirmadas. La otra sigue agendada. | Liberar solo ese tramo. Cero ventanas es una respuesta válida. Si cae la fuente, conservar el plan previo. |
| Ambos | Titular, audiencia o permiso incorrectos, revocación o vencimiento ausente, inválido o alcanzado | Denegar el acceso. |
| Ambos | Falta un campo requerido | Rechazo por esquema. Una versión cambiada cumple el esquema y falla por regla de negocio. |

En `a04()`, cada objeto de `listHeaders` contiene la cabecera HTTP `X-Occupancy-Version` de la respuesta en la misma posición de `lists`. Los cuerpos conservan el esquema de OpenAPI. La proyección compara ambas versiones solo durante una lectura y exige una página completa por filtro en este ejemplo. La paginación con cursores, las consultas concurrentes y la vigencia durante la entrega se prueban en los [ensayos de integración](../../README.md#casos-para-el-grupo-3). Estos ejemplos expresan el comportamiento esperado por G2 y requieren validación independiente del lector de G3.

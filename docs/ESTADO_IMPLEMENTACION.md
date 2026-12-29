# Estado de implementación del chat y Grupo 1

**Corte:** 28 de diciembre de 2026, rama `integracion-oauth` (HEAD `065a2e7`).
**Fuente de asignación:** issues del proyecto [AURA - Chat en Linear](https://linear.app/aura-compunube-proyecto-2) y sus criterios de aceptación. El identificador `AUR-*` es estable; `CHAT-*` es el nombre funcional que figura en cada issue. Ante diferencias, consultar el issue antes de trabajar. Este archivo es una fotografía del repositorio, no sustituye los criterios ni el estado de Linear.

## Correspondencia y evidencia

| Tarea / issue | Alcance en Linear | Estado en Linear al corte | Evidencia en esta rama y límite |
| --- | --- | --- | --- |
| [CHAT-08 / AUR-71](https://linear.app/aura-compunube-proyecto-2/issue/AUR-71) | Adaptador Gemini | Done | Implementado; prueba manual real ejecutada satisfactoriamente (2/2). |
| [CHAT-09 / AUR-72](https://linear.app/aura-compunube-proyecto-2/issue/AUR-72) | Identidad delegada chat → G1 | Done | Commit `c85ebe3`; integración con Google y G1 real pendiente de comprobar. |
| [CHAT-10 / AUR-75](https://linear.app/aura-compunube-proyecto-2/issue/AUR-75) | Catálogo cerrado y adaptador HTTP G1 | Done | Commit `1c60d8b`; ver [catálogo](CATALOGO_OPERACIONES_G1.md). |
| [CHAT-11 / AUR-73](https://linear.app/aura-compunube-proyecto-2/issue/AUR-73) | Consultar agenda **o** recursos desde el chat, con fuente y advertencias | In Progress | Commit `065a2e7`: recursos orientativos; migración, seed y recorrido con G1 real pendientes de verificar. Agenda no forma parte de este corte. |
| [CHAT-12 / AUR-74](https://linear.app/aura-compunube-proyecto-2/issue/AUR-74) | Apuntes privados con citas | Todo | Commit `251bb74`: consulta sin Gemini; pruebas unitarias, PostgreSQL y e2e pasan. Flujo real del agente validado con documento importado: resolución de `materialId` desde la importación, resumen con citas y segunda consulta sobre el mismo documento. Falta callback OAuth interactivo con cuenta UCAB. |
| [CHAT-13 / AUR-76](https://linear.app/aura-compunube-proyecto-2/issue/AUR-76) | Archivos privados por `documentId` | Todo | Commit `62b384f`: almacenamiento privado; lectura autorizada por G1 y volumen Compose. Agente corregido: resuelve el material desde la referencia de importación, lee bloques de contenido y registra llamadas en `agent_tool_calls`; `MATERIAL_NOT_FOUND` responde sin usar el historial como evidencia. |
| [CHAT-14 / AUR-77](https://linear.app/aura-compunube-proyecto-2/issue/AUR-77) | Seguir y recuperar estado de importación | Todo | Commit `94d74dc`: referencia y consulta de estado; pruebas de integración pasan; recorrido UI/G1 real tras recarga pendiente. |
| [CHAT-15 / AUR-78](https://linear.app/aura-compunube-proyecto-2/issue/AUR-78) | Verificar recorrido integrado local | Todo | Compose completo construido y levantado (PostgreSQL, `chat-postgres`, G1, `chat-api`, `chat-web`); migraciones aplicadas, `/health`, proxy web y redirección OAuth 302 comprobados. Pendiente callback con cuenta UCAB, consultas, archivos, seguimiento y casos negativos reales. |

**No confundir:** commit o pruebas con dobles ≠ criterio aceptado o issue Done. No cambiar estados de Linear automáticamente. OAuth de Google y Gemini reales requieren credenciales locales, nunca en Git. La migración G1 `20261228160000_add_institutional_resource_catalog_fields`, su seed y las suites dependientes de PostgreSQL siguen sin evidencia con base levantada.

## Dependencias de SyncAcademia y alcance

- [SA-10 / AUR-35](https://linear.app/aura-compunube-proyecto-2/issue/AUR-35): agenda; Todo en Linear y deshabilitada en el catálogo de esta rama.
- [SA-12 / AUR-37](https://linear.app/aura-compunube-proyecto-2/issue/AUR-37): evaluaciones; **Done en Linear**, pero su ruta no está disponible/verificada en este checkout y la operación sigue deshabilitada. Revisar entrega/PR e integración antes de marcarla disponible o reimplementarla.
- [SA-14 / AUR-39](https://linear.app/aura-compunube-proyecto-2/issue/AUR-39): recursos; Todo en Linear. Existe implementación en esta rama para CHAT-11; comparar criterios y evidencia con SA-14 antes de duplicar trabajo o declarar ambas aceptadas.

Las operaciones de agenda/evaluaciones siguen `pending_g1` **en el catálogo de esta rama**. El issue CHAT-11 admite agenda *o* recursos; no exigir las tres consultas para este corte sin modificar formalmente el alcance.

## Planes anteriores

`PLAN_BACKLOG_CHAT_G1_MVP_COMPLETO.md`, `BACKLOG_CHAT_Y_GRUPO_1_V0_1.md`, `PLAN_OLAS_CHAT_Y_GRUPO_1_V0_1.md` y `REVISION_BACKLOG_CHAT_G1_MVP.md` reflejan propuestas de fechas distintas. Sus IDs funcionales **no deben utilizarse para asignar trabajo nuevo**: consultar Linear y la correspondencia anterior. Las capacidades futuras que proponen no se descartan; requieren issue y alcance aprobados.

**Próximo paso verificable:** disponer de PostgreSQL, aplicar migración/seed G1, ejecutar pruebas de BD y comprobar el recorrido OAuth → sesión → consulta G1 con credenciales reales. Después, planificar CHAT-15 según todos los criterios de AUR-78.

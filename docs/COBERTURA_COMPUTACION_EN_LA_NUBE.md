# Cobertura de Computación en la Nube en AURA

Estado revisado el 30 de diciembre de 2026 en la rama `api/grupo1` (commit `75111d8`). Compara los temas de los tres parciales de la materia (láminas CEN-02 a CEN-14) con lo que existe y se puede comprobar en el repositorio. Es un diagnóstico, no un contrato ni un acuerdo ratificado. No incorpora la rúbrica del Proyecto 2, que no se consultó.

## Resumen

AURA cubre parte de los parciales 1 y 2 (sistemas distribuidos y contenedores en entorno local) e incorpora elementos iniciales del parcial 3 (integración continua con GitHub Actions y algunos patrones de resiliencia). El despliegue real en nube, la entrega continua y el transporte físico de eventos siguen pendientes.

| Tema | Estado en `api/grupo1` | Evidencia comprobable |
|---|---|---|
| P1: cliente-servidor, microservicios, contratos de interfaz | **Hecho para chat y Grupo 1** | Aplicaciones [chat-web](../apps/chat-web/), [chat-api](../apps/chat-api/) y [grupo1-api](../services/grupo1-api/), con contratos en [contracts/grupo1/](../contracts/grupo1/), [contracts/grupo2/](../contracts/grupo2/) y [contracts/grupo3/](../contracts/grupo3/). Los directorios `services/grupo2/`, `services/grupo3/` y `services/grupo4/` solo tienen `.gitkeep` en esta rama. |
| P1: comunicación por colas y eventos | **Solo diseñado** | Contratos en [grupo1.asyncapi.json](../contracts/grupo1/grupo1.asyncapi.json) y publicador lógico en [domain-event-publisher.service.ts](../services/grupo1-api/src/syncnotes/infrastructure/domain-event-publisher.service.ts); sin broker configurado en [compose.yaml](../infra/docker/compose.yaml). |
| P2: contenedores y Docker | **Hecho en local** | Los tres servicios cuentan con Dockerfile ([grupo1-api/Dockerfile](../services/grupo1-api/Dockerfile), [chat-api/Dockerfile](../apps/chat-api/Dockerfile) y [chat-web/Dockerfile](../apps/chat-web/Dockerfile)) y [compose.yaml](../infra/docker/compose.yaml) levanta los cinco contenedores (`postgres`, `chat-postgres`, `grupo1-api`, `chat-api`, `chat-web`). |
| P2: IaaS, PaaS, serverless y elasticidad | **No está** | [compose.yaml](../infra/docker/compose.yaml) publica puertos solo en `127.0.0.1`; no hay despliegue en nube en esta rama. |
| P2: consumo de servicios en la nube (SaaS) | **Parcial** | Inicio de sesión con Google OAuth en [google-oauth.adapter.ts](../apps/chat-api/src/auth/infrastructure/google-oauth.adapter.ts) y llamadas a Gemini en [gemini-llm.adapter.ts](../apps/chat-api/src/providers/infrastructure/gemini-llm.adapter.ts). |
| P3: DevOps (integración y entrega continua) | **Parcial (solo CI)** | Workflow de GitHub Actions en [ci.yml](../.github/workflows/ci.yml) que ejecuta `check:workspace`, migraciones, seed, `build`, `lint` y pruebas. No hay flujo de entrega continua (CD). |
| P3: infraestructura como código | **Mínimo** | Solo [compose.yaml](../infra/docker/compose.yaml); sin Terraform ni Ansible. |
| P3: patrones (cola, circuit breaker, limitación, reintento) | **Parcial** | Idempotencia en [syncnotes-idempotency.utils.ts](../services/grupo1-api/src/syncnotes/domain/syncnotes-idempotency.utils.ts) y [resource-catalog.service.ts](../services/grupo1-api/src/syncacademia/application/resource-catalog.service.ts), limitación de tasa en [user-message-throttler.guard.ts](../apps/chat-api/src/conversations/presentation/user-message-throttler.guard.ts) y recuperación de importaciones al reiniciar en [import-operation-runner.service.ts](../services/grupo1-api/src/syncacademia/application/import-operation-runner.service.ts) e [import-worker.service.ts](../services/grupo1-api/src/syncnotes/infrastructure/import-worker.service.ts). Sin cola distribuida ni circuit breaker. |

## Brecha frente a la propuesta de arquitectura

La [propuesta de arquitectura](propuesta_de_arquitectura_del_agente_y_stack_tecnol_gico.md) plantea Cloud Run o ECS, almacenamiento S3 o GCS, colas con Redis y BullMQ, y `pgvector`. Nada de eso está implementado en `api/grupo1`. El [backlog de chat y Grupo 1](BACKLOG_CHAT_Y_GRUPO_1_V0_1.md) ya advierte que Docker en un único anfitrión no equivale a un despliegue en la nube.

## Siguientes pasos propuestos

1. **Despliegue en un PaaS o serverless** (por ejemplo, Cloud Run) con base de datos PostgreSQL y almacenamiento de documentos administrados.
2. **Entrega continua (CD)** a partir del workflow existente en [ci.yml](../.github/workflows/ci.yml).
3. **Cola con reintentos y eventos entre servicios** para trabajos largos (como procesamiento de PDF) y comunicación entre módulos/grupos.

El resto de capacidades pendientes (Canvas, Google Calendar, PDF escaneados, audio, guías, Notion, Google Docs, compartir apuntes y eventos entre servicios) se detalla en [Trabajo futuro](ESTADO_IMPLEMENTACION.md#trabajo-futuro).

## Alcance de la revisión

Se comprobó únicamente el contenido presente en la rama `api/grupo1` (`75111d8`). De la materia se usaron los resúmenes de los tres parciales, no cada lámina.

# Cobertura de Computación en la Nube en AURA

Estado revisado el 23 de diciembre de 2026. Compara los temas de los tres parciales
de la materia (láminas CEN-02 a CEN-14) con lo que existe en el repositorio.
Es un diagnóstico, no un contrato ni un acuerdo ratificado. No incorpora la rúbrica
del Proyecto 2, que no se consultó.

## Resumen

AURA cubre parte de los parciales 1 y 2 (sistemas distribuidos y contenedores).
Del parcial 3 (despliegue, operaciones, datos y desarrollo en la nube) casi todo
está diseñado, pero no implementado.

| Tema | Estado en AURA |
|---|---|
| P1: cliente-servidor, microservicios, contratos de interfaz | **Hecho:** chat, API de Grupo 1 y contratos OpenAPI/AsyncAPI entre grupos |
| P1: comunicación por colas y eventos | **Solo diseñado:** contratos AsyncAPI y RabbitMQ en el backlog; sin broker instalado |
| P2: contenedores y Docker | **Parcial:** Compose levanta PostgreSQL y `grupo1-api`; `chat-api` y `chat-web` no tienen Dockerfile |
| P2: IaaS, PaaS, serverless y elasticidad | **No está:** los puertos solo se publican en `127.0.0.1` |
| P2: consumo de servicios en la nube (SaaS) | **Parcial:** inicio de sesión con Google |
| P3: DevOps (integración y entrega continua) | **No está:** sin workflows ni Jenkins en las ramas revisadas |
| P3: infraestructura como código | **Mínimo:** solo Compose; sin Terraform ni Ansible |
| P3: patrones (cola, circuit breaker, limitación, reintento) | **Casi nada:** los errores indican si son reintentables; la idempotencia está en el backlog |

## Brecha frente a la propuesta de arquitectura

La [propuesta de arquitectura](propuesta_de_arquitectura_del_agente_y_stack_tecnol_gico.md)
plantea Cloud Run o ECS, almacenamiento S3 o GCS, colas con Redis y BullMQ, y
`pgvector`. Nada de eso se encontró implementado. El
[backlog de chat y Grupo 1](BACKLOG_CHAT_Y_GRUPO_1_V0_1.md) ya advierte que Docker
en un único anfitrión no es un despliegue en la nube.

## Siguientes pasos propuestos

1. **CI con GitHub Actions:** compilar, lint y pruebas en cada PR.
2. **Dockerfiles para `chat-api` y `chat-web`** y sumarlos al Compose.
3. **Despliegue en un PaaS o serverless** (por ejemplo, Cloud Run) con base de datos
   administrada.
4. **Un patrón demostrable:** una cola con reintentos para un trabajo lento, como
   procesar PDF.

## Alcance de la revisión

Se revisaron las ramas locales y las remotas ya conocidas por la copia local. De la
materia se usaron los resúmenes de los tres parciales, no cada lámina.

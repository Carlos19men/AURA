# Arquitectura y comunicación del Grupo 3

**AURA · Propuesta para revisión**

**ChronoStudy** entrega un plan en la misma solicitud. **VeritasAcademia** acepta una revisión y permite consultar el informe más tarde. Los diagramas describen el diseño previsto para los [requerimientos del Grupo 3](REQUERIMIENTOS_GRUPO_3.md). La integración real sigue pendiente.

## 1. Arquitectura del Grupo 3

Una sola interfaz de programación de aplicaciones (API) agrupa dos módulos. El agente propone una operación. El servidor del chat comprueba que esté autorizada y la solicita al Grupo 3. Cada módulo vuelve a verificar los permisos sobre los datos que utiliza.

```mermaid
flowchart TB
    accTitle: Arquitectura de los dos servicios del Grupo 3
    accDescr: El estudiante usa el chat de AURA. La API del Grupo 3 protege el acceso a ChronoStudy y VeritasAcademia. ChronoStudy puede consultar SyncAcademia. VeritasAcademia accede al archivo autorizado y consulta fuentes abiertas.
    U([Estudiante en el chat web]) --> A["Servidor de AURA<br/>Agente y confirmación"]
    A -->|HTTPS| G
    subgraph G3[" "]
        G["API del Grupo 3<br/>Valida permisos y datos"]
        G --> C["ChronoStudy<br/>Organiza los repasos"]
        G --> V["VeritasAcademia<br/>Revisa las fuentes"]
        C --> PC[("Planes y sesiones")]
        V --> PV[("Revisiones e informes")]
    end
    C ---->|Consulta| S["SyncAcademia · Grupo 1<br/>Agenda y evaluaciones"]
    S -...->|Aviso| C
    V ---->|Lectura temporal| D["Archivos de AURA<br/>Borrador privado"]
    V ---->|Metadatos| F["OpenAlex y Crossref<br/>Fuentes abiertas"]
    style G3 fill:#778eac,fill-opacity:0.08,stroke:#7790ac,stroke-width:1.5px
    classDef service fill:#d9f2eb,stroke:#187461,color:#123f37,stroke-width:2px
    classDef shared fill:#e6eefc,stroke:#456798,color:#162e50
    classDef store fill:#f0f4f9,stroke:#68788d,color:#28394c
    style G fill:#193c5b,stroke:#193c5b,color:#ffffff
    class U,PC,PV store
    class C,V service
    class A,S,D,F shared
```

En este diagrama, las flechas continuas representan solicitudes y la discontinua representa un aviso. Los cilindros muestran qué datos conserva cada módulo. Cada grupo consulta a los demás a través de sus interfaces, sin acceder a sus tablas.

## 2. Secuencia de ChronoStudy · Crear un plan

El estudiante tiene un parcial el viernes. Confirma sus horarios, compromisos y datos de la evaluación. En modo manual, ChronoStudy omite las dos consultas a SyncAcademia. Los bloques `opt` solo se ejecutan si se cumple la condición indicada.

```mermaid
sequenceDiagram
    accTitle: Creación de un plan y aviso posterior de cambio
    accDescr: Tras la confirmación, ChronoStudy crea un plan. Solo en modo vinculado consulta la agenda y las evaluaciones. Un aviso posterior no modifica el plan.
    participant E as Estudiante
    participant A as Servidor de AURA
    participant C as ChronoStudy
    participant S as SyncAcademia
    E->>A: Solicita un plan
    A-->>E: Pide confirmación
    E->>A: Confirma
    A->>C: POST /planes
    Note over C: Verifica permisos
    opt Agenda vinculada
        C->>S: GET /agenda
        S-->>C: Agenda del período
        C->>S: Consulta la evaluación
        S-->>C: Fecha y estado<br/>Peso si se conoce
    end
    Note over C: Calcula y guarda el plan
    C-->>A: 201 · Plan y tiempo<br/>sin asignar
    A-->>E: Presenta el plan
    opt Cambio de fecha
        S--)C: Nueva versión
        Note over C: Datos por revisar<br/>Plan sin cambios
    end
```

**Si el parcial cambia de fecha**, el aviso solo indica que los datos pueden estar desactualizados. Para reajustar el plan, el estudiante confirma los datos nuevos y las sesiones perdidas. En modo vinculado, ChronoStudy comprueba la agenda de nuevo. El ajuste genera otro plan y conserva el anterior.

### Comunicación con SyncAcademia

El modo vinculado se limita a datos simulados hasta que el Grupo 1, el Grupo 3 y la plataforma aprueben la integración. Las dos lecturas de [SyncAcademia](https://github.com/Carlos19men/AURA/blob/f68e8a6f50be15e78c0eac6930b0345da126d5b7/contracts/grupo1/syncacademia.openapi.json) requieren el permiso `syncacademia:read` en nombre del estudiante.

| Consulta de ChronoStudy | Uso de la respuesta |
| --- | --- |
| `GET /api/v1/syncacademia/agenda` con `periodId`, `from` y `to` | Consultar hasta 31 días. Combinar las clases con los compromisos personales y localizar las evaluaciones. |
| `GET /api/v1/syncacademia/evaluaciones/{evaluationId}` | Comprobar la fecha y el estado de cada evaluación pertinente. Si la fecha difiere de la confirmada, detener el cálculo y solicitar una actualización (`409`). |

El estudiante aporta el tema, la dificultad y su dominio. ChronoStudy usa el período y el identificador de la evaluación para contrastar los datos con el Grupo 1.

- **Agenda vigente.** Se propone una antigüedad máxima de 15 minutos. Una respuesta incompleta no permite dar por libres los horarios sin datos.
- **Servicio sin respuesta.** Se puede ofrecer un plan manual con datos que el estudiante proporcione y confirme. Consultar o descargar un plan guardado no requiere contactar al Grupo 1.

### Avisos de cambios

El [contrato de eventos](../contracts/grupo3/grupo3.asyncapi.json) propone recibir tres avisos del Grupo 1.

| Evento | Dato que conviene volver a consultar |
| --- | --- |
| `syncacademia.carga.actualizada.v1` | Horario confirmado del estudiante. |
| `syncacademia.evaluacion.actualizada.v1` | Evaluación modificada. |
| `syncacademia.calendario.actualizado.v1` | Fechas académicas del período. |

ChronoStudy comprueba a qué recurso autorizado se refiere cada aviso, descarta duplicados por `eventId` durante 7 días e ignora versiones antiguas según `resourceVersion` para ese recurso y tipo de aviso. Si pierde avisos, recupera los datos vigentes mediante una consulta autorizada antes de recalcular.

## 3. Secuencia de VeritasAcademia · Revisar un borrador

Una estudiante quiere saber si algún artículo citado fue retirado. Autoriza la revisión de un archivo concreto. El chat envía a VeritasAcademia su identificador (`documentId`) y su formato. OpenAlex y Crossref solo reciben los datos bibliográficos necesarios.

```mermaid
sequenceDiagram
    accTitle: Revisión privada de un borrador y consulta del resultado
    accDescr: La plataforma registra un archivo y pide confirmación. VeritasAcademia acepta el trabajo y consulta fuentes abiertas. El chat consulta el estado hasta que finaliza el trabajo.
    participant E as Estudiante
    participant A as Servidor de AURA
    participant D as Archivos de AURA
    participant V as VeritasAcademia
    participant F as Fuentes abiertas
    E->>A: Adjunta el borrador
    A->>D: Guarda el archivo
    D-->>A: documentId
    A-->>E: Pide permiso
    E->>A: Confirma
    A->>V: POST /auditorias<br/>documentId y formato
    Note over V: Valida permisos
    V-->>A: 202 · operationId y statusUrl
    par Revisión en segundo plano
        V->>D: Lee por documentId
        D-->>V: Archivo autorizado
        V->>F: Busca referencias
        F-->>V: Resultados y avisos
        Note over V: Guarda el resultado
    and Seguimiento del chat
        loop Cada 5 segundos hasta terminar
            A->>V: GET /operaciones/{operationId}
            V-->>A: 200 · Estado y resultado si existe
        end
    end
    A-->>E: Informe o error
```

La revisión y su seguimiento ocurren en paralelo (`par`). Mientras la revisión esté pendiente, el servidor consulta el estado cada 5 segundos (`loop`). Si se interrumpe la conversación, recupera la revisión por su identificador. VeritasAcademia no publica eventos de finalización.

## 4. Estados de una revisión

La respuesta `202` confirma que se aceptó la solicitud. Al recibirla, la revisión ya puede estar en espera o en procesamiento. El chat consulta el campo `status` para saber si puede presentar el informe.

```mermaid
stateDiagram-v2
    direction LR
    accTitle: Estados de una revisión en VeritasAcademia
    accDescr: La revisión inicia en cola, pasa a procesamiento y termina en éxito o fallo. También puede fallar en cola si agota el plazo.
    state "En espera (queued)" as queued
    state "En revisión (processing)" as processing
    state "Lista (succeeded)" as succeeded
    state "Fallida (failed)" as failed
    [*] --> queued
    queued --> processing : Inicia el análisis
    queued --> failed : Vence el plazo
    processing --> succeeded : Informe listo
    processing --> failed : Error o plazo vencido
    classDef active fill:#e3edf9,stroke:#4a6691,color:#152f50
    classDef ok fill:#d8f2e8,stroke:#1e705c,color:#124237
    classDef problem fill:#ffebe1,stroke:#9b4932,color:#692b19
    class queued,processing active
    class succeeded ok
    class failed problem
```

- **Lista.** Si solo algunas consultas fallaron, el chat explica qué faltó (`meta.completeness = partial`). La ausencia de coincidencias se informa por separado. Ya se puede descargar el informe o la bibliografía.
- **Fallida.** Si todas las fuentes necesarias fallan o vence el plazo, la consulta de estado puede responder `200` con `status = failed`. El chat muestra el motivo. Un nuevo análisis requiere otra confirmación.
- **Plazos propuestos.** El trabajo dispone de 5 minutos, incluida la espera. El resultado se conserva 7 días. El vencimiento del resultado no añade otro estado.

## 5. Operaciones definidas en los contratos

Cada ruta se añade a la base de su servicio, `/api/v1/chronostudy` o `/api/v1/veritas`. Los esquemas y ejemplos están en las especificaciones OpenAPI de [ChronoStudy](../contracts/grupo3/chronostudy.openapi.json) y [VeritasAcademia](../contracts/grupo3/veritas.openapi.json).

| Servicio | Método y ruta | Respuesta esperada |
| --- | --- | --- |
| ChronoStudy | `POST /planes` | `201` · Plan nuevo, con los minutos sin asignar. |
| ChronoStudy | `GET /planes/{planId}` | `200` · Plan guardado. |
| ChronoStudy | `POST /planes/{planId}/reajustes` | `201` · Nueva versión con otro identificador. |
| ChronoStudy | `GET /planes/{planId}/calendario` | `200` · Contenido para descargar un calendario `.ics`. |
| VeritasAcademia | `POST /auditorias` | `202` · Identificador, estado y dirección de seguimiento. |
| VeritasAcademia | `GET /operaciones/{operationId}` | `200` · Estado, resultado o error del trabajo. |
| VeritasAcademia | `GET /operaciones/{operationId}/exportaciones/{style}` | `200` · Texto del informe (`report`) o bibliografía (`apa7`, `ieee`). |

- **Acceso.** El servidor del chat usa una conexión cifrada (HTTPS) y envía datos en formato JSON. El Grupo 3 comprueba quién llama, en nombre de qué estudiante actúa y qué recurso puede usar. Sin identidad válida responde `401`. Si falta permiso, responde `403`.
- **Confirmación y reintentos.** Cada `POST` requiere confirmación verificable (`X-Confirmation-Id`) y una clave para evitar duplicados (`Idempotency-Key`). Durante 24 horas, repetir la misma solicitud con la misma clave recupera el recurso original. Cambiar los datos bajo esa clave produce `409`.
- **Seguimiento.** El campo `requestId` identifica cada llamada. El `operationId` recibido con `202` identifica la revisión durante todas las consultas posteriores.

## 6. Tecnologías propuestas

Para la primera entrega se propone **una aplicación en TypeScript con dos módulos de NestJS**. Así, ChronoStudy y VeritasAcademia comparten el arranque, la validación y las pruebas. Cada módulo conserva sus propias reglas y datos. El estudiante usa el chat común de AURA.

| Área | Tecnología | Para qué se usaría |
| --- | --- | --- |
| Servidor | Node.js 24, TypeScript 6 y NestJS 12 con Express | Exponer las siete operaciones y comprobar los permisos de cada solicitud. |
| Datos | PostgreSQL 17 y Prisma 6 | Guardar planes, sesiones, revisiones y claves de reintento. El Grupo 3 administra sus tablas y migraciones. |
| ChronoStudy | TypeScript, `Intl.DateTimeFormat` e `ical-generator` | Calcular los repasos con reglas comprobables, mostrar las horas en la zona del estudiante y exportar el calendario `.ics`. |
| VeritasAcademia | PDF.js, Mammoth y `TextDecoder` | Extraer texto de PDF con texto seleccionable, Word (`.docx`) y archivos `.txt`, respectivamente. |
| Comunicación | `fetch`, OpenAPI y AsyncAPI | Consultar servicios por HTTPS, describir las operaciones y especificar los avisos de SyncAcademia. |
| Pruebas | Vitest, Supertest y Ajv | Probar reglas de negocio, comprobar respuestas HTTP y validar ejemplos contra los esquemas acordados. |
| Desarrollo local | npm workspaces y Docker Compose | Integrar el servicio en el repositorio de AURA y levantar PostgreSQL con la configuración común. |

**Cómo se procesaría una revisión.** VeritasAcademia registraría el trabajo en PostgreSQL antes de responder `202`. Una tarea en segundo plano del mismo proyecto recogería las revisiones pendientes y guardaría el resultado. Si el proceso se reinicia, debe recuperar los trabajos pendientes y evitar duplicados. Conviene probar este recorrido antes de añadir una cola externa.

**Qué queda por validar.** Extraer texto es el primer paso. Falta probar cómo identificar afirmaciones y relacionarlas con las citas del borrador. Se evaluaría un servicio adicional en Python si las pruebas con documentos representativos lo justifican. Las consultas a [OpenAlex](https://help.openalex.org/api/authentication/) y [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/) deben respetar las cuotas gratuitas y el reparto pendiente con RefCheck.

**Referencia del repositorio.** [La API del Grupo 1 en `develop`](https://github.com/Carlos19men/AURA/blob/f68e8a6f50be15e78c0eac6930b0345da126d5b7/services/grupo1-api/package.json) ya usa NestJS, TypeScript, Vitest y Supertest. [Prisma figura en la rama del Grupo 1](https://github.com/Carlos19men/AURA/blob/e449e289039b124e7a672aa8605db970a97a8add/services/grupo1-api/package.json). Para el Grupo 3 se recomienda Node.js 24 a partir de la versión 24.15.0 por los requisitos de las [dependencias de desarrollo](https://github.com/Carlos19men/AURA/blob/f68e8a6f50be15e78c0eac6930b0345da126d5b7/package-lock.json).

## 7. Decisiones antes de conectar los servicios

| Con quién | Qué falta acordar |
| --- | --- |
| Plataforma | Cómo verificar identidad y confirmación, cómo leer el archivo temporal y qué direcciones usar en cada entorno. |
| Grupo 1 y plataforma | Identificadores compartidos, permisos de acceso a la sección y entrega de eventos. La tecnología de mensajería sigue abierta. |
| Grupo 1 | Acordar cómo representar el peso de cada evaluación y cuánto tiempo se puede dedicar a las consultas de agenda y evaluaciones. |
| Grupo 2 | [A-03 y A-04](../services/grupo3/README.md#group-2-coordination) · Permisos, vigencia, exportación bibliográfica y cancelaciones de tutorías. |

No se ha definido una conexión directa con el Grupo 4.

### Dos casos para revisar con SyncAcademia

1. **Un parcial vale 12,5 %.** SyncAcademia admite `12.5` en `weightPercent`. ChronoStudy exige un entero de 1 a 100. Se propone aceptar porcentajes decimales positivos hasta 100 sin redondearlos, pedir el dato si falta y distinguir una actividad de peso cero de una sin peso conocido. La [simulación](../services/grupo3/README.md#syncacademia-simulation) conserva el cero y los decimales en la vista previa. La regla definitiva requiere acuerdo.
2. **Un plan incluye tres evaluaciones.** La agenda y las tres consultas de detalle podrían consumir hasta 12 segundos si se ejecutan en serie, a 3 segundos por llamada. ChronoStudy prevé 10 segundos para crear o reajustar el plan. La simulación limita el conjunto de consultas a 8 segundos. Faltan mediciones y un acuerdo con el Grupo 1.

Las fichas de [ChronoStudy](../contracts/grupo3/CHRONOSTUDY.md) y [VeritasAcademia](../contracts/grupo3/VERITAS.md) detallan los permisos y límites. La [política de integración](politicas/contratos-y-servicios.md) exige revisar los acuerdos con cada proveedor y consumidor antes de activar las conexiones.

## 8. RefCheck y VeritasAcademia

**Acuerdo con el Grupo 2 (22 de diciembre de 2026).** El estudiante podrá autorizar la reutilización de una revisión bibliográfica terminada. Ambos servicios seguirán funcionando por separado. Los [casos de uso E10 y E11](https://github.com/Carlos19men/AURA/blob/f68e8a6f50be15e78c0eac6930b0345da126d5b7/docs/CASOS_DE_USO_Y_SERVICIOS.md) proponen que RefCheck identifique las obras y prepare la bibliografía, y que VeritasAcademia contraste las afirmaciones y revise las advertencias sobre las fuentes.

| Alternativa | Evaluación |
| --- | --- |
| Usar ambos servicios por separado | Los contratos actuales permiten diseñar dos solicitudes independientes. Pueden repetirse las búsquedas. |
| Iniciar RefCheck dentro de cada revisión de VeritasAcademia | Desaconsejado. RefCheck prevé hasta 10 minutos y VeritasAcademia dispone de 5. Además, RefCheck acepta una lista de referencias o un documento de Google Docs. No admite directamente el archivo de VeritasAcademia. |
| Reutilizar una revisión anterior a través de AURA | Opción preferida. Evita repetir el diagnóstico bibliográfico y permite continuar con el análisis científico sin esperar una segunda auditoría. Requiere acordar permisos y ampliar la entrada de VeritasAcademia. |

### Recorrido propuesto

1. El estudiante elige una auditoría propia de RefCheck y autoriza su uso para el borrador seleccionado. El servidor de AURA comprueba el permiso de lectura, la vigencia y la versión de la auditoría.
2. AURA consulta las referencias por páginas mediante `refcheck_listar_referencias`. Para una primera prueba, transmite a VeritasAcademia solo los identificadores y versiones, la fuente, la fecha de consulta y el identificador digital de la obra (DOI) de las referencias verificadas. El borrador permanece fuera de RefCheck.
3. VeritasAcademia vincula únicamente coincidencias inequívocas del DOI con el borrador. Si hay dudas o discrepancias, pide revisión. Si falta permiso, cambia la versión o falla RefCheck, descarta el vínculo y ofrece una revisión independiente que el estudiante debe confirmar.
4. Para obtener la bibliografía, AURA puede solicitarla a RefCheck. Antes de sustituir la exportación de VeritasAcademia hay que acordar la edición de APA, el orden y el tratamiento de las referencias sin resolver.

### Qué demuestra una coincidencia

En un ejemplo del [contrato de RefCheck](https://github.com/Carlos19men/AURA/blob/f68e8a6f50be15e78c0eac6930b0345da126d5b7/contracts/grupo2/refcheck.openapi.json), la probabilidad de coincidencia es 0,97, aunque el estudiante escribió 2021 y el registro indica 2020. Ese valor estima si se trata de la misma obra. No mide el respaldo de una afirmación.

Para afirmar que un estudio respalda una cifra, VeritasAcademia tendría que vincular la afirmación con una cita y un pasaje comprobable del estudio. Sin ese pasaje, el respaldo queda sin determinar.

**Límite actual.** La entrada `Draft` de [VeritasAcademia](../contracts/grupo3/veritas.openapi.json) admite únicamente `documentId` y `format`. La salida separa las afirmaciones (`claims`) de los hallazgos (`findings`) sin relacionarlos. La propuesta requiere acordar ambos cambios con el Grupo 2 y la plataforma. Los contratos vigentes y los diagramas anteriores conservan el recorrido independiente.

# Controles de acceso y formato HTTP

**API-04 y API-05 · 28 de diciembre de 2026.** Las dos consultas de estado pasan por la misma matriz que el resto de las operaciones. Confirmaciones de plataforma e integraciones externas pendientes.

## Orden de los controles

1. **Identidad.** Credencial firmada en `Authorization: Bearer`. Cualquier defecto responde 401 sin indicar cuál.
2. **Frecuencia.** 120 llamadas por minuto, estudiante y servicio. Valor provisional, contado por proceso.
3. **Permiso.** La matriz de `src/shared/operations.ts`. Una ruta sin fila responde 403.
4. **Entrada.** Cabeceras, ruta, filtros y cuerpo contra los OpenAPI publicados.
5. **Recurso.** Lo comprueba cada operación. Un recurso ajeno responde 404, igual que uno inexistente.
6. **Escritura.** Recibo de idempotencia y confirmación, en la misma transacción que el cambio.

El cuerpo JSON se lee antes de estos controles, con un máximo de 2500 kB. Por eso un cuerpo mal formado, demasiado grande o con una codificación no admitida responde 422 o 413 aunque falte la credencial.

`test/http/matrix.spec.ts` falla si la matriz difiere de los contratos en método, ruta, permiso, confirmación o cabeceras.

## Decisiones

| Decisión | Motivo |
| --- | --- |
| Formato de credencial de CHAT-09 ([PR #22](https://github.com/Carlos19men/AURA/pull/22)), con audiencias `g2.refcheck` y `g2.boomerang` | Reutiliza la propuesta de plataforma. Una credencial para G1 no sirve en G2 ([RFC 8725, 3.9](https://www.rfc-editor.org/rfc/rfc8725#section-3.9)). |
| Solo HS256 y clave de al menos 32 bytes | El algoritmo no lo elige quien llama ([RFC 8725, 3.1](https://www.rfc-editor.org/rfc/rfc8725#section-3.1); [RFC 7518, 3.2](https://www.rfc-editor.org/rfc/rfc7518#section-3.2)). |
| 404 para recursos ajenos | Lo pide el contrato y evita revelar que existen ([RFC 9110, 15.5.4](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.4)). CHAT-09 usa 403 en G1. |
| 409 al repetir una clave con otro contenido | Lo pide el contrato. El [borrador del IETF](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) recomienda 422. |
| Confirmación ausente, ajena, vencida o usada: 403 | Es un código que declaran todas las operaciones con confirmación. |
| Los fallos no dejan recibo ni gastan la confirmación | El cambio se revierte completo y puede reintentarse con la misma clave. |
| `admin` y `coordination` exigen el rol `ADMIN` | Plataforma no define todavía un rol de coordinación. |

## Fronteras

| Frontera | Dato sensible | Riesgo | Control | Prueba negativa |
| --- | --- | --- | --- | --- |
| Chat → API de G2 | Identidad y permisos | Suplantar a un estudiante o reutilizar una credencial | Firma, emisor, audiencia y vigencia máxima de 5 minutos | `protocol.spec.ts`, `matrix.spec.ts` |
| Modelo → operación con efecto | Decisión del estudiante | Actuar sin consentimiento | Confirmación ligada a actor, operación, parámetros y versión, de un solo uso | `writes.spec.ts` |
| Reintento → escritura | Resultado guardado | Duplicar efectos o devolver datos revocados | Recibo por actor, operación y clave; acceso comprobado en cada repetición | `writes.spec.ts` |
| Error → cliente y registro | Texto del estudiante | Filtrar contenido | Mensajes fijos; el registro solo guarda el tipo y el `requestId` o el ID del trabajo | `writes.spec.ts`, `protocol.spec.ts` |
| API → ejecutor | Trabajo y propietario | Leer el trabajo de otro | Filtrar servicio, actor y vigencia en la consulta | 404 uniforme |
| Texto pegado → base de datos | Bibliografía del estudiante | Conservar más texto del necesario | El original se borra al terminar el trabajo, también si falla. Si vence, lo borra el ejecutor en su siguiente ciclo | `intake.db.spec.ts` |
| API → Google | Autorizaciones externas | Usar la autorización de otro titular | Sin conexión. Custodio, cifrado, rotación y revocación pendientes de D04 | Pendiente |
| API → G3 | Auditorías y disponibilidad | Compartir más de lo autorizado | Sin conexión. Pendiente de INT-01 e INT-02 | Pendiente |

## Modos

| | `local` | `integrated` |
| --- | --- | --- |
| Credencial | Clave pública del repositorio; solo escucha en la propia máquina | Clave de plataforma; rechaza la local |
| Confirmaciones | Doble en memoria | Todas rechazadas hasta que exista un verificador |
| Escrituras | Memoria sin URL, PostgreSQL con URL | PostgreSQL sin sustitución automática, confirmaciones desactivadas hasta D02 |

## Pendiente

**Con plataforma**

- **Clave compartida.** HS256 usa la misma clave para firmar y verificar. Si G1 y G2 la comparten, cualquiera puede emitir credenciales para el otro. G2 necesita una clave propia o firma asimétrica.
- **Datos ausentes.** La credencial no incluye escuela, correo institucional ni rol de coordinación. Los necesitan el mapa de demanda y la compartición con el tutor.
- **Dominios UCAB.** G2 no puede comprobarlos sin el correo; depende de que plataforma los valide al iniciar sesión.
- **Confirmaciones.** Falta el mecanismo que las emite y verifica.
- **HTTPS.** Este proceso sirve HTTP. Fuera del desarrollo local debe quedar detrás de una terminación TLS por definir.

**En G2**

- **Concurrencia en PostgreSQL.** Las restricciones únicas y la reserva transaccional están en API-04. Ejecutar el ensayo de dos conexiones con Prisma sobre una base aislada antes de integrar. La ejecución embebida serializa transacciones.
- **Códigos no declarados.** `boomerang_eliminar_datos`, `refcheck_eliminar_datos`, `refcheck_eliminar_auditoria` y `refcheck_revocar_comparticion` exigen cabeceras o parámetros, pero no declaran 422. El servicio responde 422 si faltan. Conviene añadirlo al contrato.
- **500.** Ningún contrato declara `INTERNAL_ERROR` como respuesta HTTP. Se usa el mismo formato de problema.
- **Controles que dependen de cada operación.** El propietario, el cursor y el uso de `WriteExecutor` no los comprueba el control común. Cada operación necesita su prueba.
- **Entrada.** Repetir en el entorno integrado las pruebas de rechazo del carácter nulo en identidad y datos antes de acceder a PostgreSQL.
- **Límite por proceso.** Con varias réplicas, el límite de frecuencia se multiplica.

Quedan 13 operaciones sin controlador. La matriz incluye los trabajos, todas las operaciones de RefCheck, perfil, temas y disponibilidad de Boomerang.

RC-03 filtra cada consulta por vigencia y por propietario o destinatario. El cursor no concede acceso: solo marca una posición y se comprueba su formato, porque el cliente puede alterarlo.

BM-01 toma al propietario del perfil de la credencial y nunca de la entrada. La calificación y la experiencia son declaradas: `evidence.verified` es siempre `false`. El recibo de un cambio guarda una copia del perfil durante 24 horas; al implementar el borrado, purgarlo con `forget` en la misma transacción. Cada tema conserva la identidad de quien lo revisó por última vez, que no sale por HTTP. El plazo de 30 días que propone el contrato para ese dato está sin implementar.

BM-02 consulta ventanas del titular con `boomerang:read`. La proyección del perfil excluye ofertas y calificaciones. El servicio devuelve intervalos libres con `Cache-Control: private, no-store` y no guarda eventos de calendario.

RC-04 comprueba propietario y vigencia al leer o repetir una decisión. Solo usa candidatos guardados en la referencia. Una elección exige permiso de escritura y confirmación vinculada a la versión y el contenido. El recibo de la decisión incluye una copia de la respuesta durante 24 horas. Los borrados de RC-08 eliminan ese recibo en la misma transacción.

El lector de demostración está limitado al modo local y al documento sintético de `student-a`. Se comprueba el permiso al admitir, leer, renovar y antes de publicar. Se descarta el cuerpo tras procesar el trabajo. Los marcadores y las referencias son datos del estudiante y nunca se interpretan como instrucciones. La lectura de citas exige acceso a una auditoría vigente. Separar la base de demostración de la integrada.

RC-08 concede lectura a un correo, no a quien tenga el enlace. El correo del lector sale de `VERIFIED_EMAILS` y nunca de la entrada. Si ese servicio falla, el propietario sigue leyendo lo suyo. Solo el propietario comparte, revoca, corrige o borra; un destinatario recibe 404. Revocar no recupera las copias que el destinatario haya exportado. El recibo de una compartición guarda el correo durante 24 horas, salvo que antes se borre la auditoría.

## Catálogo y eventos

- La ficha es visible con `refcheck:read`, incluida su procedencia según OpenAPI. Usar identificadores opacos y notas públicas. No incluir datos privados, tokens, enlaces firmados ni contenido del manuscrito. El revisor y la huella interna no salen por HTTP.
- La entrada MARCXML se limita a 2 000 000 bytes, una ficha y un subconjunto MARC21 UTF-8. Se rechazan DTD, entidades externas y elementos ajenos. El adaptador de red restringe el origen, no sigue redirecciones ni envía credenciales. Una descarga fallida conserva la revisión previa.
- Las escrituras requieren permiso administrativo y confirmación. La vista previa no autoriza ni publica. `institutional_document` se rechaza hasta tener respaldo verificable.
- Limitar el acceso a la tabla de eventos y a cada destinatario. Nunca registrar la carga completa. Falta acordar con plataforma el transporte privado, el borrado asociado a la cuenta y las ventanas de retención antes de habilitar publicación externa.

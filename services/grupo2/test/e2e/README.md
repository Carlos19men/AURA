# INT-04 · Pruebas con plataforma

## Alcance verificado localmente

El 2 de enero de 2027 se probaron los controladores de Grupo 2 sobre HTTP local con
`GRUPO2_MODE=integrated`, identidades sintéticas y el limitador desactivado. No se usaron
cuentas de plataforma, permisos de Google ni datos de estudiantes. Los conteos de la
tabla corresponden a BM-08 sobre BM-05, antes de incorporar RC-08.

| Contrato | Audiencia | Consumidor previsto | Rutas con controlador | Sin controlador |
| --- | --- | --- | ---: | ---: |
| [Boomerang 0.1.0](../../../../contracts/grupo2/boomerang.openapi.json) | `g2.boomerang` | Chat y ChronoStudy (A-04) | 17 | 2 |
| [RefCheck 0.1.0](../../../../contracts/grupo2/refcheck.openapi.json) | `g2.refcheck` | Chat y VeritasAcademia (A-03) | 12 | 4 |

Ejecutar `npm run check -w grupo2-api` en la raíz. Para ver un resultado por operación,
ejecutar `npm test -w grupo2-api -- test/e2e/platform.spec.ts --reporter=verbose`.
La [matriz](../../src/shared/operations.ts) identifica el permiso y la confirmación de cada ruta.

- Cada controlador rechaza el token local, las dos audiencias de G1 y la otra audiencia
  de G2 con 401. Una firma aceptada sin el permiso requerido devuelve 403. Un estudiante
  tampoco puede ejercer permisos de administración o coordinación. Una escritura autorizada
  sin clave de idempotencia devuelve 422. Cada rechazo conserva el mismo identificador
  en la cabecera y el cuerpo. La base está fuera de servicio durante esta prueba.
- El mapa de demanda, los dos borrados de dominio, el borrado de una auditoría, compartir
  y revocar devuelven 404 en esta rama. Mantener el inventario de controladores únicamente
  en [la matriz HTTP](../http/matrix.spec.ts). Se comprueba que una ruta implementada
  pide identidad en modo local y se repiten los controles en modo integrado. Al ensayar
  junto con RC-08, sus cuatro operaciones pasan a la matriz integrada automáticamente.
  Un 404 de ruta ausente no demuestra control de acceso.
- OpenAPI deja 26 operaciones candidatas y 9 ocultas. La prueba comprueba esa clasificación.
  Falta verificar el catálogo efectivo del chat. Los estados de trabajos, la consulta
  de una ronda, los dos borrados de dominio y las operaciones privilegiadas quedan fuera del agente.

## Ensayo con PostgreSQL

Usar una base desechable migrada con nombre terminado en `_test` y `?schema=grupo2`.
Definir `G2_TEST_DATABASE_URL` y ejecutar `npm run test:db -w grupo2-api`. No usar una
base compartida. Los trabajadores toman el siguiente trabajo pendiente.

[Los tres recorridos](jobs.db.spec.ts) usan HTTP, PostgreSQL, el verificador de identidad,
los recibos y los trabajadores de G2. La configuración integrada predeterminada rechaza
una confirmación ajena al verificador. Para los casos positivos se inyectan confirmaciones
sintéticas, un catálogo de prueba, una agenda sin participantes y el analizador local.

- Un administrador confirma una ronda sin participantes. Cambiar la nota o reutilizar la
  confirmación con otra clave devuelve 403. El titular puede consultar la ronda publicada.
- Un estudiante inicia una auditoría, consulta las referencias y confirma una resolución.
  Otra identidad no puede leer la auditoría ni utilizar esa confirmación.
- En ambos servicios se verifica la respuesta 202, el estado en cola, el resultado final,
  el reintento con la misma clave y el 404 para otro titular. La consulta de estado se
  construye con la ruta del contrato y el identificador de operación. Nunca se sigue una
  URL arbitraria. Se validan los esquemas y la correlación en cada respuesta.

## Compatibilidad con el emisor del chat

Compilar G2 y usar el módulo compilado de una copia de confianza de `apps/chat-api`.
Desde la raíz, ajustar la ruta del firmante según la salida de la compilación.

```powershell
npm run build -w grupo2-api
$signer = 'C:\ruta\chat-api\dist\auth\domain\delegated-token.signer.js'
node services/grupo2/test/e2e/chat.mjs $signer
```

El informe JSON incluye versión, operación, permiso, rol, audiencia, confirmación y
candidatura según OpenAPI. La clave aleatoria de la prueba nunca sale del proceso.
Se validan los permisos del chat antes de firmar. Una audiencia o permiso ausente queda
pendiente. Con `--require-ready` cualquier pendiente produce código de salida 1.

En `develop` (`40eae61`), la credencial de control de SyncNotes fue rechazada por
ambos servicios de G2. El emisor todavía no admite `g2.boomerang` ni `g2.refcheck`.
Quedaron pendientes las 35 operaciones. Esta comprobación local no acredita una sesión
real, el catálogo del agente, la revocación ni la autorización de una acción por el usuario.

## Cierre pendiente en el entorno de plataforma

Ángel coordina la prueba con plataforma y Grupo 3. Ricardo revisa la evidencia.
Registrar antes las URL aprobadas de ambos servicios y los responsables de cada consumidor.
Consultar [las decisiones pendientes](../../DECISIONES.md) para confirmar emisor, roles,
audiencias, revocación y el verificador de confirmaciones de un uso (D02).

1. Probar identidad del titular, alumno ajeno, tutor, coordinación y administración con
   cuentas sintéticas emitidas por plataforma. Confirmar que el catálogo del chat solo
   ofrece herramientas aprobadas y que los permisos se verifican también por HTTP.
2. Por servicio, leer datos propios, rechazar acceso ajeno, confirmar una escritura y
   repetirla con la misma clave sin duplicar efectos. Comprobar un 202 y seguir su estado
   por la ruta técnica del contrato. La ronda requiere un consumidor administrativo autorizado.
3. Con G3, verificar en A-03 el menor vencimiento, revocación en curso y borrado. En A-04
   incluir cambios entre páginas, confirmación, agenda y cancelación. Probar ambos
   consumidores con G2 indisponible. No usar una lectura incoherente como agenda libre.
4. Verificar inicio de sesión, revisión visual, informe, historial, aviso y tablero por rol.
   Revocar Google y borrar una cuenta sintética, repetir fallos parciales y comprobar
   que ni el reingreso ni una restauración recuperan sus datos.

Para cada prueba registrar fecha, entorno, versión del contrato, consumidor, operación,
rol sintético, resultado esperado y observado, estado HTTP, código y correlación anonimizada.
Clasificar fallos de contrato, configuración y proveedor por separado. Dejar pendiente
lo no ejecutado y excluir tokens, documentos, agendas y enlaces de reuniones.

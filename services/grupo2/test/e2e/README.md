# INT-04 · Pruebas con plataforma

## Alcance verificado localmente

El 2 de enero de 2027 se probaron los controladores de Grupo 2 sobre HTTP local con
`GRUPO2_MODE=integrated`, un emisor sintético y el limitador desactivado. No se usaron
cuentas de plataforma, permisos de Google ni datos de estudiantes. La dirección de
PostgreSQL de esta prueba está deliberadamente fuera de servicio. Los rechazos deben
ocurrir antes de una operación de dominio.

| Contrato | Audiencia | Consumidor previsto | Rutas con controlador | Sin controlador |
| --- | --- | --- | ---: | ---: |
| [Boomerang 0.1.0](../../../../contracts/grupo2/boomerang.openapi.json) | `g2.boomerang` | Chat y ChronoStudy (A-04) | 17 | 2 |
| [RefCheck 0.1.0](../../../../contracts/grupo2/refcheck.openapi.json) | `g2.refcheck` | Chat y VeritasAcademia (A-03) | 12 | 4 |

Ejecutar `npm run check -w grupo2-api` en la raíz. Para ver un resultado por operación,
ejecutar `npm test -w grupo2-api -- test/e2e/platform.spec.ts --reporter=verbose`.
La [matriz](../../src/shared/operations.ts) identifica el permiso y la confirmación de cada ruta.

- Las 29 operaciones implementadas rechazan el token local y las dos audiencias equivocadas
  con 401. Una firma sintética aceptada sin el permiso requerido devuelve 403. Las rutas
  administrativas también deniegan el permiso elevado a un usuario con rol de estudiante.
  Cada rechazo conserva el mismo identificador en la cabecera y el cuerpo.
- El mapa de demanda, los dos borrados de dominio, el borrado de una auditoría, compartir
  y revocar devuelven 404 en esta rama. Al implementar una ruta, retirarla de `pending`
  y verificar las denegaciones. Un 404 de ruta ausente no demuestra control de acceso.
- OpenAPI deja 26 operaciones candidatas y 9 ocultas. La prueba comprueba esa clasificación.
  Falta verificar el catálogo efectivo del chat. Los estados de trabajos, la consulta
  de una ronda, los dos borrados de dominio y las operaciones privilegiadas quedan fuera del agente.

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

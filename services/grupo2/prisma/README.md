# API-04 · Persistencia de operaciones

Cada usuario tiene trabajos separados por servicio. Un recibo identifica sujeto, operación del contrato y clave. Su huella compara entradas sin conservar el documento. La confirmación se consume una vez para todas las operaciones. La reserva, el recibo y el trabajo comparten transacción. La cola solo conoce metadatos. El procesador de cada dominio deberá guardar su entrada mínima por separado y enlazarla al ID en la misma transacción mediante el callback de alta.

El índice por propietario permite consultas y purgas. El índice parcial de cola selecciona trabajos pendientes. La reserva del ejecutor dura 30 s. Renovar antes del vencimiento y conservar el token. Al recuperar, el nuevo token invalida al anterior. Prohibido ejecutar efectos externos en el callback de publicación. Escribir resultado y eventos pendientes en la transacción y enviarlos después con deduplicación.

Los trabajos caducan siete días después del cierre. Cada consumidor debe llamar periódicamente a `expire` y `purge` aunque no haya trabajo. Al borrar un perfil, purgar los recibos que contengan resultados personales con `forget` en la transacción del dominio. Conservar únicamente el recibo mínimo de la propia eliminación durante 24 h. La marca de confirmación es una huella y caduca al vencer la concesión. No guardar originales de Docs, secretos ni excepciones.

## Ensayo de migración

1. Usar una base PostgreSQL de prueba aislada, un usuario de G2 y `DATABASE_URL` con `?schema=grupo2`. Ejecutar desde el servicio `npm run prisma:generate` y `npm run prisma:deploy`. El esquema de G1 permanece separado.
2. Compilar con `npm run build` y ejecutar `npm run test:db` en esa base con `G2_TEST_DATABASE_URL` igual a la URL de prueba de una base aislada con nombre terminado en `_test`. Repetir el despliegue. Prisma debe informar cero migraciones pendientes. No aplicar SQL manual y Prisma Migrate sobre la misma base.
3. Crear copia con `pg_dump -Fc -n grupo2 -f grupo2.dump "$DATABASE_URL_SIN_QUERY"` y restaurar en una base desechable vacía con `pg_restore --no-owner --exit-on-error -d "$DESTINO_SIN_QUERY" grupo2.dump`. Comparar trabajos, progreso, referencias y recibos antes de habilitar consumidores. El archivo debe permanecer fuera del repositorio.
4. El despliegue previo de API-05 no consulta estas tablas. Para revertir, detener ejecutores, conservar el esquema y probar su salud con la versión anterior. Esta no puede servir los estados nuevos. Reanudar con la versión compatible para recuperar reservas. Revertir código no deshace resultados publicados ni recupera datos purgados.

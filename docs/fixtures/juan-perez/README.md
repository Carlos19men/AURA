# Datos ficticios: Juan Pérez

Estos archivos permiten ensayar los recorridos de CHAT-11 a CHAT-15. Juan Pérez es una **identidad ficticia**: el nombre escrito en un archivo no autentica a nadie. Inicia sesión con una cuenta UCAB de prueba autorizada; usa otra cuenta distinta para comprobar el aislamiento.

| Archivo | Uso |
| --- | --- |
| `Juan_Perez_horario_2026_1.pdf` | Importación de horario en SyncAcademia. PDF digital de una página. |
| `Juan_Perez_apuntes_calculo.pdf` | Incorporación y consulta de apuntes privados con citas en SyncNotes. PDF digital de una página. |
| `Juan_Perez_apuntes_calculo.xlsx` | Incorporación de apuntes en Excel; hoja `Apuntes`, filas 4 a 6. |
| `Juan_Perez_formato_invalido.txt` | Rechazo de formato no permitido. |

Todos los datos son inventados. `subjectId=subject-calculo-1` y `periodId=period-2026-1` coinciden con el seed actual de Grupo 1. Si cambian los identificadores, usa los que devuelva la base de prueba. No declares estos documentos como fuente institucional.

## Recorridos manuales

1. **CHAT-11, recursos:** con la sesión autenticada, consulta disponibilidad habitual de biblioteca y laboratorio. La respuesta debe incluir fuente, cobertura y advertencia de confirmar presencialmente. Este caso usa los datos semilla de G1; **ninguno de los archivos anteriores crea recursos**. Repite con un filtro sin resultados, sin sesión y con G1 detenido para comprobar vacío, rechazo y error de servicio.
2. **CHAT-13, archivo privado:** sube el PDF de apuntes con finalidad `private_study`. Conserva el `documentId` devuelto. Comprueba que la cuenta propietaria lo recupera y una segunda cuenta no puede leerlo. Repite con el `.txt` y comprueba rechazo. Reinicia los contenedores y verifica que el propietario aún puede leerlo; al finalizar, prueba eliminación según la política de retención configurada.
3. **CHAT-12, incorporación y citas:** en la conversación del propietario, usa ese `documentId`, `subjectId=subject-calculo-1` y `periodId=period-2026-1` para iniciar la incorporación. Al terminar, pregunta «¿Qué mide la derivada según mis apuntes?». La respuesta esperada alude al cambio instantáneo y cita la página 1 del PDF. Comprueba que la segunda cuenta no puede consultar el material. Repite con el `.xlsx`: las referencias deben indicar hoja `Apuntes` y fila/celda cuando el extractor esté conectado.
4. **CHAT-14, seguimiento:** tras iniciar la incorporación, observa el identificador de operación y su estado. Recarga el navegador y comprueba que reaparece la misma operación; refrescar el estado no debe crear otra importación. Si el procesamiento termina en error, la interfaz debe mostrar el error real.
5. **CHAT-15, integración:** desde una instalación limpia, inicia sesión, consulta recursos, sube el PDF, incorpóralo, consulta el apunte y comprueba la persistencia tras reiniciar. Prueba además sesión vencida, segundo usuario, archivo inválido, G1 detenido y error/cuota de Gemini.

El PDF de horario puede usarse para el flujo académico cuando esté habilitada su UI. Las citas de CHAT-12 **dependen** de que los lectores de PDF/XLSX de SyncNotes estén conectados al almacenamiento privado; si el estado indica falta de lector, regístralo como pendiente de integración en vez de aprobar el caso.

Para regenerar los binarios: `python docs/fixtures/juan-perez/generate_fixtures.py` (requiere `pypdf`). Los PDF contienen texto seleccionable; no prueban OCR de documentos escaneados.

# Plan de ejecución — MISSION_03_CITIZEN

**Estado:** autorización del usuario ejecutada y cierre experimental en `62ff259`. Resultados y límites: [`MISSION_03_RESULTS.md`](MISSION_03_RESULTS.md). La autorización no equivale a aprobación de BA, Sysman ni alcaldía. MISSION_04 sigue pendiente de autorización explícita.

## Evidencia de partida

Los puntos siguientes describen el estado leído al preparar el plan, no el estado final de MISSION_03.

- **Observado en Git:** M2 está en `525292d` (`feat: complete Mission 02 foundation`); la aprobación M3 proviene de `docs/source/MISSION_03_APPROVAL_2026-12-07.txt`.
- **Observado en código:** el Worker solo expone `/api/health`; hay verificación JWT asimétrica por JWKS, Unit of Work PostgreSQL, esquema de dominio base y Storage privado. OpenAPI aún no incluye perfil ni retiro de anexos.
- **Observado en configuración:** el signup local está deshabilitado y la pila M2 excluyó Mailpit. Auth local emite JWT HS256 en la configuración legacy; el verificador actual del Worker acepta ES256/RS256.
- **Pendiente de comprobar antes del runtime:** que la instancia Supabase B preserva su estado M2 y que la memoria libre se mantiene por encima de 25%.
- **Límites conocidos reportados desde M2:** runtime Supabase nativo experimental; Hyperdrive cloud no probado; limpieza física de blobs Storage no verificada.

## Secuencia

1. **Congelar la autorización y el plan.** Versionar aprobación, este plan, alcance de misión y estado de gate. No modificar archivos/evidencia de corridas M2.
2. **Preflight del runtime.** Confirmar la raíz B, puertos y salud/estado de la pila existente, memoria/disco y directorio de datos. Evitar `db:reset`, `supabase stop` si no es la pila propia, puertos 5432/Oracle de A y cualquier limpieza de blobs. Si la memoria libre cae por debajo de 25%, no iniciar ni continuar tareas runtime.
3. **Resolver autenticación local sin debilitar producción.** Para el Auth local legacy HS256, validar el bearer token mediante Auth `/auth/v1/user` con la clave pública local y usar únicamente el UUID autenticado devuelto. Conservar verificación criptográfica JWKS ES256/RS256 para tokens asimétricos. Rechazar usuarios anónimos y roles/claims no verificados; nunca exponer el JWT secret al Worker/browser.
4. **Modelo y API aditivos.** Añadir entidades/permisos mínimos para perfiles de contacto y detalle de intervención, vinculación sintética, estado de upload, idempotencia y folio anual. Extender RLS/grants por operación; mantener las tablas M2 y sus restricciones. Ampliar OpenAPI para perfiles y borrado de adjuntos en borrador.
5. **Implementar el recorrido vertical.** Registro/login, perfil natural/jurídico sintético, dashboard, catálogo ficticio/predio manual, cuatro pasos, carga privada con validación de bytes, edición de borrador, radicación, confirmación y seguimiento. Interfaz española, responsive, mismo origen.
6. **Radicación y archivos.** Un Unit of Work hace commit atómico de folio, snapshot, solicitud SUBMITTED, actuación inicial, obligación, notificación y Outbox. Storage se maneja como operación externa: estados provisionales, compensación/reconciliación de huérfanos y limitación documentada; no se afirma ACID distribuido. El retiro y la radicación concurrentes deben serializarse mediante bloqueo/estado del borrador.
7. **Pruebas autorizadas por la misión.** Unitarias y de integración reales sobre la pila existente; E2E Playwright con identificadores de corrida nuevos. Comprobar persistencia en PostgreSQL y aislamiento de archivos, conservar no-passes y no borrar datos antiguos. Ejecutar regresión M2 sin reset destructivo.
8. **Evidencia e informe.** Guardar logs, queries saneadas, resultados de aserciones y capturas desktop/mobile bajo `evidence/citizen/<fecha>/<run-id>/`. Actualizar trazabilidad, reglas, seguridad, README, limitaciones y pendientes humanos.
9. **Cierre versionado.** Revisar diff/secret scan, estado de pila y repositorio A, hacer commit final. Detenerse en el gate M3; no iniciar M4.

## Controles de preservación

- Cada fixture tendrá UUID/correo/ruta `m03-<run-id>` nuevos. No reutilizar ni modificar filas/archivos de M2 o de corridas previas.
- Migraciones numeradas posteriores a `202612070001_foundation.sql`; no reescribir la migración ni seed M2.
- La restauración para esta fase será documentada como snapshot/punto de retorno y migración compensatoria aditiva. Un reset completo se excluye porque borraría datos anteriores.
- Las claves locales permanecen en archivos ignorados con permisos restrictivos; logs y capturas se revisan para no exponer JWT, URLs firmadas o datos sensibles.

## Criterios de aceptación

- Pruebas automatizadas exigidas por la autorización pasan o quedan claramente marcadas como bloqueadas con evidencia del límite.
- Backend y PostgreSQL rechazan roles autoasignados, IDOR, cambios terminales, tipo real de archivo inválido y doble efecto concurrente.
- Submit es atómico dentro de PostgreSQL, sin llamada externa; acción, obligación, notificación y Outbox existen una sola vez.
- Capturas confirman los estados y pantallas, sin sustituir pruebas funcionales.
- Resultados experimentales, propuestas y validaciones humanas pendientes aparecen separados.
- Memoria libre >=25% mientras haya runtime activo; datos M2 y Challenge A intactos.

## Riesgos y límites que deben permanecer visibles

- Signup/autoconfirmación y correo de recuperación pueden diferir en local por no iniciar Mailpit; probar el comportamiento viable y registrar lo no verificable.
- La emisión de URL de Storage y la transacción de PostgreSQL no son una transacción distribuida. Se requiere reparación de uploads huérfanos; no está autorizada eliminación indiscriminada.
- La legalidad/suficiencia de soportes, autoridad del folio productivo, validación del catálogo y política de retención requieren personas responsables.
- El runtime nativo Supabase es experimental y no demuestra comportamiento de Hyperdrive, Workers o proveedores reales.

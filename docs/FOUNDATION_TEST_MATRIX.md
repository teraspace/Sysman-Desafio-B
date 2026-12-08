# Matriz de pruebas MISSION_02_FOUNDATION

El código de una prueba no equivale a su aprobación. La corrida completa `evidence/foundation/2026-12-07/run-04/` pasó todos los criterios FOUNDATION-01..14. Los intentos anteriores permanecen separados y se describen en `docs/FOUNDATION_RESULTS.md`.

| ID | Criterio verificable | Resultado run-04 | Evidencia |
|---|---|---|---|
| FOUNDATION-01 | TypeScript estricto no reporta errores | PASS | `ci.log` → `tsc --noEmit` |
| FOUNDATION-02 | Vite produce build del frontend/Worker | PASS | `ci.log` → `vite build` |
| FOUNDATION-03 | Worker Hono local responde `200`, JSON esperado y `no-store` | PASS | `worker-smoke.log` |
| FOUNDATION-04 | Conexión a PostgreSQL local real responde `version()` | PASS | `integration-tests.log` |
| FOUNDATION-05 | `COMMIT` persiste inserción confirmada desde `app_runtime` | PASS | `integration-tests.log` |
| FOUNDATION-06 | Error después de dos operaciones provoca `ROLLBACK` de la escritura | PASS | `integration-tests.log` |
| FOUNDATION-07 | Dos sujetos JWT ven únicamente personas autorizadas por RLS; `user_metadata.role` no amplía acceso | PASS | `integration-tests.log` |
| FOUNDATION-08 | El mismo backend PostgreSQL se reutiliza y claims transaction-local desaparecen después de commit | PASS | `integration-tests.log` |
| FOUNDATION-09 | `authenticated` no puede ejecutar `SET ROLE service_role`; login de aplicación no es superuser, dueño ni `BYPASSRLS` | PASS | `integration-tests.log` |
| FOUNDATION-10 | REST/Data API no sirve datos; tampoco hay grant `SELECT` para `anon` | PASS | `integration-tests.log`; PostgREST excluido |
| FOUNDATION-11 | Dos INSERT concurrentes con documento normalizado duplicado producen una sola fila y un `23505` | PASS | `integration-tests.log` |
| FOUNDATION-12 | Storage local acepta carga/lectura autorizadas, niega identidad distinta y valida URL firmada temporal | PASS | `integration-tests.log` |
| FOUNDATION-13 | Dos resets limpios reaplican migración y seed con las mismas cantidades y SHA-256 por tabla | PASS: 23 tablas | `seed-first.json`, `seed-second.json` |
| FOUNDATION-14 | No se detectan claves, connection strings con password ni valores locales en el bundle o logs | PASS | `secrets-final.log` |

No se mide cobertura de líneas ni la cobertura de reglas de negocio ejecutables: no es un criterio Foundation y los flujos de negocio no se implementaron. Estos resultados son cobertura de criterios de infraestructura y aserciones concretas; no prueban recorridos completos Citizen/Officer.

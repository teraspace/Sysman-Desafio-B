# Matriz de pruebas MISSION_02_FOUNDATION

El código de una prueba no equivale a su aprobación. El estado ejecutado y los logs se registran en `evidence/foundation/<fecha Bogotá>/run-XX/` después de correr `npm run foundation:verify`.

| ID | Criterio verificable | Evidencia/comando |
|---|---|---|
| FOUNDATION-01 | TypeScript estricto no reporta errores | `npm run ci` → `tsc --noEmit` |
| FOUNDATION-02 | Vite produce build del frontend/Worker | `npm run ci` → `vite build` |
| FOUNDATION-03 | Worker Hono local responde `200`, JSON esperado y `no-store` | `npm run test:worker` |
| FOUNDATION-04 | Conexión a PostgreSQL local real responde `version()` | `npm run test:integration` |
| FOUNDATION-05 | `COMMIT` persiste inserción confirmada desde `app_runtime` | prueba DB y consulta persistida con conexión de administración local |
| FOUNDATION-06 | Error después de dos operaciones provoca `ROLLBACK` de la escritura | prueba DB y consulta persistida con conexión de administración local |
| FOUNDATION-07 | Dos sujetos JWT ven únicamente personas autorizadas por RLS; `user_metadata.role` no amplía acceso | prueba DB/RLS |
| FOUNDATION-08 | El mismo backend PostgreSQL se reutiliza y claims transaction-local desaparecen después de commit | pool de prueba de tamaño 1 y lecturas `current_setting`/`auth.uid()` |
| FOUNDATION-09 | `authenticated` no puede ejecutar `SET ROLE service_role`; login de aplicación no es superuser, dueño ni `BYPASSRLS` | prueba negativa y consulta de `pg_roles` |
| FOUNDATION-10 | REST/Data API no sirve datos; tampoco hay grant `SELECT` para `anon` | runtime iniciado sin PostgREST más consulta de privilegios |
| FOUNDATION-11 | Dos INSERT concurrentes con documento normalizado duplicado producen una sola fila y un `23505` | prueba de restricción UNIQUE real |
| FOUNDATION-12 | Storage local acepta carga/lectura autorizadas, niega identidad distinta y valida URL firmada temporal | API Storage real de la pila local |
| FOUNDATION-13 | Dos resets limpios reaplican migración y seed con las mismas cantidades y SHA-256 por tabla | `seed-first.json` y `seed-second.json` |
| FOUNDATION-14 | No se detectan claves, connection strings con password ni valores locales en el bundle | `npm run check:secrets` luego del build |

No se mide cobertura de líneas porque no es un criterio Foundation del desafío. Los resultados se clasifican aparte de cobertura funcional futura; esta suite de infraestructura no prueba flujos completos Citizen/Officer.

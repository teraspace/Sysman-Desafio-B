# Inspección de recursos previa al runtime

**Clasificación:** observación local tomada antes de iniciar el stack Supabase de Desafío B. No se usó información de base de datos de Desafío A ni se modificaron servicios.

| Recurso | Observado | Evidencia/comando |
|---|---|---|
| Sistema | macOS 27.2.1, arm64/Apple Silicon; 8 GiB RAM | `sw_vers`, `memory_pressure` |
| Memoria libre previa | 35% libre en la muestra de inspección | `memory_pressure` |
| Disco | 30 GiB disponibles en volumen de 228 GiB | `df -h /` |
| Node / npm | Node 26.11.1; npm 11.20.0 | `node --version`, `npm --version` |
| PostgreSQL instalado | cliente `psql` 14.24; servidor Homebrew 17.11 | `psql --version`; `psql -d postgres -Atqc 'select version()'` |
| PostgreSQL existente | listener localhost 5432; no se conectó a bases de usuario ni se usó para migraciones | `pg_isready -h 127.0.0.1 -p 5432` |
| Discovery Oracle | contenedor `sysman-oracle-discovery` saludable en perfil `sysman-lab`; 2.255 GiB / límite 2.5 GiB en muestra | `docker --context colima-sysman-lab ps`; `docker ... stats --no-stream` |
| Supabase CLI previo | no instalado globalmente | inspección inicial de `PATH` |

## Selección de prueba

La pila completa Supabase local recomienda al menos 7 GiB de RAM. Para conservar el runtime Discovery sin tocarlo, se eligió probar el runtime nativo experimental de Supabase para Apple Silicon con exclusiones de servicios. El entorno local B debe tener su propia raíz, puertos, PG/Auth/Storage y archivos ignorados; PostgREST se excluye y las migraciones no usan el PostgreSQL Homebrew. Esta elección conserva aislamiento técnico pero no elimina concurrencia de procesos; la memoria se vuelve a medir antes y después del runtime.

La consulta de `version()` se limitó a la conexión de mantenimiento local y no enumeró bases existentes. No se levantó una instancia PostgreSQL adicional fuera del stack de prueba. La instancia Oracle no se detuvo, cambió ni consultó durante esta inspección.

# Foundation técnica — MISSION_02

## Límites

**Autorizado:** cimientos reproducibles y pruebas deterministas con datos ficticios. La aplicación ofrece únicamente página mínima y `GET /api/health`. La base describe las entidades aprobadas y sus restricciones; no constituye un flujo municipal completo.

**No implementado aquí:** portal Citizen/Officer, transiciones de estado, webhook de pagos, conciliación, despacho Outbox, firma de contratos externos, PDF o despliegue. `outbox_events` y adaptadores de proveedor quedan como persistencia/puertos; no hay dispatcher.

## Componentes

- `src/worker`: Hono bajo el Worker y el mismo origen de los assets Vite.
- `src/client`: React + Tailwind CSS v4; `components.json` y el componente `Button` dejan listo el patrón de generación shadcn/ui.
- `src/security`: verificación JWKS asimétrica de JWT Supabase; se exige emisor, audiencia, sujeto UUID y rol de base `authenticated`. No usar `user_metadata` para permisos.
- `src/server/db`: fábrica `pg` compatible con conexión directa local o binding Hyperdrive y Unit of Work que comparte cliente dentro de `BEGIN/COMMIT/ROLLBACK`, fija claims con `set_config(..., true)` y ejecuta `SET LOCAL ROLE authenticated`.
- `supabase/migrations`: esquema, restricciones, índices, roles sin `BYPASSRLS`, RLS y Storage privado. El acceso normal al DB usa `app_runtime` sin DDL, con `NOINHERIT`, `NOBYPASSRLS` y membresía limitada a `authenticated`.
- `supabase/seed.sql`: conjunto determinista de filas sintéticas para cada agregado/tabla del modelo inicial, incluyendo excepción de segunda transacción.

## Aislamiento local

**Observado en `run-04`:** `npm run db:start` generó `supabase/config.toml` y `supabase/.env.local` con valores locales aleatorios, ignorados por Git y con permisos restrictivos. El archivo de entorno quedó dentro de `supabase/` para que Vite no lo cargara al Worker. Supabase identificó la pila por la raíz de este repo y le asignó PostgreSQL en `127.0.0.1:23512` y gateway en `127.0.0.1:26880`. Se excluyeron PostgREST/Data API, Realtime, Functions, Studio, correo, Analytics y pooler. Las migraciones y pruebas se conectaron a esta pila B; no a Cloud, al PostgreSQL Homebrew (`5432`) ni a Desafío A.

El runtime nativo y los comandos `supabase stack` son experimentales según Supabase. `supabase/.env.local` y `supabase/.temp/.env.local.stack` contienen credenciales necesarias para desarrollo local y no se incluyen en Git ni en logs de evidencia. El estado de una pila detenida se conserva; `db:stop` no destruye datos.

## Restauración y verificación

```sh
npm ci
npm run db:start
npm run db:reset
npm run db:env
npm run db:provision
npm run test:integration
npm run db:stop
```

`db:reset` afecta solo la base local de este repo y reaplica migraciones y seed relacional. `foundation:verify` repite reset/seed dos veces y compara huellas, ejecuta Unit/Vite/Worker, pruebas de Postgres/RLS/Storage y escaneo de secretos, conserva logs redactados en `evidence/foundation/`. En `run-04`, las filas y digests SHA-256 de las 23 tablas coincidieron entre los dos resets. Las pruebas dejan filas y blobs sintéticos locales; la eliminación de blobs de Storage no está verificada. `db:stop` detuvo esta pila y preservó su estado. Para borrar la pila, sus archivos o datos de prueba se requiere una decisión separada.

## Diferencias entre local y producción

- La prueba local utiliza PostgreSQL y Storage reales de Supabase local; no demuestra Hyperdrive remoto, conectividad TLS en Cloudflare, límites de Workers, JWT keys del proyecto productivo, disponibilidad, carga ni cuotas.
- No se probó un flujo de registro/inicio de sesión de Supabase Auth. El verificador backend se ejercitó con un servidor JWKS local de pruebas; Storage usó tokens sintéticos firmados con el secreto local.
- El `SUPABASE_JWT_SECRET` generado solo firma tokens de la prueba Storage local. El backend usa JWKS asimétrico; el código del verificador no acepta HS256.
- El rol Officer, el ámbito institucional y las decisiones jurídicas requieren un modelo de aprovisionamiento y validación humana antes de UAT; el seed sintético no los autoriza.
- La Data API local se excluye para el runtime elegido. UAT/prod deberán conservar el acceso restringido o demostrar que RLS/grants no permiten eludir Hono.
- La prueba Storage cubre política de carpeta por identidad, lectura cruzada denegada y URL temporal. No cubre antimalware, detección MIME real, retención, borrado legal ni inmutabilidad posradicación.

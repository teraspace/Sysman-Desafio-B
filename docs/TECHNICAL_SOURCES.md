# Fuentes técnicas oficiales

**Consultadas:** 2026-12-07. Para decisiones/plazos de precio se debe reconsultar antes de crear recursos. La consulta prueba que la documentación fue leída, no que un runtime se ejecutó.

## Cloudflare

- [Static Assets y routing Worker/SPAs](https://developers.cloudflare.com/workers/static-assets/) — assets en una versión Worker, fallback SPA, `run_worker_first` selectivo, API Worker bajo el mismo origen.
- [Billing y limits de Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) — assets gratis/ilimitados; las rutas que ejecutan Worker consumen cuota; `run_worker_first` en Free puede responder 429 al exceder.
- [Pricing Workers](https://developers.cloudflare.com/workers/platform/pricing/) — Free 100.000 requests/día, 10 ms CPU; Paid mínimo USD 5, 10 M requests/mes y 30 M ms CPU incluidas.
- [Pricing Hyperdrive](https://developers.cloudflare.com/hyperdrive/platform/pricing/) — incluido Free/Paid; 100.000 query/día Free, ilimitadas Paid, sin costo adicional en plan Paid.
- [Supabase con Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/) — usar conexión directa al DB; Hyperdrive se ocupa de pooling; crear usuario de privilegios menores al `postgres` del ejemplo.
- [Conectar PostgreSQL y drivers](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/) — Hyperdrive y drivers compatibles; `pg@8.16.3` mínimo recomendado por la guía consultada; node compatibility del Worker.
- [Pooling transaccional Hyperdrive](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/) — conexión asignada durante una transacción; soporte de BEGIN/COMMIT y transaction-level locks; no session-level advisory lock.
- [Hono en Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/more-web-frameworks/hono/) — Hono figura entre los frameworks soportados para Cloudflare Workers.

## Supabase/PostgREST

- [Database connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres) — directo/session/transaction pooler y limitaciones; elegir conexión directa para Hyperdrive.
- [Server `withPostgresClient`](https://supabase.com/docs/reference/server/middleware-withpostgresclient) — patrón de cliente directo: transacción breve, claims en `request.jwt.claims` y `SET LOCAL ROLE authenticated` para preservar RLS.
- [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) — habilitar policy, `auth.uid()` y deny-by-default si no hay policy.
- [Database functions/RPC](https://supabase.com/docs/guides/database/functions) — funciones Postgres expuestas por `rpc()`, y prácticas `SECURITY INVOKER` por defecto, `search_path` y grants para definer.
- [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api) — RLS en tablas/vistas expuestas, service key bypass, grants mínimos.
- [PostgREST transactions](https://docs.postgrest.org/en/v16/references/transactions.html) — transacción por request, commit si pasa, rollback ante error; `POST` RPC como read-write.
- [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) y [buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals) — RLS, private URLs, signed URL y límites de revocación/vida.
- [Pricing Supabase](https://supabase.com/pricing) — valores Free/Pro consultados en la fecha de corte, incluido crédito de compute y cuotas.
- [Billing y límites](https://supabase.com/docs/guides/platform/billing-on-supabase) — cuotas por organización y cobro por encima de cuota.

## Supabase local y verificación JWT — MISSION_02

**Consultadas:** 2026-12-07 para elegir el entorno y preparar Foundation. Las funciones del runtime nativo y `supabase stack` están en fase experimental; la documentación no prueba su ejecución en este equipo.

- [Local development](https://supabase.com/docs/guides/local-development) — CLI como dependencia de desarrollo, stack local y aislamiento en el host.
- [Docker and native runtimes](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes) — runtime nativo para Apple Silicon; servicios como procesos locales con datos separados; diferencias y limitaciones.
- [Running multiple local projects](https://supabase.com/docs/guides/local-development/running-multiple-local-projects) — identidad por raíz/branch/nombre, puertos dinámicos y exclusión de servicios. Comandos experimentales.
- [Supabase CLI reference](https://supabase.com/docs/reference/cli/global-flags) — `supabase start --exclude`; recomienda 7 GB para todos los servicios habilitados.
- [Supabase JWTs](https://supabase.com/docs/guides/auth/jwts) — JWKS para claves asimétricas y límites de la verificación de tokens firmados.
- [Supabase signing keys](https://supabase.com/docs/guides/auth/signing-keys) — diferencia entre claves legacy simétricas y claves asimétricas; JWKS publica las claves asimétricas.
- [Pruebas locales de Auth](https://supabase.com/docs/guides/auth/testing-auth-flows) — configuración y limitaciones del correo local/autoconfirmación.
- [Registro con supabase-js](https://supabase.com/docs/reference/javascript/auth-signup) — flujo cliente de alta en Supabase Auth.
- [Configuración local de Supabase](https://supabase.com/docs/guides/local-development/cli/config) — opciones locales de Auth, signup y correo.
- [Carga estándar de Storage](https://supabase.com/docs/guides/storage/uploads/standard-uploads) — subida y restricciones del bucket.
- [Crear URL firmada de carga](https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl) — emisión de URL temporal para upload.
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) — `auth.uid()`, `auth.jwt()`, metadatos editables y roles con `BYPASSRLS`.
- [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/reference/api/) — configuración del Worker a través del plugin Vite.
- [Vite getting started](https://vite.dev/guide/) — requisito vigente de Node para ejecutar Vite.
- [shadcn/ui Vite](https://ui.shadcn.com/docs/installation/vite) y [components.json](https://ui.shadcn.com/docs/components-json) — integración con Vite/Tailwind v4 y alias del generador.

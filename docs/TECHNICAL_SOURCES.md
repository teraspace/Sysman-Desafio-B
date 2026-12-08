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

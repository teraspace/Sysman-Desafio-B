# ADR-001 — Transacción y adaptador PostgreSQL

- **Estado:** propuesta para revisión en gate MISSION_01.
- **Fecha:** 2026-12-07.
- **Contexto:** Radicación debe guardar solicitud, folio, actuación, obligación y Outbox juntos. Revisión y pago también tienen efectos concurrentes que deben confirmarse como una unidad. El runtime planeado es Hono sobre Workers y las reglas deben permanecer en TypeScript.

## Decisión propuesta

Usar conexión directa a Supabase PostgreSQL mediante Cloudflare Hyperdrive y driver `pg` en un adaptador de infraestructura. Application ejecuta casos de uso en TypeScript y controla transacciones breves explícitas. En cada transacción, se propaga únicamente el JWT verificado (claims locales) y se establece el rol DB autorizado (`authenticated` o el rol técnico acotado). Constraints, RLS y updates condicionales son defensa final de integridad.

PostgREST Data API y `POST /rpc` se mantienen como alternativas, no se usan como una secuencia de requests para simular transacción. Una función SQL/RPC pequeña puede agregarse si implementa un invariante de persistencia y el tradeoff queda documentado.

## Alternativas

1. Varias llamadas independientes Supabase REST: rechazada para flujos multi tabla porque cada request tiene su propia transacción.
2. Una función `POST /rpc` por comando: viable y atómica; descartada como default para evitar trasladar el flujo de negocio de TypeScript a PL/pgSQL.
3. Hyperdrive + driver de Postgres: elegida para centralizar reglas en capa de aplicación y expresar explícitamente begin/commit/rollback.
4. Llamadas directas a DB desde browser: rechazadas; credenciales, RLS y flujo de negocio permanecen en backend.

## Consecuencias

- Ventajas: regla en código tipado y puro; ACID sobre varios cambios; adaptador reemplazable por otro driver/proveedor; la API REST del portal no depende del esquema público generado.
- Costos: credencial PostgreSQL de servidor, rol/claims configurados sin heredar privilegios, prueba RLS directa, un driver para Workers y atención a pooling transaccional.
- Riesgos: claims erróneos pueden abrir acceso; sesiones/locks de sesión no son portables; mantener tx abierta degrada uso del pool; caché de query no se usa para datos del usuario.
- Verificación previa a MISSION_02: crear role mínimo en entorno autorizado; test de `auth.uid()`, Citizen/Officer/no-auth, isolation entre dos usuarios, rollback y concurrencia; evaluar fallos de conexión y timeouts. Si no pasa, usar comando PostgREST RPC con `SECURITY INVOKER` y roles/grants estrechos.

## Base documental

Cloudflare documenta Hyperdrive directo con Supabase, drivers `pg`/Postgres.js, pooling por transacción y conexión adherida a la transacción. Supabase documenta el patrón directo de claims transaction-local + `SET LOCAL ROLE authenticated`. No hay benchmark ni compatibilidad en runtime observados.

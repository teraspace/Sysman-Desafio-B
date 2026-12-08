# MISSION_02_FOUNDATION

## Estado y autorización

**Cerrada experimentalmente el 2026-12-07.** Fue autorizada por el usuario mediante `docs/source/MISSION_02_APPROVAL_2026-12-07.txt`. No se simula aprobación de BA, Sysman ni alcaldía. Los resultados están en `docs/FOUNDATION_RESULTS.md`; la corrida completa es `evidence/foundation/2026-12-07/run-04/`.

## Objetivo y alcance

Crear la base técnica aislada del portal ficticio: React/Vite/TypeScript, Hono/Workers, migraciones PostgreSQL, Unit of Work, Auth/JWT/RLS, Storage privado, seed repetible, CI y pruebas FOUNDATION-01..14. El único endpoint funcional de aplicación es health check; la página solo confirma que el frontend carga.

## Decisiones de entrada

- Segundo pago externo diferente: excepción financiera separada; no segundo recaudo, invalidación del pago original, bloqueo automático ni devolución automática.
- Radicado local autoritativo en UAT; autoridad productiva pendiente con Sysman/alcaldía.
- Representación sintética; legitimidad y suficiencia documental requieren revisión humana; sin verificación jurídica externa.
- Adaptadores externos simulados; contratos reales pendientes.
- Stack aprobado: React/Vite/TypeScript, Tailwind/shadcn, Hono/Workers bajo mismo origen, Supabase PostgreSQL/Auth/Storage, Hyperdrive + `pg`, monolito hexagonal, Unit of Work y Outbox transaccional.

## Recursos y aislamiento

Inspeccionar versiones, memoria, disco y procesos antes del runtime. Usar solo una pila local nueva identificada con este repo; nunca conectar migraciones o pruebas a `../Sysman`, `SRC_OWNER`, `DISCOVERY_CATALOG`, al PostgreSQL Homebrew existente ni a servicios cloud. No detener servicios ajenos. La Data API directa queda excluida; el backend usa PostgreSQL y Storage conserva su API con políticas privadas. Registrar recursos observados y revalidar memoria antes de iniciar.

## Entregables

- Bootstrap, lockfile, lint/format/CI y configuración Workers/Vite.
- Migraciones con claves, restricciones, índices, grants y RLS del modelo inicial.
- Unit of Work con commit/rollback, conexión compartida, claims locales, rol limitado y consultas parametrizadas.
- Bucket privado y pruebas positivas/negativas de acceso.
- Fixtures ficticios y mecanismo de reset/recreación documentado.
- Evidencia reproducible de cada prueba; estados ejecutada, fallida, pendiente o bloqueada.
- Documentación de limitaciones y decisiones humanas pendientes.

## Pruebas obligatorias

FOUNDATION-01 TypeScript; 02 build Vite; 03 Worker Hono local; 04 conexión PostgreSQL real; 05 commit; 06 rollback; 07 aislamiento de dos identidades mediante RLS; 08 no fuga de claims en conexiones reutilizadas; 09 escalamiento de privilegios; 10 API directa protegida/no expuesta; 11 restricción única bajo concurrencia; 12 Storage privado; 13 migraciones y seed reproducibles; 14 secretos ausentes de repo y bundle. Cada prueba requiere resultado ejecutado y evidencia, no solo código.

## Exclusiones

No implementar recorridos Citizen/Officer, webhook de pagos completo, conciliación, Outbox dispatcher, PDF, recursos cloud ni despliegue. No iniciar MISSION_03 sin aprobación explícita.

## Gate de salida

MISSION_02 está cerrada con FOUNDATION-01..14 aprobadas en la corrida 04, evidencia preservada y cambios versionados. El cierre solo habilita revisión del siguiente gate; no se ejecuta MISSION_03 automáticamente. No iniciar MISSION_03 sin una autorización explícita posterior.

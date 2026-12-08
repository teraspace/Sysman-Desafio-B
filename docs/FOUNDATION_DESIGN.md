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

La configuración prevista para `npm run db:start` genera `supabase/config.toml` y `supabase/.env.local` con secretos aleatorios, ambos ignorados por Git y permisos locales restrictivos. El archivo de entorno está dentro de `supabase/` para que Vite no lo cargue como variables del Worker. El CLI debe crear una pila nativa Supabase identificada por la raíz de este repo/branch, con puertos propios. Se habilitarán PostgreSQL, Auth, Storage y gateway, excluyendo PostgREST/Data API, Realtime, Functions, Studio, correo, Analytics y pooler. La verificación de arranque y exclusiones queda pendiente de la ejecución MISSION_02. No apuntará a Cloud, al PostgreSQL Homebrew, ni a Desafío A.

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

`db:reset` afecta solo la base local de este repo y reaplica migraciones y seed. `foundation:verify` repite reset/seed dos veces y compara huellas, ejecuta Unit/Vite/Worker, pruebas de Postgres/RLS/Storage y escaneo de secretos, conserva logs redactados en `evidence/foundation/`. `db:stop` detiene solo esta pila y preserva su estado. Para borrar esa pila o sus archivos se requiere una decisión separada.

## Diferencias entre local y producción

- La prueba local utiliza PostgreSQL y Storage reales de Supabase local; no demuestra Hyperdrive remoto, conectividad TLS en Cloudflare, límites de Workers, JWT keys del proyecto productivo, disponibilidad, carga ni cuotas.
- El `SUPABASE_JWT_SECRET` generado solo firma tokens de la prueba Storage local. El backend usa JWKS asimétrico; el código del verificador no acepta HS256.
- El rol Officer, el ámbito institucional y las decisiones jurídicas requieren un modelo de aprovisionamiento y validación humana antes de UAT; el seed sintético no los autoriza.
- La Data API local se excluye para el runtime elegido. UAT/prod deberán conservar el acceso restringido o demostrar que RLS/grants no permiten eludir Hono.
- La prueba Storage cubre política de carpeta por identidad, lectura cruzada denegada y URL temporal. No cubre antimalware, detección MIME real, retención, borrado legal ni inmutabilidad posradicación.

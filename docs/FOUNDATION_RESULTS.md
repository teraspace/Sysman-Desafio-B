# Resultados experimentales — MISSION_02_FOUNDATION

**Fecha:** 2026-12-07 (America/Bogota)<br>
**Estado:** completada en el alcance experimental autorizado. MISSION_03 no está autorizada.<br>
**Aprobación de BA, Sysman o alcaldía:** no solicitada ni simulada.

## Alcance y decisiones funcionales de entrada

**Decisión explícita del usuario:** el segundo pago externo distinto se registra como excepción financiera independiente; no produce un segundo recaudo, no invalida el pago original, no bloquea automáticamente el trámite mientras siga satisfecha la obligación y no genera devolución automática. Se documentó en reglas, requisitos, recorrido, escenario BDD y seed.

**Decisión explícita del usuario:** el portal genera un folio local para UAT. La autoridad del folio oficial en producción sigue pendiente con Sysman y la alcaldía. La representación del seed es sintética y no tiene validación jurídica externa. Los adaptadores externos son ficticios porque no se entregaron contratos reales.

## Resultado observado

La ejecución completa es [run-04](../evidence/foundation/2026-12-07/run-04/run.json). CI, pruebas unitarias, pruebas de integración PostgreSQL/Storage, worker smoke, resets repetibles y escaneo final de secretos terminaron con código 0.

| Validación | Resultado observado | Evidencia |
|---|---|---|
| TypeScript estricto, Vite, ESLint y Prettier | PASS | [ci.log](../evidence/foundation/2026-12-07/run-04/ci.log) |
| Pruebas unitarias | PASS: 5 pruebas, 3 archivos | [ci.log](../evidence/foundation/2026-12-07/run-04/ci.log) |
| PostgreSQL, transacciones, rollback, RLS, sesión, privilegios y Data API | PASS: 7 criterios cubiertos en pruebas de DB | [integration-tests.log](../evidence/foundation/2026-12-07/run-04/integration-tests.log) |
| Unicidad concurrente | PASS: una escritura aceptada y la duplicada rechazada por `23505` | [integration-tests.log](../evidence/foundation/2026-12-07/run-04/integration-tests.log) |
| Storage privado | PASS: carga/lectura propia, lectura cruzada denegada y URL firmada temporal | [integration-tests.log](../evidence/foundation/2026-12-07/run-04/integration-tests.log) |
| Seed y migraciones | PASS: 2 resets limpios; 23 tablas con conteos y SHA-256 iguales | [seed-first.json](../evidence/foundation/2026-12-07/run-04/seed-first.json), [seed-second.json](../evidence/foundation/2026-12-07/run-04/seed-second.json) |
| Worker Hono local | PASS: health check HTTP 200, cuerpo esperado y `no-store` | [worker-smoke.log](../evidence/foundation/2026-12-07/run-04/worker-smoke.log) |
| Secretos en fuentes, logs y artefactos | PASS: escaneo final sin coincidencias | [secrets-final.log](../evidence/foundation/2026-12-07/run-04/secrets-final.log) |

El seed contiene solo fixtures sintéticos en las 23 tablas del esquema. Los dos fingerprints de run-04 son idénticos para cada tabla; ambos JSON conservan conteos y digests reproducibles.

## Recursos y aislamiento observados

- El host reportó macOS Apple Silicon y 8 GiB RAM. En run-04 la memoria libre fue 33% antes del arranque, 34% después, 32% antes de detener y 32% después; el límite preventivo configurado era 25%. Evidencia: los cuatro archivos `resource-*.log` de run-04.
- Se usó Supabase CLI nativo y experimental, dentro de la raíz de este repositorio. La pila asignó PostgreSQL local en `127.0.0.1:23512` y gateway local en `127.0.0.1:26880`; excluyó PostgREST/Data API, Realtime, Functions, Studio, correo, Analytics y pooler.
- Las migraciones y pruebas se ejecutaron contra esa pila aislada. No se usó el PostgreSQL Homebrew de `127.0.0.1:5432` ni se creó un proyecto cloud.
- El contenedor Oracle Discovery de Desafío A permaneció saludable y sin cambios. El repositorio A quedó limpio en `0633db9`; no se conectó a él desde B.
- `npm run db:stop` terminó correctamente después de las pruebas. Se conservó el stack y su almacenamiento; no se eliminaron volúmenes ni estado persistido.
- La suite creó personas/documentos y objetos PDF sintéticos para las pruebas concurrentes y Storage. Permanecen en la pila local detenida. `db:reset` restablece el seed relacional; la eliminación de blobs físicos de Storage no se probó y no se afirma como parte de la restauración. No se borraron objetos de prueba ni otros datos persistidos.

## Historial de corridas y discrepancias

Las corridas fallidas no se sustituyeron:

1. **run-01:** la migración rechazó `authorization` como alias SQL reservado. Se cambió por un alias no reservado y se conservó el log del error.
2. **run-02:** ejecución interrumpida después de los resets para ampliar la redacción de claves JSON del CLI. Los fingerprints se compararon posteriormente y coincidieron; integración no se ejecutó en esa corrida. Se conservaron su `run.json` y los logs saneados.
3. **run-03:** CI y seed pasaron; fallaron 2 de 9 pruebas de integración. FOUNDATION-11 usaba un documento ficticio de 41 caracteres ante un límite de 40. FOUNDATION-12 resolvía la URL firmada sin el prefijo local `/storage/v1`. Se acortó el fixture y se normalizó la ruta del gateway.
4. **run-04:** corrida final completa; CI, 9 pruebas de integración, Worker y escaneo final pasaron. Esta es la evidencia de aceptación experimental.

Al observar que el CLI incluye claves de prueba locales en su salida JSON, se interrumpió la corrida y se amplió el redactor para claves, JWT y URL de conexión. Las evidencias de las corridas anteriores se redactaron antes de agregarlas a Git; el escaneo final pasó. No se usaron credenciales reales ni servicios externos.

## Límites y validaciones pendientes

**No verificado en este laboratorio:** inicio de sesión/registro real en Supabase Auth, Hyperdrive remoto, claves JWT de producción, TLS y límites de Cloudflare Workers, conectividad/carga productiva, cuotas, despliegue o CI remoto. El Worker solo se probó localmente.

**Pendiente de validación humana antes de UAT/producción:** autoridad del folio oficial; suficiencia documental y legitimidad de representantes; gestión de altas/bajas de representación; contratos de Sysman, Tesorería, expediente y pasarela; responsables y autorizaciones para conciliar/compensar/devolver; retención y borrado documental. La aprobación funcional del usuario para el laboratorio no resuelve esas decisiones institucionales.

**Fuera de MISSION_02:** recorridos Citizen/Officer, webhook de pagos, conciliación, despacho Outbox, PDF, adaptadores reales, piloto Java, PostgreSQL externo y despliegue. Las pruebas de infraestructura no prueban la regla del segundo pago en un flujo ejecutable; solo queda especificada y representada en fixtures.

## Restauración reproducible

Con las dependencias ya instaladas localmente, `npm run db:start` inicia solo la pila de este repo, `npm run db:reset` reaplica migraciones y seed deterministas, `npm run db:env` prepara URLs locales y `npm run db:provision` habilita el rol de aplicación local. `npm run db:stop` detiene la pila y conserva sus datos. No ejecutar esos comandos apuntando a otra raíz o proyecto.

## Índice de entregables

- Autorización y decisiones: `docs/source/MISSION_02_APPROVAL_2026-12-07.txt`.
- Reglas funcionales actualizadas: `docs/BUSINESS_RULES.md`, `docs/REQUIREMENTS.md`, `docs/USER_JOURNEYS.md` y `features/payment_confirmation.feature`.
- Diseño y matriz: `docs/FOUNDATION_DESIGN.md`, `docs/FOUNDATION_TEST_MATRIX.md`.
- Esquema y fixtures: `supabase/migrations/202612070001_foundation.sql`, `supabase/seed.sql`.
- Código de autenticación y transacciones: `src/security/`, `src/server/db/`.
- Logs y conteos: `evidence/foundation/2026-12-07/run-01/` a `run-04/`; corrida completa `run-04/`.

# Trazabilidad funcional y arquitectónica

Los requisitos se aprobaron explícitamente por el usuario el 2026-12-07; las autorizaciones técnicas se preservan en docs/source. Ninguna autorización equivale a aprobación de BA, Sysman ni alcaldía. MISSION_01 no produjo evidencia runtime; MISSION_02–05 tienen resultados experimentales posteriores.

**Actualización MISSION_06 al 2026-12-08:** MISSION_03_CITIZEN, MISSION_04_OFFICER y MISSION_05_INTEGRATIONS terminaron experimentalmente sobre la pila local B. Para la entrega se creó un proyecto Supabase UAT aislado, se aplicaron 17 migraciones y el seed sintético, y se publicó el Worker con assets Vite y binding Hyperdrive. El smoke remoto dirigido pasó 21/21 e incluye los flujos y la denegación entre ciudadanos: [evidencia remota](../evidence/uat/2026-12-08/remote-smoke.json). El [snapshot de Supabase](../evidence/uat/2026-12-08/supabase-predeploy.json) conserva conteos y estado **anterior** al Worker. M5 y UAT implementan adaptadores simulados, no integraciones productivas; BA no ha aprobado decisiones funcionales.

| Requisito                | Regla                      | Historia      | Escenario(s)                                 | Componente propuesto                       | Estado / evidencia                                                                                    |
| ------------------------ | -------------------------- | ------------- | -------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| REQ-IAM-001..006         | BR-IAM-01..04              | US-CIT-01     | `citizen_identity`, `security_access`        | Identity/Authorization + Supabase Auth/RLS | M3/M4: identidades sintéticas; Officer role/scope probado localmente; no es auditoría completa        |
| REQ-PROP-001..008        | BR-PROP-01..05             | US-CIT-02..04 | `property_search`, `officer_workflow`        | Property + Filing + officer checklist      | Decisión funcional aprobada; sin catálogo real                                                        |
| REQ-CASE-001..009        | BR-CASE-01..04             | US-CIT-04..07 | `filing_submission`, `municipal_integration` | Filing + Persistence RPC + Outbox          | M3: radicación local PASS; M4: resultado propio; M5: despacho al simulador municipal PASS        |
| REQ-OFF-001..008         | BR-CASE-05..08, BR-TIME-01 | US-OFF-01..04 | `officer_workflow`, `security_access`        | Review + append-only actions               | M4: OFFICER-01..24 PASS en PostgreSQL; E2E PASS; sin aceptación BA                                    |
| REQ-PAY-001..007         | BR-PAY-01..06              | US-PAY-01..02 | `payment_confirmation`                       | Payment + narrow atomic boundary            | M5 PAY-01..22 PASS local; webhook y sandbox ficticios; reglas financieras externas pendientes         |
| REQ-INT-001..004         | BR-INT-01..02              | US-INT-01     | `municipal_integration`                      | Ports/adapters + transactional Outbox      | M5 INT-01..14 PASS con simuladores; contrato y autoridad productiva pendientes                         |
| REQ-SEC-001..002         | BR-FILE-02, BR-IAM-*       | US-CIT-06     | `security_access`, `filing_submission`       | Hono AuthZ + RLS + private Storage         | M3/M4 local PASS; UAT 21/21 y otro ciudadano recibe 404; falta auditoría de seguridad integral       |
| QUAL-001..002            | BR-PAY-03, BR-CASE-08      | Todas P0      | features P0                                  | Vitest/Postgres/Playwright                 | M5: 5 unitarias, 57 integración (24 M5 + 24 Officer + 9 Foundation), 2 E2E PASS; línea/carga no medidas |
| TECH-001 / CLOUD-001     | —                          | —             | —                                            | Workers/Supabase                           | Worker/Hyperdrive UAT publicados; smoke remoto 21/21 PASS; no implica SLA, seguridad integral ni runtime productivo |
| SIM-REPORTED             | BR-PROP-02                 | US-CIT-02     | `property_search`                            | fake catalog                               | Reportado por prompt; capturas no inspeccionadas                                                      |
| ASM y decisiones humanas | —                          | —             | N/A                                          | Gate MISSION_02/UAT/prod                   | `docs/ASSUMPTIONS.md`; no BA simulado                                                                 |

## Resultados MISSION_04 por escenarios

| Escenarios     | Regla / comportamiento                                                                | Resultado         | Evidencia principal                                                               |
| -------------- | ------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------- |
| OFFICER-01..03 | Acceso, rol y denegación de acciones al Citizen                                       | PASS              | `tests/integration/officer.test.ts`; `evidence/officer/2026-12-08/api-tests.json` |
| OFFICER-04..07 | Borradores ocultos, ámbito, búsqueda/paginación, detalle sin mutación y anexo privado | PASS              | Integración Officer y capturas E2E 03–06                                          |
| OFFICER-08..11 | Pago aplicado, discrepancias y segundo `transaction_id`                               | PASS con fixtures | OFFICER-08..11; no implementa pasarela                                            |
| OFFICER-12..16 | Checklist, predio manual, aprobación/rechazo, actor, fechas y motivo                  | PASS              | OFFICER-12..16; PDFs sintéticos A4                                                |
| OFFICER-17..21 | Transiciones terminales, concurrencia, rollback e idempotencia de efectos             | PASS              | OFFICER-17..21; filas PostgreSQL                                                  |
| OFFICER-22..24 | Seguimiento propio, IDOR de resultado/anexo y barrera de persistencia                 | PASS              | OFFICER-22..24 y Citizen E2E                                                      |

La cobertura de líneas no se midió. El conteo de escenarios/aserciones no se expresa como porcentaje de líneas ni como aprobación funcional de BA.

## Resultados MISSION_05 por reglas y aserciones

| IDs | Regla / comportamiento comprobado | Resultado | Evidencia |
|---|---|---|---|
| PAY-01..06 | Dueño de obligación, pago sandbox, firma HMAC, raw body y esquema | PASS | tests/integration/mission05.test.ts; payment-tests-standalone.json |
| PAY-07..10 | Repetición y concurrencia, un evento/tx aplicado, eventos distintos y discrepancia sin sobreescritura | PASS; diez entregas concurrentes, un evento, una transacción, COP 50.000 aplicados, una notificación y un Outbox | idempotency-readonly.json y SQL; PAY-08 |
| PAY-11..16 | Referencia no reconocida, parcial/sobrepago, moneda, segundo pago y carrera por obligación | PASS | payment-tests.json |
| PAY-17..19 | Rollback/reintento y unidad de consistencia financiera | PASS | tests/integration/mission05.test.ts; PAY-17..19 |
| PAY-20..22 | Barrera de revisión, revisión con pago y caída de Tesorería | PASS | tests/integration/mission05.test.ts; PAY-20..22 |
| INT-01..06 | Expediente, idempotencia, secuencia, caída/reintento y no regresión de estado | PASS | tests/integration/mission05.test.ts; INT-01..06 |
| INT-07..14 | Tesorería idempotente, outage, reclamo concurrente, crash/recovery, dead letter y acceso CLI | PASS | tests/integration/mission05.test.ts; INT-07..14 |
| E2E | Citizen → pago → expediente/Tesorería simulado → Officer → aprobación o rechazo → constancia | PASS, 2 recorridos | evidence/integrations/2026-12-08/e2e-attempt-index.json y dos e2e-result.json |

**Cobertura de líneas:** no medida. **Cobertura de reglas:** las filas anteriores relacionan los IDs de aceptación cubiertos; la suficiencia funcional requiere BA. **Cobertura por aserciones:** cada ID tiene un resultado PASS en la evidencia y comprobaciones sobre hechos PostgreSQL/adaptadores; no se traduce a porcentaje de líneas o reglas.

## Trazabilidad del diseño MISSION_01

| Decisión/deliverable                          | Documento / evidencia                                             | Clasificación                                 |
| --------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| Monolito modular hexagonal, estados y límites | `docs/ARCHITECTURE.md`                                            | Propuesta                                     |
| ER y snapshots                                | `docs/DOMAIN_MODEL.md`                                            | Propuesta conceptual, no DDL                  |
| REST/OpenAPI                                  | `openapi.yaml`, `docs/INTEGRATIONS.md`                            | Contrato propuesto, no API desplegada         |
| REST/RPC/Hyperdrive                           | `docs/adr/ADR-001-transaction-boundary.md`, fuentes oficiales     | Compatibilidad consultada; no runtime probado |
| Mismo origen Vite/Hono                        | `docs/adr/ADR-002-same-origin.md`                                 | Publicación UAT observada; smoke en remote-smoke.json |
| RLS, roles y archivos                         | `docs/SECURITY.md`, `docs/adr/ADR-003-authorization-and-files.md` | Diseño; requiere pruebas de seguridad         |
| Costos/cuotas UAT                             | `docs/OPERATIONS.md`, `docs/TECHNICAL_SOURCES.md`                 | Cotización pública consultada el 2026-12-07   |

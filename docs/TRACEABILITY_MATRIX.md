# Trazabilidad funcional y arquitectónica

Los requisitos se aprobaron explícitamente por el usuario el 2026-12-07; la autorización técnica de MISSION_04 se preserva en `docs/source/MISSION_04_APPROVAL_2026-12-08.txt`. Ninguna de estas autorizaciones equivale a aprobación de BA, Sysman ni alcaldía. MISSION_01 no produjo evidencia runtime; MISSION_02–04 sí tienen resultados experimentales posteriores.

**Actualización al 2026-12-08:** MISSION_03_CITIZEN y MISSION_04_OFFICER terminaron experimentalmente sobre la pila local B. Véanse las aserciones, límites y evidencias en `docs/MISSION_03_RESULTS.md` y `docs/MISSION_04_RESULTS.md`. Integraciones de pago y municipales continúan pendientes de MISSION_05.

| Requisito                | Regla                      | Historia      | Escenario(s)                                 | Componente propuesto                       | Estado / evidencia                                                                                    |
| ------------------------ | -------------------------- | ------------- | -------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| REQ-IAM-001..006         | BR-IAM-01..04              | US-CIT-01     | `citizen_identity`, `security_access`        | Identity/Authorization + Supabase Auth/RLS | M3/M4: identidades sintéticas; Officer role/scope probado localmente; no es auditoría completa        |
| REQ-PROP-001..008        | BR-PROP-01..05             | US-CIT-02..04 | `property_search`, `officer_workflow`        | Property + Filing + officer checklist      | Decisión funcional aprobada; sin catálogo real                                                        |
| REQ-CASE-001..009        | BR-CASE-01..04             | US-CIT-04..07 | `filing_submission`, `municipal_integration` | Filing + Persistence RPC + Outbox          | M3: radicación local PASS; M4: consulta de resultado propio PASS. Despacho municipal pendiente        |
| REQ-OFF-001..008         | BR-CASE-05..08, BR-TIME-01 | US-OFF-01..04 | `officer_workflow`, `security_access`        | Review + append-only actions               | M4: OFFICER-01..24 PASS en PostgreSQL; E2E PASS; sin aceptación BA                                    |
| REQ-PAY-001..007         | BR-PAY-01..06              | US-PAY-01..02 | `payment_confirmation`                       | Payment + narrow atomic RPC                | M4 probó precondiciones de pago/discrepancia con fixtures; gateway, webhook y conciliación pendientes |
| REQ-INT-001..004         | BR-INT-01..02              | US-INT-01     | `municipal_integration`                      | Ports/adapters + transactional Outbox      | Expediente eventual; autoridad productiva pendiente                                                   |
| REQ-SEC-001..002         | BR-FILE-02, BR-IAM-*       | US-CIT-06     | `security_access`, `filing_submission`       | Hono AuthZ + RLS + private Storage         | M3/M4: rutas, ámbito, anexo privado e IDOR probados localmente; falta auditoría/UAT                   |
| QUAL-001..002            | BR-PAY-03, BR-CASE-08      | Todas P0      | features P0                                  | Vitest/Postgres/Playwright                 | M4: 5 unitarias, 33 integración (24 Officer + 9 Foundation) y 1 E2E PASS; línea/carga no medidas      |
| TECH-001 / CLOUD-001     | —                          | —             | —                                            | Workers/Supabase                           | Build local PASS; sin recursos cloud, despliegue ni runtime productivo                                |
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

## Trazabilidad del diseño MISSION_01

| Decisión/deliverable                          | Documento / evidencia                                             | Clasificación                                 |
| --------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| Monolito modular hexagonal, estados y límites | `docs/ARCHITECTURE.md`                                            | Propuesta                                     |
| ER y snapshots                                | `docs/DOMAIN_MODEL.md`                                            | Propuesta conceptual, no DDL                  |
| REST/OpenAPI                                  | `openapi.yaml`, `docs/INTEGRATIONS.md`                            | Contrato propuesto, no API desplegada         |
| REST/RPC/Hyperdrive                           | `docs/adr/ADR-001-transaction-boundary.md`, fuentes oficiales     | Compatibilidad consultada; no runtime probado |
| Mismo origen Vite/Hono                        | `docs/adr/ADR-002-same-origin.md`                                 | Cloudflare documenta la capacidad; sin deploy |
| RLS, roles y archivos                         | `docs/SECURITY.md`, `docs/adr/ADR-003-authorization-and-files.md` | Diseño; requiere pruebas de seguridad         |
| Costos/cuotas UAT                             | `docs/OPERATIONS.md`, `docs/TECHNICAL_SOURCES.md`                 | Cotización pública consultada el 2026-12-07   |

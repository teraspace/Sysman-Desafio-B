# Trazabilidad funcional y arquitectónica

Los requisitos se aprobaron explícitamente por el usuario el 2026-12-07; esto no es una aprobación de BA, Sysman ni alcaldía. Features son escenarios Gherkin documentales; MISSION_01 no ejecutó pruebas ni produjo evidencia de runtime.

**Actualización de estado:** la cobertura experimental del recorrido MISSION_03_CITIZEN se ejecutó después; no se deben leer los estados de la tabla siguiente como resultados de esa misión. Véase la matriz de reglas/aserciones y los resultados en `docs/MISSION_03_RESULTS.md`. Funciones Officer, pagos e integraciones continúan pendientes.

| Requisito                | Regla                      | Historia      | Escenario(s)                                 | Componente propuesto                       | Estado / evidencia                                       |
| ------------------------ | -------------------------- | ------------- | -------------------------------------------- | ------------------------------------------ | -------------------------------------------------------- |
| REQ-IAM-001..006         | BR-IAM-01..04              | US-CIT-01     | `citizen_identity`, `security_access`        | Identity/Authorization + Supabase Auth/RLS | Especificado; vínculos sintéticos; no probado            |
| REQ-PROP-001..008        | BR-PROP-01..05             | US-CIT-02..04 | `property_search`, `officer_workflow`        | Property + Filing + officer checklist      | Decisión funcional aprobada; sin catálogo real           |
| REQ-CASE-001..009        | BR-CASE-01..04             | US-CIT-04..07 | `filing_submission`, `municipal_integration` | Filing + Persistence RPC + Outbox          | Diseño transaccional; no implementado                    |
| REQ-OFF-001..008         | BR-CASE-05..08, BR-TIME-01 | US-OFF-01..04 | `officer_workflow`, `security_access`        | Review + append-only actions               | M4 autorizada; OFFICER-01..24 especificados en Gherkin, implementación y pruebas pendientes |
| REQ-PAY-001..007         | BR-PAY-01..06              | US-PAY-01..02 | `payment_confirmation`                       | Payment + narrow atomic RPC                | Distinción de duplicados aprobada; no ejecutado          |
| REQ-INT-001..004         | BR-INT-01..02              | US-INT-01     | `municipal_integration`                      | Ports/adapters + transactional Outbox      | Expediente eventual; autoridad productiva pendiente      |
| REQ-SEC-001..002         | BR-FILE-02, BR-IAM-*       | US-CIT-06     | `security_access`, `filing_submission`       | Hono AuthZ + RLS + private Storage         | Estrategia propuesta; requiere security tests M6         |
| QUAL-001..002            | BR-PAY-03, BR-CASE-08      | Todas P0      | features P0                                  | Vitest/Postgres/Playwright planned         | Sin pruebas ejecutadas                                   |
| TECH-001 / CLOUD-001     | —                          | —             | —                                            | Workers/Supabase                           | Compatibilidad documental; sin recursos/integración live |
| SIM-REPORTED             | BR-PROP-02                 | US-CIT-02     | `property_search`                            | fake catalog                               | Reportado por prompt; capturas no inspeccionadas         |
| ASM y decisiones humanas | —                          | —             | N/A                                          | Gate MISSION_02/UAT/prod                   | `docs/ASSUMPTIONS.md`; no BA simulado                    |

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

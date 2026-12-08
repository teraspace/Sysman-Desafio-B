# Plan incremental posterior a MISSION_01

**Estado actual:** MISSION_02_FOUNDATION y MISSION_03_CITIZEN se cerraron experimentalmente con autorizaciones específicas; resultados en `docs/FOUNDATION_RESULTS.md` y `docs/MISSION_03_RESULTS.md`. MISSION_04_OFFICER y etapas posteriores siguen sin autorización. La tabla conserva el orden de trabajo propuesto; no es autorización ni calendario.

| Misión                  | Entrega futura                                                               | Evidencia de salida                                  | Gate                                                                             |
| ----------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| MISSION_02_FOUNDATION   | app Hono/Workers + Vite, migraciones, Auth/RLS, roles mínimo, fixtures/reset | lockfile, local smoke, DB/RLS tests y seed repetible | autorización MISSION_02 y revisión técnica/seguridad                             |
| MISSION_03_CITIZEN      | identidad, predio/declaración, wizard, archivos y radicación                 | E2E submit, folio único, snapshot/outbox atómicos    | aceptación UX y persistencia                                                     |
| MISSION_04_OFFICER      | bandeja, checklist, revisión, aprobación/rechazo                             | tests de ámbito, checklist, timestamps y carreras    | reglas funcionales de revisión confirmadas                                       |
| MISSION_05_INTEGRATIONS | gateway fake, webhook exacto/idempotente, Tesorería/expediente fake, Outbox  | evidencia DB concurrente y reintentos                | contratos reales no necesarios para fake; para conectar proveedor, gate separado |
| MISSION_06_QUALITY      | cobertura funcional/técnica, seguridad, concurrencia, Playwright             | reporte ligado a commit/dataset/comandos             | QA y seguridad revisan riesgos                                                   |
| MISSION_07_UAT          | instancia ficticia, datos demo y guía                                        | link/health y recorridos visibles, restore probado   | autorización cloud específica y presupuesto                                      |
| MISSION_08_HANDOFF      | índice de evidencias, límites, runbook y propuesta empresarial               | documentación final                                  | aceptación del usuario; no implica producción                                    |

Para futuro piloto empresarial: aprobar requisitos con responsable funcional municipal, obtener contrato/integraciones, decidir SLO, región y privacidad, threat model, costos, observabilidad, backup/restore y rollback. El prototipo y sus tests no dan autorización productiva.

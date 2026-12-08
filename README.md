# Desafío B — Portal municipal de trámites y pagos

Prototipo ficticio para radicar y resolver permisos simulados de modificación de predio en Mosquera. No es trámite oficial ni licencia válida.

## Separación
Repo independiente Sysman-Desafio-B; ../Sysman es el repo A y permanece intacto. No se copiaron recursos destructivamente.

## Estado
MISSION_00 recibió aprobación funcional explícita del usuario el 2026-12-07, sujeta a siete decisiones incorporadas en requisitos, reglas, modelo, recorridos y escenarios. Esto no representa aprobación de BA, Sysman ni de la alcaldía. MISSION_01 fue autorizada y se completa como diseño documental; MISSION_02 no está autorizada. No se instalaron dependencias, no se implementó la aplicación, no se creó base de datos/recursos cloud y no se desplegó. Features Gherkin son documentación, no pruebas ejecutadas.

## Documentación
Fuentes: [prompt del desafío](docs/source/CHALLENGE_B_PROMPT.txt) y [aprobación de MISSION_00](docs/source/MISSION_00_APPROVAL_2026-12-07.txt). Entregables MISSION_01: [arquitectura](docs/ARCHITECTURE.md), [modelo ER](docs/DOMAIN_MODEL.md), [integraciones](docs/INTEGRATIONS.md), [pagos y conciliación](docs/PAYMENT_RECONCILIATION.md), [seguridad](docs/SECURITY.md), [operación y costos](docs/OPERATIONS.md), [plan incremental](docs/EXECUTION_PLAN.md), [fuentes oficiales](docs/TECHNICAL_SOURCES.md), [trazabilidad](docs/TRACEABILITY_MATRIX.md), [ADRs](docs/adr/README.md) y [OpenAPI propuesto](openapi.yaml). La salida se detiene en el gate de MISSION_01; MISSION_02_FOUNDATION requiere autorización explícita.

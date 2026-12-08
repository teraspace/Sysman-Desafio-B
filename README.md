# Desafío B — Portal municipal de trámites y pagos

Prototipo ficticio para radicar y resolver permisos simulados de modificación de predio en Mosquera. No es trámite oficial ni licencia válida.

## Separación
Repo independiente Sysman-Desafio-B; ../Sysman es el repo A y permanece intacto. No se copiaron recursos destructivamente.

## Estado
MISSION_00 y MISSION_01_ARCHITECTURE fueron aprobadas por el usuario. MISSION_02_FOUNDATION fue ejecutada y cerrada experimentalmente el 2026-12-07 conforme a la [aprobación](docs/source/MISSION_02_APPROVAL_2026-12-07.txt). Pasaron CI, las pruebas de PostgreSQL/Storage, la repetibilidad del seed y el Worker local. El resultado no representa aprobación de BA, Sysman ni alcaldía. No se implementaron flujos Citizen/Officer ni despliegue. MISSION_03 no está autorizada; la pila Supabase local fue detenida y los datos de laboratorio se conservaron.

## Documentación
Fuentes: [prompt del desafío](docs/source/CHALLENGE_B_PROMPT.txt), [aprobación MISSION_00](docs/source/MISSION_00_APPROVAL_2026-12-07.txt) y [aprobación MISSION_02](docs/source/MISSION_02_APPROVAL_2026-12-07.txt). Diseño MISSION_01: [arquitectura](docs/ARCHITECTURE.md), [modelo ER](docs/DOMAIN_MODEL.md), [seguridad](docs/SECURITY.md), [fuentes oficiales](docs/TECHNICAL_SOURCES.md) y [trazabilidad](docs/TRACEABILITY_MATRIX.md). Resultados y limitaciones: [informe Foundation](docs/FOUNDATION_RESULTS.md), [diseño técnico](docs/FOUNDATION_DESIGN.md) y [matriz de pruebas](docs/FOUNDATION_TEST_MATRIX.md). Las evidencias detalladas están en `evidence/foundation/2026-12-07/`.

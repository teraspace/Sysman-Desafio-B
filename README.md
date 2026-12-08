# Desafío B — Portal municipal de trámites y pagos

Prototipo ficticio para radicar y consultar solicitudes simuladas de modificación de predio en Mosquera. No es un trámite oficial ni genera una licencia válida.

## Estado

MISSION_00 y MISSION_01 fueron aprobadas funcionalmente por el usuario. MISSION_02_FOUNDATION y MISSION_03_CITIZEN se ejecutaron y cerraron experimentalmente dentro de sus autorizaciones. MISSION_03 implementa el recorrido de ciudadano; no representa aprobación de BA, Sysman ni alcaldía.

La pila nativa Supabase de Challenge B está activa en `127.0.0.1:23512` y conserva sus datos ficticios y evidencias. No se ejecutó `db:reset`. MISSION_04_OFFICER y las misiones posteriores no están autorizadas. No se inició piloto Java, PostgreSQL externo ni despliegue. El trabajo de este repositorio no se conectó a Challenge A.

Resultados, cobertura por aserciones, límites, decisiones humanas pendientes e índice de evidencias: [MISSION_03_RESULTS.md](docs/MISSION_03_RESULTS.md). La implementación y las migraciones están versionadas en el commit `62ff259`.

## Documentación

Fuentes: [prompt del desafío](docs/source/CHALLENGE_B_PROMPT.txt), [aprobación MISSION_00](docs/source/MISSION_00_APPROVAL_2026-12-07.txt), [aprobación MISSION_02](docs/source/MISSION_02_APPROVAL_2026-12-07.txt) y [autorización MISSION_03](docs/source/MISSION_03_APPROVAL_2026-12-07.txt). Diseño: [arquitectura](docs/ARCHITECTURE.md), [modelo de dominio](docs/DOMAIN_MODEL.md), [reglas de negocio](docs/BUSINESS_RULES.md), [seguridad](docs/SECURITY.md) y [trazabilidad](docs/TRACEABILITY_MATRIX.md). MISSION_02: [Foundation results](docs/FOUNDATION_RESULTS.md). MISSION_03: [plan](docs/MISSION_03_EXECUTION_PLAN.md), [misión](missions/MISSION_03_CITIZEN.md) y [resultados/evidencias](docs/MISSION_03_RESULTS.md).

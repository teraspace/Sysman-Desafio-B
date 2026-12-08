# Desafío B — Portal municipal de trámites y pagos

Prototipo ficticio para radicar y consultar solicitudes simuladas de modificación de predio en Mosquera. No es un trámite oficial ni genera una licencia válida.

## Estado

MISSION_00 y MISSION_01 fueron aprobadas funcionalmente por el usuario. MISSION_02_FOUNDATION, MISSION_03_CITIZEN y MISSION_04_OFFICER se ejecutaron y cerraron experimentalmente dentro de sus autorizaciones. MISSION_04 implementa el backoffice local, las transiciones administrativas y el seguimiento Citizen; sus resultados no son aprobación de BA, Sysman ni alcaldía. MISSION_05_INTEGRATIONS requiere autorización explícita.

La pila nativa Supabase de Challenge B está activa en `127.0.0.1:23512` y conserva sus datos ficticios y evidencias. No se ejecutó `db:reset` ni se retiraron fixtures/objetos existentes. El inventario distingue 23 tablas de Foundation, 4 añadidas por Citizen (27) y 2 de Officer (29); el checkpoint Citizen de 19 tablas cuenta solo su subconjunto relevante. No se inició piloto Java, PostgreSQL externo, integraciones reales ni despliegue. El trabajo de este repositorio no se conectó a Challenge A.

Resultados, límites, decisiones humanas pendientes e índice de evidencias: [MISSION_03_RESULTS.md](docs/MISSION_03_RESULTS.md) y [MISSION_04_RESULTS.md](docs/MISSION_04_RESULTS.md). M4 pasó 24/24 escenarios Officer, 9/9 regresiones Foundation, 5/5 pruebas unitarias y un recorrido Playwright con aprobación, rechazo, PDFs de demostración y seguimiento Citizen. No se midió cobertura de líneas ni se simuló la aceptación del BA. La implementación M3 y sus migraciones están versionadas en el commit `62ff259`.

## Documentación

Fuentes: [prompt del desafío](docs/source/CHALLENGE_B_PROMPT.txt), [aprobaciones MISSION_00](docs/source/MISSION_00_APPROVAL_2026-12-07.txt), [MISSION_02](docs/source/MISSION_02_APPROVAL_2026-12-07.txt), [MISSION_03](docs/source/MISSION_03_APPROVAL_2026-12-07.txt) y [MISSION_04](docs/source/MISSION_04_APPROVAL_2026-12-08.txt). Diseño: [arquitectura](docs/ARCHITECTURE.md), [modelo de dominio](docs/DOMAIN_MODEL.md), [reglas de negocio](docs/BUSINESS_RULES.md), [seguridad](docs/SECURITY.md), [OpenAPI](openapi.yaml) y [trazabilidad](docs/TRACEABILITY_MATRIX.md). MISSION_02: [Foundation results](docs/FOUNDATION_RESULTS.md). MISSION_03: [plan](docs/MISSION_03_EXECUTION_PLAN.md), [misión](missions/MISSION_03_CITIZEN.md) y [resultados/evidencias](docs/MISSION_03_RESULTS.md). MISSION_04: [plan](docs/MISSION_04_EXECUTION_PLAN.md), [misión](missions/MISSION_04_OFFICER.md) y [resultados/evidencias](docs/MISSION_04_RESULTS.md).

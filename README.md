# Desafío B — Portal municipal de trámites y pagos

Prototipo ficticio para radicar y consultar solicitudes simuladas de modificación de predio en Mosquera. No es un trámite oficial ni genera una licencia válida.

## Estado y alcance

Prototipo ficticio para evaluar la radicación y resolución de una solicitud de modificación de predio en Mosquera. No es un trámite oficial, no otorga una licencia válida y no constituye una modernización completa del ERP.

MISSION_00 y MISSION_01 recibieron aprobación funcional del usuario. MISSION_02_FOUNDATION a MISSION_05_INTEGRATIONS se completaron experimentalmente bajo sus autorizaciones. La trazabilidad de MISSION_00..05 y las validaciones humanas pendientes permanecen en [TRACEABILITY_MATRIX.md](docs/TRACEABILITY_MATRIX.md) y en los resultados de cada misión. No se simula aprobación de BA, Sysman ni alcaldía.

**UAT observado al 2026-12-08:** proyecto Supabase Free aislado (`sysman-desafio-b-uat`, `sa-east-1`), 17 migraciones y seed sintético aplicados; Cloudflare Worker publicado con assets Vite y conectado por Hyperdrive. Smoke remoto 21/21 PASS: portal, salud, Auth ciudadano/funcionario, lectura y escritura PostgreSQL, anexo privado, radicación, pago simulado, revisión/aprobación técnica, resolución y autorización entre usuarios. URL verificada: [sysman-desafio-b-uat.carlos-patino.workers.dev](https://sysman-desafio-b-uat.carlos-patino.workers.dev). La aprobación en UAT usa una identidad y datos ficticios; no es una decisión municipal. No se modificó Challenge A ni se publicaron repositorios.

La pila local Supabase de Challenge B continúa en `127.0.0.1:23512` con datos ficticios y evidencias. No se ejecutó `db:reset` ni se borraron evidencias. El checkpoint M5 conserva 29 tablas públicas y la seed M2; registra fixtures/backfills añadidos y 13 objetos Storage adicionales, por lo que no declara igualdad global. No se inició Java ni PostgreSQL externo. Los archivos locales ignorados (`.dev.vars`, `supabase/config.toml` y configuración de la pila) no forman parte del commit.

## Ejecución local

Requiere Node.js `>=26.11.1` y npm `>=11.20.0`. En una instalación local limpia:

```sh
npm ci
npm run db:start
npm run db:env
npm run db:provision
npm run dev
```

La aplicación local escucha en `http://127.0.0.1:5173`. Usa solo datos ficticios. Los comandos de base preparan la pila aislada local del repositorio; `db:reset` es destructivo y no se requiere para iniciar el portal. No copies `.dev.vars`, contraseñas ni datos de UAT al repositorio.

## Evaluación y estado UAT

La [guía UAT](docs/UAT_GUIDE.md) describe los recorridos, credenciales locales protegidas y límites. La evidencia HTTP remota sin secretos está en [remote-smoke.json](evidence/uat/2026-12-08/remote-smoke.json). Credenciales de demostración: archivo local con permisos `0600` fuera del repositorio; véase la ruta en la guía, no se incorporan al commit.

La consolidación de calidad está en [MISSION_06_RESULTS.md](docs/MISSION_06_RESULTS.md); el resumen ejecutivo, arquitectura, costos y plan empresarial están en [FINAL_HANDOFF.md](docs/FINAL_HANDOFF.md). Resultados experimentales detallados: [MISSION_03_RESULTS.md](docs/MISSION_03_RESULTS.md), [MISSION_04_RESULTS.md](docs/MISSION_04_RESULTS.md) y [MISSION_05_RESULTS.md](docs/MISSION_05_RESULTS.md).

## Documentación

Fuentes: [prompt del desafío](docs/source/CHALLENGE_B_PROMPT.txt), [aprobaciones MISSION_00](docs/source/MISSION_00_APPROVAL_2026-12-07.txt), [MISSION_02](docs/source/MISSION_02_APPROVAL_2026-12-07.txt), [MISSION_03](docs/source/MISSION_03_APPROVAL_2026-12-07.txt), [MISSION_04](docs/source/MISSION_04_APPROVAL_2026-12-08.txt) y [MISSION_05](docs/source/MISSION_05_APPROVAL_2026-12-08.txt). Diseño: [arquitectura](docs/ARCHITECTURE.md), [modelo de dominio](docs/DOMAIN_MODEL.md), [reglas de negocio](docs/BUSINESS_RULES.md), [seguridad](docs/SECURITY.md), [OpenAPI](openapi.yaml) y [trazabilidad](docs/TRACEABILITY_MATRIX.md). MISSION_02: [Foundation results](docs/FOUNDATION_RESULTS.md). MISSION_03: [plan](docs/MISSION_03_EXECUTION_PLAN.md), [misión](missions/MISSION_03_CITIZEN.md) y [resultados/evidencias](docs/MISSION_03_RESULTS.md). MISSION_04: [plan](docs/MISSION_04_EXECUTION_PLAN.md), [misión](missions/MISSION_04_OFFICER.md) y [resultados/evidencias](docs/MISSION_04_RESULTS.md). MISSION_05: [plan](docs/MISSION_05_EXECUTION_PLAN.md), [misión](missions/MISSION_05_INTEGRATIONS.md), [pagos](docs/PAYMENT_RECONCILIATION.md), [integraciones](docs/INTEGRATIONS.md) y [resultados/evidencias](docs/MISSION_05_RESULTS.md).

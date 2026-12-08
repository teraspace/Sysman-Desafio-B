# MISSION_04_OFFICER — resultados experimentales

**Estado:** implementación experimental M4 cerrada el 2026-12-08 sobre la pila local B. El resultado técnico no equivale a aceptación de BA, Sysman, alcaldía, UAT ni producción. MISSION_05 fue autorizada y luego cerrada experimentalmente; sus resultados se documentan en [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md).

## Alcance ejecutado

Se completó el backoffice para la jurisdicción ficticia MOSQUERA, conectado a PostgreSQL persistente y al Auth/Storage local ya existentes. La autorización original se conserva en [`MISSION_04_APPROVAL_2026-12-08.txt`](source/MISSION_04_APPROVAL_2026-12-08.txt); el plan está en [`MISSION_04_EXECUTION_PLAN.md`](MISSION_04_EXECUTION_PLAN.md).

- Sesión del funcionario, ruta protegida, bandeja con indicadores derivados de PostgreSQL, búsqueda, filtro, paginación, detalle histórico y funcionario asignado.
- Checklist humano con controles aplicables y N/A explícito. Abrir el detalle no registra una actuación ni cambia el estado.
- Inicio de revisión, aprobación y rechazo a través de comandos transaccionales e idempotentes. El servidor revalida estado, ámbito, pago, discrepancias y checklist.
- Anexos privados con enlace firmado de 60 segundos. La interfaz primero genera el enlace y después ofrece un enlace de apertura explícito; este flujo evita que el navegador deje un popup asíncrono en blanco.
- Seguimiento Citizen de solicitudes resueltas, con fechas, motivo de rechazo e historial autorizado.
- Constancia imprimible de aprobación/rechazo, generada en el navegador desde el detalle de Officer ya autorizado. Chromium la exportó como PDF A4 de una página sin añadir una biblioteca al Worker. Indica que es una demostración sin validez jurídica.
- Contrato OpenAPI de los endpoints M4 actualizado. No se creó endpoint para cambiar pagos ni se delegó una decisión a IA.

## Resultados observados

| Clasificación | Resultado                                                                                                                                                                                                                                                                                                                                                                                                     | Evidencia                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Observado** | Supabase/PostgreSQL B en `127.0.0.1:23512`; las 13 migraciones locales M2–M4 aparecen aplicadas. No se inició ni reinició otra base.                                                                                                                                                                                                                                                                          | [`migration-status.json`](../evidence/officer/2026-12-08/migration-status.json); `SUPABASE_EXPERIMENTAL_STACK=1 npx supabase migration list --local`                 |
| **Observado** | Hay 29 tablas base en `public`; 2 corresponden a M4: `officer_scope_assignments` y `officer_command_requests`. El inventario Foundation reportó 23; Citizen agregó 4 (27); el checkpoint de Citizen enumera 19 tablas del subconjunto relevante a su flujo, no un total de esquema. El checkpoint M4 guarda conteos/huellas de 29 tablas y verifica la semilla M2; se observan 42 objetos Storage acumulados. | [`post-state.json`](../evidence/officer/2026-12-08/post-state.json); `scripts/mission04-checkpoint.mjs`; `docs/FOUNDATION_RESULTS.md` y `docs/MISSION_03_RESULTS.md` |
| **Observado** | `officer_workflow_owner` es NOLOGIN y NOBYPASSRLS; las rutas mantienen autenticación JWT, verificación de ámbito, RLS y comandos estrechos. No se añadió autoasignación pública de Officer.                                                                                                                                                                                                                   | `supabase/migrations/202612080001_officer_workflow.sql`–`202612080007_read_financial_exceptions.sql`; `src/worker/officer.ts`; pruebas OFFICER-01..04 y OFFICER-24   |
| **Observado** | Las transiciones, actuación, fechas, notificación y Outbox se comprobaron en PostgreSQL. La concurrencia aprobación/rechazo deja una sola resolución; error tardío revierte todos los efectos; el reintento equivalente no duplica efectos.                                                                                                                                                                   | `tests/integration/officer.test.ts`, OFFICER-14, 16–21; [`api-tests-pre-m05-regression.json`](../evidence/officer/2026-12-08/api-tests-pre-m05-regression.json)      |
| **Observado** | Acceso firmado al anexo respondió HTTP 200 con `application/pdf`; el enlace caduca en 60 segundos.                                                                                                                                                                                                                                                                                                            | `tests/integration/officer.test.ts`, OFFICER-07; E2E final y captura `06-officer-private-attachment.png`                                                             |
| **Observado** | Citizen recibe el resultado propio y no accede al resultado/anexo ajeno. Su historial no expone las notas internas `RECORD_REVIEW`.                                                                                                                                                                                                                                                                           | `tests/integration/officer.test.ts`, OFFICER-22/23; migración `202612080006_authorized_action_history.sql`; captura `10-citizen-tracking-rejected.png`               |
| **Observado** | El E2E final terminó PASS con dos expedientes ficticios: uno APPROVED y otro REJECTED, ambos con `resolved_at`; generó 14 capturas desktop/móvil, JSON y dos PDFs de una página.                                                                                                                                                                                                                              | [`e2e-result.json`](../evidence/officer/2026-12-08/e2e-caac2a5b-8201-4a22-b1ae-ad9b422a7277/e2e-result.json) y el directorio indicado                                |
| **Observado** | El build local pasó. Worker: 1.212,84 kB sin comprimir / 267,74 kB gzip. JavaScript de cliente: 694,03 / 195,79 kB. CSS: 31,74 / 6,82 kB. Cliente JS+CSS: 725,77 / 202,61 kB.                                                                                                                                                                                                                                 | [`build-summary.json`](../evidence/officer/2026-12-08/build-summary.json)                                                                                            |
| **Observado** | `memory_pressure` marcó entre 31% y 44% libre en las comprobaciones de M4; el E2E conserva una guarda de 25% y no la activó.                                                                                                                                                                                                                                                                                  | [`resource-observations.json`](../evidence/officer/2026-12-08/resource-observations.json); `tests/e2e/officer.spec.ts`                                               |
| **Observado** | `dist/**/.dev.vars` no quedó después del build y el escaneo de secretos pasó. Vite sigue advirtiendo un chunk de cliente mayor a 500 kB.                                                                                                                                                                                                                                                                      | `npm run build`, `npm run check:secrets`, [`build-summary.json`](../evidence/officer/2026-12-08/build-summary.json)                                                  |

### Pruebas y cobertura

| Ejecución                                                                     | Resultado                                             | Alcance y límites                                                                                                                                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitarias `npm test`                                                          | PASS, 5/5 en 3 archivos.                              | Reglas unitarias sin conexión a LLM.                                                                                                                                             |
| PostgreSQL/API `npm run test:integration`                                     | PASS, 33/33 en 2 archivos: 24 Officer y 9 Foundation. | Corrida real en la pila B; no mocks para los casos de uso. La salida fue 6,09 s, solo duración de esta corrida local.                                                            |
| Playwright `npx playwright test tests/e2e/officer.spec.ts --project chromium` | PASS, 1/1.                                            | Login, bandeja, filtro/búsqueda, detalle, anexo, checklist, ambos resultados, PDF, seguimiento Citizen y ajuste a 390px sin overflow horizontal. La duración local no es un SLO. |
| TypeScript, ESLint, Prettier, build y `check:secrets`                         | PASS.                                                 | No se ejecutó `npm run ci` como comando agregado; se verificaron sus pasos por separado.                                                                                         |

**Cobertura de líneas:** no medida; no se afirma un porcentaje.

**Cobertura de reglas:** se verificaron BR-IAM-02, BR-CASE-05..08, BR-TIME-01 y BR-FILE-02. Se ejercitaron las precondiciones financieras de BR-PAY-01/04 mediante datos sintéticos; no se implementó ni validó el procesamiento completo de pagos.

**Cobertura por aserciones:** 24 escenarios de aceptación OFFICER-01..24 pasan con filas/resultados persistidos; además 9 regresiones Foundation, 5 unitarias y el recorrido visual. El número de escenarios es un conteo, no un porcentaje de líneas ni de reglas funcionales.

La regresión Citizen de M4 cubrió explícitamente seguimiento propio, IDOR y anexos (OFFICER-22/23) y el recorrido de navegador. No se volvió a ejecutar `scripts/citizen-smoke.mjs`: incluye operaciones `DELETE` de sus fixtures y Storage (líneas 396 y 547), por lo que se preservaron todos los datos persistidos bajo la restricción vigente. Los resultados completos de MISSION_03 se conservan en `docs/MISSION_03_RESULTS.md`.

El checkpoint actual incluye las 29 tablas y Storage tras M4. No se había capturado una huella completa de las 27 tablas inmediatamente antes de M4; por tanto, el checkpoint prueba la preservación de la seed M2 definida por 15 aserciones y conserva la foto actual completa, pero no permite comparar un digest global pre/post de todas las filas.

## Discrepancias encontradas y resolución

1. **Instalación inicial M4:** el primer intento de `202612080001` falló por SQLSTATE `23514` al aplicar una restricción nueva sobre una fila histórica de `property_reviews`. La transacción se revirtió; la fila y los flags previos permanecieron. El DDL posterior deriva el estado compatible con esos valores legados y la migración aplicada quedó verificada. Evidencia: [`migration-01-failed.log`](../evidence/officer/2026-12-08/migration-01-failed.log).
2. **RLS y contexto de identidad:** durante la integración se detectó recursión entre policies y que el rol de función no debía depender de lectura directa del esquema protegido `auth`. Las migraciones 004–005 dejaron el helper basado en el `request.jwt.claim.sub` instalado por la transacción que ya verificó el JWT; no se otorgó bypass de RLS ni se cambió configuración global.
3. **Acceso PDF en Chromium:** el popup creado antes de una llamada asíncrona permanecía en blanco. Se cambió por generación del enlace temporal y apertura mediante un segundo clic. La prueba verifica firma, respuesta de documento y tipo MIME.
4. **Constancia:** la primera maqueta de impresión generó páginas vacías y el rótulo de aprobación heredaba “Motivo de rechazo”. Se corrigió el modo de impresión y se distinguieron “Observaciones” y “Motivo de rechazo”; los PDFs finales tienen una página A4 y el contenido fue inspeccionado con `pdfinfo`/`pdftotext`.

Los directorios parciales de E2E se conservaron para no borrar evidencia. Solo la corrida `e2e-caac2a5b-8201-4a22-b1ae-ad9b422a7277` se usa como aceptación final. Los contextos y trazas Playwright quedan locales en `test-results/`, excluidos de Git; no se versionan porque una URL de Storage temporal podría contener token.

## Límites del laboratorio

- La jurisdicción Mosquera, usuarios, radicados, documentos, pagos, predios y anexos son sintéticos. El dashboard refleja fixtures acumulados en la base persistente; sus conteos no son carga real ni una métrica de capacidad.
- No hubo carga sostenida, p95/p99, benchmark de concurrencia, análisis de líneas, evaluación integral de seguridad, ni prueba con identidad o documentos reales.
- Los PDFs se generan desde la vista Officer autenticada con la impresión del navegador; no se añadió librería ni endpoint PDF en Workers. Los PDFs versionados son muestras ficticias, no documentos oficiales.
- Se probaron filas PostgreSQL, pero no un despacho Outbox ni entrega de notificaciones/integraciones externas. Storage y base tampoco forman una transacción distribuida.
- No se hizo un smoke completo de Citizen en esta misión por sus operaciones destructivas de fixtures; se ejecutó la regresión acotada a lectura de resultado/IDOR necesaria para M4.

## Validaciones humanas pendientes

No se simula aprobación del BA. Antes de UAT o producción, validar: el ámbito territorial y la asignación/delegación de funcionarios; la interpretación de identidad, relación y representación; cuáles controles son obligatorios y cuándo corresponde N/A; criterios de pago y discrepancias bloqueantes; redacción y destinatario de motivos/notificaciones; identidad que se muestra como responsable; formato, secuencia y validez de constancias; manejo/retención de datos y archivos; auditoría, soporte, disponibilidad y seguridad productiva.

## Propuesta estratégica separada

En el cierre M4 se propuso como siguiente paso solicitar autorización para la pasarela/webhook, conciliación, despacho Outbox e integración municipal. Esa autorización llegó posteriormente y MISSION_05 se ejecutó según su plan. Siguen pendientes las validaciones humanas M4/M5; la ejecución no autoriza UAT, PostgreSQL externo, Java, cloud ni producción.

## Índice de entregables y evidencia

- Autorización y plan: `docs/source/MISSION_04_APPROVAL_2026-12-08.txt`, `docs/MISSION_04_EXECUTION_PLAN.md`.
- Implementación: `src/client/Officer.tsx`, `src/worker/officer.ts`, integración con `src/client/App.tsx` y `src/worker/citizen.ts`.
- DDL y RLS: `supabase/migrations/202612080001_officer_workflow.sql`–`202612080007_read_financial_exceptions.sql`.
- Contrato: `openapi.yaml`; escenarios: `features/officer_workflow.feature`, `features/security_access.feature`.
- Integración: `tests/integration/officer.test.ts`; evidencia M4 original de 24 casos en `evidence/officer/2026-12-08/api-tests-pre-m05-regression.json`; tras M5, `api-tests.json` contiene la corrida de regresión más reciente.
- E2E, capturas desktop/móvil y PDFs: `evidence/officer/2026-12-08/e2e-caac2a5b-8201-4a22-b1ae-ad9b422a7277/`.
- Migraciones, build y memoria: `evidence/officer/2026-12-08/migration-status.json`, `build-summary.json`, `resource-observations.json`.
- Fallo de instalación preservado: `evidence/officer/2026-12-08/migration-01-failed.log`.
- Matriz: `docs/TRACEABILITY_MATRIX.md`. Decisiones sin BA: `docs/ASSUMPTIONS.md`.

## Gate de MISSION_04

**Resultado técnico observado: cumplido dentro del laboratorio y detenido aquí.** La misión no otorga aceptación funcional, UAT, MISSION_05 ni producción. El estado del repositorio y los commits se registran en el cierre de esta misión.

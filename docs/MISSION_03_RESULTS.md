# MISSION_03_CITIZEN — resultados experimentales

## Estado y alcance

**Resultado observado:** implementación experimental completada en el commit `62ff259` y documentada aquí. La misión fue autorizada por el usuario en `docs/source/MISSION_03_APPROVAL_2026-12-07.txt`. Esa autorización y los resultados de laboratorio **no** son aprobación de BA, Sysman, alcaldía, UAT ni producción.

Se implementó el recorrido de registro, perfil, tablero, identificación de predio, cuatro pasos de radicación, anexos privados, envío transaccional y consulta. Los datos, identidades, predios, archivos, tarifas y servicios municipales usados son ficticios. La pila probada es la pila nativa Supabase experimental de este repositorio B, PostgreSQL 17 en el puerto local `23512`.

No se inició MISSION_04, Java, PostgreSQL externo, integración municipal real, recursos cloud ni despliegue. No se ejecutó `db:reset`, no se limpiaron las filas/blob existentes y no se operó sobre Challenge A.

## Resultados observados

| Capa                                    | Resultado                                                                                                                              | Evidencia                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| CI                                      | PASS: TypeScript, build, ESLint, Prettier, 5 casos unitarios y escaneo de secretos                                                     | `evidence/citizen/2026-12-08/ci-08-final.log`                                                   |
| API + PostgreSQL + Storage              | PASS: 34/34 casos, incluido rollback, concurrencia, IDOR, contenido real de anexos y efectos atómicos de radicación                    | `evidence/citizen/2026-12-08/run-18/api-tests.json`; run `07ea427d-f225-424b-9f5a-4f4fced291c7` |
| Regresión Foundation/PostgreSQL/Storage | PASS: 9/9 casos sobre la pila ya migrada; el test de Storage ahora prepara metadata DRAFT enlazada, conforme a RLS M3                  | `evidence/citizen/2026-12-08/foundation-regression-m3-linked.log`                               |
| Playwright                              | PASS: 2/2 pruebas — recorrido Citizen y carga del portal/health del Worker                                                             | `evidence/citizen/2026-12-08/playwright-03-stable-captures.log`                                 |
| Evidencia visual                        | PASS: 10 capturas de registro, cuatro pasos, confirmación y tablero en escritorio/móvil; sin desbordamiento horizontal a 1440 y 390 px | `evidence/citizen/2026-12-08/e2e-7bb94bef-455d-4096-b7c4-f2a6f5fb88b4/`                         |
| Preservación de M2                      | PASS: 15 verificaciones de filas semilla originales                                                                                    | `evidence/citizen/2026-12-08/post-checkpoint.json` → `m2_seed_preservation`                     |

La confirmación muestra el folio local `MOS-2026-000008`, la obligación demo de COP 50.000 pendiente y el aviso de que no se ha realizado ni confirmado un pago. La captura no atribuye validez jurídica al folio ni a la solicitud.

## Cobertura: líneas, reglas y aserciones

No se midió cobertura de líneas. Tampoco se ejecutó la misión de calidad MISSION_06 ni una evaluación integral de seguridad. Los números siguientes cuentan casos de prueba ejecutados; no son porcentajes de líneas ni de reglas aprobadas.

| Reglas verificadas en el alcance Citizen                                                                                                            | Aserciones ejecutadas                                                                                                                                          | Resultado / límite                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| BR-IAM-01..04: identidad/perfil separados, unicidad documental, representación sintética y rechazo de rol OFFICER; control de acceso a cuenta ajena | API smoke: perfil, duplicado, rol, IDOR; Playwright: registro y sesión                                                                                         | PASS para los casos automatizados; no valida representación legal real   |
| BR-PROP-01..03, BR-PROP-05: búsqueda ficticia, no revelar titulares ajenos, ficha de 25 dígitos y predio manual pendiente sin mutar catálogo        | API smoke: búsqueda, formato, aislamiento y conteo de catálogo; E2E: radicación con predio manual                                                              | PASS en fixture local; no se consultó catastro oficial                   |
| BR-CASE-01..03: formulario/anexo/declaración obligatorios, folio local, snapshot y efectos atómicos                                                 | API smoke: rechazo sin anexo, rollback por error tardío, envío concurrente y lectura de una obligación/actuación/Outbox/notificación; E2E: radicación completa | PASS en 34/34 casos; efecto atómico demostrado solo dentro de PostgreSQL |
| BR-FILE-01..03: cantidad/tamaño/tipo de archivo, inspección de bytes, privacidad, retiro de DRAFT e inmutabilidad tras radicar                      | API smoke: bytes válidos, MIME falso, vista privada, IDOR, borrado DRAFT y bloqueo tras submit; regresión Foundation de Storage                                | PASS en los casos locales; antimalware y limpieza física no se probaron  |
| BR-DEMO-01: demo ficticio y sin validez jurídica                                                                                                    | E2E: mensajes de folio local, pago pendiente y prototipo                                                                                                       | PASS visual/funcional; no es revisión jurídica                           |

BR-CASE-04/05/06/07/08, BR-PAY-01..06, BR-INT-01..02 y el recorrido de funcionario no quedaron cubiertos como flujos completos: pertenecen a misiones posteriores o dependen de validación humana. La radicación crea una obligación ficticia pendiente; no se ejecutó ni simuló un pago.

## Estado posterior de la base local

El checkpoint se tomó después de las pruebas, en `62ff259`, sin reset ni limpieza. Confirma las migraciones `202612070001` a `202612070006`, 19 tablas del modelo de ciudadano y preservación de las filas semilla M2. Los conteos siguientes **incluyen** fixtures sintéticos de API, integración y E2E; no son volúmenes de negocio ni una medición de capacidad.

| Tabla                    | Filas | Tabla                             |      Filas |
| ------------------------ | ----: | --------------------------------- | ---------: |
| `auth_identities`        |    16 | `persons`                         |         37 |
| `person_documents`       |    33 | `account_person_authorizations`   |         29 |
| `representations`        |    14 | `properties`                      |          6 |
| `property_relationships` |     7 | `applications`                    |         15 |
| `property_snapshots`     |    14 | `applicant_relation_declarations` |         14 |
| `application_details`    |    13 | `applicant_snapshots`             |         13 |
| `attachments`            |    15 | `administrative_actions`          |          9 |
| `payment_obligations`    |     8 | `outbox_events`                   |          8 |
| `notifications`          |     8 | `case_folio_counters`             |          1 |
| `submission_requests`    |     7 | Storage `case-attachments`        | 15 objetos |

La metadata de los objetos Storage suma 741 bytes. No se borraron objetos huérfanos ni se afirma limpieza física. El checkpoint guarda conteos y huellas agregadas en `post-checkpoint.json`; `m2_seed_preservation.checks` verifica 15 condiciones sobre IDs y valores semilla fijos. El preestado de pruebas integrado registra 25 personas, 24 documentos y 11 objetos antes de la regresión Foundation; el aumento posterior procede de nuevas corridas ficticias y se conserva deliberadamente.

## Recursos y rendimiento observado

- Durante las comprobaciones previas a las corridas runtime de esta reanudación, `memory_pressure` reportó entre 37% y 43% de memoria libre. El mínimo preventivo era 25%; no se alcanzó.
- Las pruebas de integración duraron 2,05 s en la corrida final y Playwright 8,3 s con un worker. Son duraciones de estas corridas locales, no SLO ni benchmark de carga.
- El build reporta el Worker en 1.194,48 KB (264,60 KB gzip) y JavaScript de cliente en 662,89 KB (189,56 KB gzip). Vite advierte que ambos superan el umbral de 500 KB sin comprimir. Esto requiere optimización antes de UAT y medición con una configuración de despliegue real.
- No se midieron throughput, p95/p99, carga concurrente sostenida, consumo de recursos por usuario, Hyperdrive cloud ni latencias de proveedores.

## Discrepancias encontradas y resolución

| Observación                                                                                                                 | Resolución                                                                                                                                                                                                                                                                                                                                             | Evidencia conservada                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Un `pg.Pool` compartido a nivel Worker provocaba cancelaciones/cuelgues de conexión en solicitudes posteriores              | El Worker obtiene y cierra un `pg.Client` por transacción/request; las lecturas de perfil y la corrida API final pasaron                                                                                                                                                                                                                               | Corridas/probes `run-13` y `run-18`                                                                                                |
| El contador de folios estaba vacío aunque M2 ya contenía `MOS-2026-000001`                                                  | Migración aditiva `202612070005` inicializa el contador desde el folio existente, sin alterar el folio M2                                                                                                                                                                                                                                              | `supabase/migrations/202612070005_citizen_folio_counter_backfill.sql` y smoke `run-18`                                             |
| El `ON CONFLICT` del submit resultaba ambiguo por el nombre de salida PL/pgSQL                                              | Migración `202612070006` nombra explícitamente la restricción de idempotencia                                                                                                                                                                                                                                                                          | `supabase/migrations/202612070006_submit_constraint_name.sql`; smoke `run-18`                                                      |
| FOUNDATION-12 subió un blob sin metadata de solicitud; M3 RLS exige enlazar objeto, anexo, borrador e identidad             | Se adaptó el fixture de regresión para crear ese vínculo; la política RLS de producción experimental no se debilitó                                                                                                                                                                                                                                    | Fallo preservado `foundation-regression.log`; resultado final 9/9 `foundation-regression-m3-linked.log`                            |
| El smoke E2E Foundation buscaba la pantalla M2 ya reemplazada; una captura móvil también se tomó antes de terminar la carga | Se actualizó la aserción a login + health y el E2E espera el estado de tablero persistido antes de capturar                                                                                                                                                                                                                                            | Traza archivada en `playwright-01-outdated-foundation-test/`; captura estable en la corrida `7bb94bef-455d-4096-b7c4-f2a6f5fb88b4` |
| El build generaba `dist/**/.dev.vars` y el escaneo no inspeccionaba la salida Citizen                                       | Cloudflare documenta que el Vite plugin copia `.dev.vars` al output local para `vite preview`; `scripts/build.mjs` retira ese archivo del `dist` generado y `check-secrets.mjs` rechaza que reaparezca e inspecciona los bundles Citizen y cliente ([documentación oficial](https://developers.cloudflare.com/workers/vite-plugin/reference/secrets/)) | `ci-01`..`ci-03` preservan intentos; `ci-08-final.log` pasa                                                                        |

Los logs de intentos fallidos no fueron reemplazados: API `run-01` a `run-17`, E2E anteriores, escaneos iniciales y regresiones Foundation permanecen bajo `evidence/citizen/`. Dos guardas de memoria de la orquestación se detuvieron por un error de parseo, sin iniciar pruebas; el porcentaje leído fue 37% y la corrida se reintentó con el guard corregido.

Las trazas ZIP de Playwright se escanearon por miembros sin imprimir valores. Incluyen la clave anon local, formas de JWT de sesión y dos contraseñas sintéticas de formulario. Se preservan intactas en el workspace y están excluidas del commit por `.gitignore`; el reporte `playwright-trace-audit.json`, los contextos saneados, logs y capturas sí se versionan.

## Límites del laboratorio

- Supabase nativo sigue siendo experimental. Auth usa autoconfirmación local y no se verificaron correo ni recuperación con un proveedor real.
- La operación PostgreSQL + Storage no es una transacción distribuida. Una carga puede dejar un objeto huérfano; compensación, conciliación y borrado de blobs no se probaron.
- Se inspecciona el tipo de archivo en servidor, pero no hay antivirus, OCR, análisis legal ni verificación de soportes o propiedad.
- Catálogo, representación jurídica, identidad, pago y entidades son ficticios. No hay acceso a APIs municipales, catastro, pasarela ni Tesorería.
- No se verificaron Hyperdrive remoto, Workers productivos, TLS/secretos de producción, límites cloud, despliegue, monitoreo, recuperación ante desastre ni restauración física de Storage.

## Decisiones que requieren validación humana

No se registra aprobación de BA. Antes de UAT/producción, las personas responsables deben validar:

1. Autoridad, formato, año y secuencia del radicado oficial y su vínculo con el expediente municipal.
2. Documentos aceptables y criterio jurídico para relación con el inmueble, categoría “otra” y predio manual.
3. Alta, evidencia, revisión, expiración, suspensión y revocación de representantes de entidades jurídicas.
4. Importe, concepto, vencimiento, destinatario, canal de recaudo y manejo financiero de pago tardío, duplicado, parcial, sobrepago, compensación y devolución.
5. Visibilidad y contenido de notificaciones/actuaciones, responsables de revisión y trazabilidad de funcionarios.
6. Privacidad, retención y eliminación legal de perfiles, solicitudes y archivos; límites y análisis antimalware.
7. SLO de servicio, carga esperada, región, presupuesto, política de secretos, backup/restore y autorización de un entorno UAT.

## Propuesta estratégica separada

Como siguiente gate, revisar el prototipo con BA, Seguridad y responsables municipales, cerrar las decisiones anteriores y preparar un plan de pruebas de aceptación y rendimiento. Esa propuesta no inicia MISSION_04 ni autoriza piloto, recursos cloud o producción. MISSION_04_OFFICER requiere aprobación explícita independiente.

## Índice de entregables y evidencias

- Autorización y alcance: `docs/source/MISSION_03_APPROVAL_2026-12-07.txt`, `missions/MISSION_03_CITIZEN.md`.
- Implementación: `src/client/App.tsx`, `src/worker/citizen.ts`, `src/server/db/unit-of-work.ts`, `openapi.yaml`.
- DDL aditivo: `supabase/migrations/202612070002_citizen_flow.sql` a `202612070006_submit_constraint_name.sql`.
- CI final: `evidence/citizen/2026-12-08/ci-08-final.log`.
- Escaneo final posterior a documentar trazas: `evidence/citizen/2026-12-08/secrets-final.log` (PASS).
- API, concurrencia y rollback: `evidence/citizen/2026-12-08/run-18/api-tests.json`.
- Regresión PostgreSQL/Storage: `foundation-regression-m3-linked.log` y sus corridas fallidas.
- E2E/capturas: `playwright-03-stable-captures.log` y `e2e-7bb94bef-455d-4096-b7c4-f2a6f5fb88b4/`.
- Preservación y estado local: `integration-pre-state.json`, `integration-post-state.json`, `post-checkpoint.json`.
- Umbral preventivo de recursos: `resource-final.json` (lectura final; lecturas pre-run entre 37% y 43%).
- Auditoría de trazas ZIP excluidas: `playwright-trace-audit.json`; los archivos crudos permanecen localmente.
- Historial de API y E2E: `evidence/citizen/2026-12-07/` y `evidence/citizen/2026-12-08/`; se conservan tanto fallos como pases.

## Reproducción y conservación

Con dependencias ya instaladas y la pila local B disponible, los comandos verificados son `npm run ci`, `npm run test:integration` y `npm exec playwright -- test --workers=1`. La corrida API se ejecuta con `node scripts/citizen-smoke.mjs` después de preparar el entorno local con `npm run db:env` y `npm run db:provision`; el smoke añade fixtures y no los elimina.

No ejecutar `npm run db:reset` mientras se requiera conservar el estado M3 actual: resetearía la base relacional a la migración/seed y eliminaría los fixtures de caracterización. `npm run db:stop` no se ejecutó y no es necesario para el cierre; la pila permanece activa y sus volúmenes se conservaron. Una restauración destructiva o limpieza de blobs necesita una decisión explícita.

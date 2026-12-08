# MISSION_04_OFFICER — plan de ejecución

**Estado:** autorizada por el usuario el 2026-12-08; ejecución en curso. Esta autorización técnica no representa aceptación de BA, Sysman ni de la alcaldía. La fuente recibida se conserva en `docs/source/MISSION_04_APPROVAL_2026-12-08.txt`.

## Alcance y límites

Completar el backoffice municipal sobre el código y el stack local Supabase/PostgreSQL ya existentes: identidad y ámbito OFFICER, bandeja y detalle, checklist, inicio de revisión, aprobación/rechazo, efectos atómicos, consulta ciudadana del resultado, pruebas API/UI y evidencias. Usar fixtures y cuentas ficticias.

No modificar Challenge A, reiniciar/resetear la pila B, borrar fixtures/objetos/volúmenes, iniciar otra instancia de Oracle/PostgreSQL, implementar pagos/webhooks/conciliación/dispatcher, integraciones municipales, piloto Java, PostgreSQL separado, despliegue, MISSION_05 ni aprobación BA/municipal. No cambiar clasificación financiera ni inventar validaciones legales o técnicas.

## Hechos del preflight

| Clasificación | Hecho | Evidencia |
|---|---|---|
| Observado | Checkout limpio en `2a053df`; base M3 está versionada en `62ff259`. | `git status --short --branch`, `git log -4 --oneline`, 2026-12-08 |
| Observado | Supabase B ya escucha en `127.0.0.1:23512` y su API en `127.0.0.1:26880`; el Worker helper limita `APP_DATABASE_URL` a loopback y se verificó que apunta a 23512. Vite escucha en `127.0.0.1:4173`. Se reutiliza esa instancia, sin `db:start` ni `db:reset`. | `supabase/.temp/.env.local.stack` (se registraron solo host/puerto, nunca valores); `scripts/dev-local.mjs`; `lsof`, 2026-12-08 |
| Observado | También había listeners en 1521 (`ssh`) y 5432 (`postgres`). No se abrieron conexiones, ni se iniciaron/detuvieron esos procesos. M4 usará solo la instancia B en 23512; Challenge A y el servicio de 5432 permanecen fuera del alcance. | `lsof -nP -iTCP:{1521,5432,23512,26880} -sTCP:LISTEN`, 2026-12-08 |
| Observado | Memoria libre del host 34%, superior al piso preventivo 25%; swap usado ~4.13 GiB. | `memory_pressure`, `sysctl vm.swapusage`, 2026-12-08. Repetir antes de pruebas pesadas y parar si cae bajo 25%. |
| Observado | Citizen ya verifica JWT y usa transacciones PostgreSQL con `PostgresUnitOfWork`; Worker expone API Citizen únicamente. | `src/worker/citizen.ts`, `src/server/db/unit-of-work.ts`, `src/worker/index.ts` |
| Observado | Foundation tiene `OFFICER_ASSIGNMENT`, `property_reviews`, `administrative_actions`, `notifications`, `outbox_events` y RLS; faltan rutas y políticas operativas de funcionario. | `supabase/migrations/202612070001_foundation.sql`, `202612070002_citizen_flow.sql`, `src/worker/index.ts` |
| Observado | Las 23 tablas de Foundation fueron inventariadas en el fingerprint de semilla M2; M3 añadió 4 tablas, por lo que hoy el esquema `public` contiene 27. El checkpoint M3 contabilizó 19 tablas del modelo de ciudadano; no es el inventario total. M4 capturará las 27 tablas y comprobará las 15 verificaciones de filas semilla, sin reset. | `docs/FOUNDATION_RESULTS.md`, `docs/MISSION_03_RESULTS.md`, `evidence/citizen/2026-12-08/post-checkpoint.json`, catálogo PostgreSQL local 2026-12-08 |
| Observado | Conexión de inspección restringida a `DB_URL` loopback:23512, base `postgres`; `app_runtime` es NOINHERIT/NOBYPASSRLS y solo miembro de `authenticated`; `postgres`/`service_role` tienen BYPASSRLS. No hay foreign servers ni extensión dblink. RLS está FORCE en tablas de workflow pero actualmente no hay policies operativas de Officer; `authenticated` tiene UPDATE de applications bajo RLS draft-owner y no INSERT directo en actuaciones. | Catálogo PostgreSQL local consultado en lectura el 2026-12-08; conexión cerrada al terminar |
| Observado | Los tamaños del Worker/front fueron medidos en M3 y están en su informe. Se repetirán en el cierre M4; no se abrirá una optimización general. | `docs/MISSION_03_RESULTS.md` |
| Observado | `.dev.vars` está excluido por `.gitignore`; no mostrar ni versionar secretos. | `.gitignore`, `scripts/check-secrets.mjs` |

## Secuencia de trabajo

1. **Cerrar el plan y registrar autorización.** Commit documental previo a código/DDL. Confirmar pila/proyecto/puertos y ausencia de referencias externas; inspeccionar privilegios, policies, Storage y estado persistido sin mutación. No conectarse al listener SSH de 1521 ni al PostgreSQL de 5432. No llamar `db:reset` ni `db:start`.
2. **Contratos y trazabilidad.** Desglosar OFFICER-01..24, vincularlos a requisitos, reglas aprobadas y `features/officer_workflow.feature` / `features/security_access.feature`. Actualizar OpenAPI para contrato implementable.
3. **Autorización aditiva.** Incorporar provisioning solo por herramienta/script local administrativo, asignación OFFICER no autoasignable, ámbito municipal de mínimo privilegio, rutas protegidas y policies RLS. Mantener CITIZEN sin permisos administrativos y negar por defecto; no confiar en claims editables ni en la UI. El piloto local cubre únicamente la jurisdicción sintética ya modelada; límites reales de competencia quedan pendientes de BA.
4. **Casos de uso transaccionales.** Implementar StartReview, checklist, ApproveApplication y RejectApplication en servidor/UoW PostgreSQL. Bloquear solicitud, revalidar actor/ámbito/estado/pago/discrepancias y checklist, persistir cambios/fechas/actor/actuación/notificación/Outbox y confirmar juntos. Sin llamadas externas dentro de la transacción. Asegurar idempotencia y conflicto legible en competencia.
5. **Experiencia de funcionario y ciudadano.** Añadir dashboard y bandeja paginada con contadores derivados de DB; búsqueda/filtros, detalle desde snapshots y anexos privados; estados loading/vacío/error, checklist con N/A explícito, cierre de sesión y retorno ciudadano según rol. Abrir detalle no altera estado. Para constancias mantener vista imprimible; PDF solo si es liviano, compatible y no demora gates obligatorios.
6. **Datos de prueba sintéticos sin endpoint público.** Preparar fixtures de obligaciones OPEN/SATISFIED/EXCEPTION, pago exacto aplicado, discrepancia bloqueante y pago válido más segundo `transaction_id`, mediante seed/script privado. No modificar predicados financieros ni permitir administrar pagos desde UI/API ciudadana.
7. **Verificación incremental.** Unitarias primero; luego integración contra la instancia local persistente y RLS; por último Playwright. Repetir regresiones Foundation/Citizen y comprobar estado pre/post semilla/Storage. Tomar capturas saneadas. Antes de cada carga intensiva medir memoria; si es <25%, no ejecutarla y registrar limitación como `NOT_VERIFIED_RESOURCE_LIMIT`.
8. **Cierre.** Completar `docs/MISSION_04_RESULTS.md`, matriz de trazabilidad, README, evidencia por comando/fecha/resultado, reporte de errores y pendientes funcionales. Verificar secretos, Git y tamaños de artefactos; commit incremental final. Detenerse en el gate M4.

## Criterios de prueba y evidencia

- Ejecutar los 24 escenarios OFFICER-01..24 con PostgreSQL real para casos de uso, comprobando filas persistidas: denegaciones de ciudadano, IDOR, transición, fechas, actor, checklist, privacidad, atomicidad/rollback, concurrencia e idempotencia.
- Verificar secuencialmente en la misma base que pago inválido o discrepancia bloqueante niegan inicio; pago aplicado válido permite revisión; un segundo transaction ID no invalida automáticamente ese pago válido. Registrar qué fixtures se insertan y sus IDs ficticios, sin limpiar estado previo.
- En Playwright comprobar inicio/salida de sesión, dashboard, búsqueda/filtro, detalle sin mutación, anexos, checklist, resolución y seguimiento del ciudadano. Evidencia versionada saneada; trazas con JWT/credenciales continúan locales y excluidas.
- Separar explícitamente: cobertura de líneas (solo si se mide con herramienta declarada), cobertura de reglas (BR y escenarios) y cobertura por aserciones (predicados comprobados). No convertir conteo de pruebas en porcentaje de líneas.
- Mantener resultados previos M2/M3 intactos y añadir regresiones reproducibles; capturar semilla completa de 27 tablas además del subconjunto específico, aclarando alcance.

## Decisiones humanas pendientes

No se asume ni simula decisión BA. Requieren validación antes de UAT/operación: competencia territorial y colas entre funcionarios; autoridad y evidencia de representación/relación; criterios administrativos para cada casilla y cuándo corresponde N/A; catálogo aceptable de motivos y lenguaje público de rechazo; formato, zona horaria y retención de actuaciones/notificaciones; acceso y privacidad de datos de terceros; reglas de delegación/ausencia del funcionario; contenido/validez de constancias; discrepancias que bloquean y excepciones financieras más allá del prototipo; SLA, auditoría, retención y seguridad productiva.

## Gate de salida

Solo declarar **implementación experimental MISSION_04 terminada** si pasan pruebas deterministas y se adjunta evidencia reproducible de persistencia, autorización, rollback/concurrencia, regresiones y UI, con discrepancias identificadas. El resultado no autoriza MISSION_05, UAT ni producción. No se afirma aceptación funcional de BA/municipio sin su validación explícita.

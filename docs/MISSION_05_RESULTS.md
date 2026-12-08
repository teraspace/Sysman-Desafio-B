# MISSION_05_INTEGRATIONS — resultados experimentales

**Estado:** cerrada técnicamente dentro del laboratorio local el 2026-12-08. Se detiene el trabajo en este gate. Este resultado no constituye aprobación de BA, Tesorería, Sysman, la alcaldía, UAT ni producción.

**Autorización:** [MISSION_05_APPROVAL_2026-12-08.txt](source/MISSION_05_APPROVAL_2026-12-08.txt). **Plan:** [MISSION_05_EXECUTION_PLAN.md](MISSION_05_EXECUTION_PLAN.md).

## Clasificación y entorno

- **Observado:** toda ejecución de esta misión se dirigió a la pila B local en 127.0.0.1:23512, base postgres, PostgreSQL 17.12. Se usaron usuarios y datos sintéticos. No se inició otra instancia, no se ejecutó db:reset, no se conectó Oracle/Discovery, no se usó un LLM y no se realizó llamada externa ni movimiento de dinero.
- **Observado:** la guarda de memoria reportó 29% libre antes y después del E2E de aprobación y 36%/34% antes/después del E2E de rechazo, por encima del mínimo preventivo de 25%.
- **Observado:** una comprobación de aislamiento registró que app_runtime no es superusuario ni tiene BYPASSRLS, integration_runtime es NOLOGIN y tampoco tiene esos privilegios, y el esquema integration_sim contiene tres tablas con RLS forzado. El rol técnico solo asume permisos explícitos acotados dentro de transacciones; anon/authenticated no tienen USAGE del esquema. Las migraciones y archivos inspeccionados no contienen referencias a SRC_OWNER, DISCOVERY_CATALOG, FIXED_DATE ni DDL global.
- **Límite de la evidencia:** no se consultaron Oracle ni Discovery; por eso se demuestra el alcance de los archivos/instancia local revisados, no una auditoría independiente de esos ambientes. No se afirma que el host o una base externa fueran inspeccionados.
- **Observado:** no se redujo el número de tablas públicas ni el número de filas u objetos entre los conteos comparados. El trabajo sí añadió fixtures sintéticos y aplicó backfills aditivos; el estado persistido cambió como se detalla en Preservación. No se declara igualdad global.

Evidencia: [aislamiento](../evidence/integrations/2026-12-08/isolation-check.json), [checkpoint previo](../evidence/integrations/2026-12-08/pre-state.json), [checkpoint final](../evidence/integrations/2026-12-08/final-state.json), [comparación](../evidence/integrations/2026-12-08/checkpoint-comparison.json).

## Integraciones implementadas

**Observado:** la implementación local agrega PaymentGatewayPort con adaptador sandbox, recepción HMAC-SHA256 sobre timestamp y cuerpo original, validación estricta del evento y tolerancia de timestamp de 300 segundos. Se limita el cuerpo a 16 KiB. El secreto permanece en variables locales; no está en frontend, logs ni evidencia versionada.

El pago usa la referencia y el importe persistidos de la obligación ficticia de COP 50.000. El navegador puede solicitar la simulación, pero no confirmar su propio estado financiero. La confirmación autenticada registra entrega, evento, transacción, obligación, conciliación básica, notificación y Outbox dentro de la unidad transaccional. La conciliación por Tesorería es un efecto posterior e independiente: su indisponibilidad no revierte un pago válido.

Se añadió el esquema integration_sim para adaptadores locales de expediente municipal y Tesorería. Ambos deduplican efectos con claves estables. No reciben archivos ni llaman servicios reales. Los metadatos de anexos se copian como snapshot del expediente simulado.

### Rutas y despacho

| Operación | Ruta o mecanismo observado | Alcance |
|---|---|---|
| Consultar obligación propia | GET /api/v1/applications/{id}/payment-obligation | Citizen autenticado; referencia, concepto, COP 50.000 y estado persistidos |
| Iniciar pago ficticio | POST /api/v1/applications/{id}/payments/simulate | Citizen autenticado; crea confirmación por el adaptador sandbox sin datos bancarios |
| Recibir confirmación | POST /api/v1/webhooks/payments/{provider} | Endpoint sin sesión humana; proveedor sandbox y firma verificable |
| Despachar Outbox | node scripts/dispatch-outbox.mjs | CLI local solamente; target guard para pila B, memoria mínima, lote, lease y rol técnico limitado |

El contrato OpenAPI está en [openapi.yaml](../openapi.yaml). No existe endpoint HTTP público de administración del dispatcher. El CLI reclama con FOR UPDATE SKIP LOCKED, ejecuta adaptadores fuera de la transacción de reclamo, usa lease recuperable y reintentos acotados con backoff. Se prometen efectos de negocio idempotentes, no entrega exactly-once.

## Idempotencia, rollback e integraciones

**Observado:** los 22 escenarios PAY se aprobaron en PostgreSQL real local. El escenario PAY-08 envió diez confirmaciones concurrentes del mismo evento. En el caso persistido se observaron diez entregas, un evento de proveedor, una transacción, una transacción aplicada por COP 50.000, una notificación y un evento Outbox financiero. Las diez respuestas fueron HTTP 200; una aceptada y nueve duplicadas. La consulta fue de solo lectura y su resultado está en [idempotency-readonly.json](../evidence/integrations/2026-12-08/idempotency-readonly.json), con SQL reproducible en [idempotency-readonly-check.sql](../evidence/integrations/2026-12-08/idempotency-readonly-check.sql).

**Observado:** para los fixtures PAY-08 la consulta arrojó cero recibos de Tesorería. Es el estado esperado antes de despachar el evento PAYMENT_APPLIED. INT-07/08 verifica por separado que el despacho crea un recibo y que la entrega repetida conserva un único recibo. No se atribuye esa aserción a la ráfaga PAY-08.

**Observado:** los escenarios PAY-09..16 cubren eventos distintos para una transacción, payload incompatible, referencia desconocida, pagos parcial/superior, moneda incorrecta, segunda transacción y transacciones concurrentes distintas. Los hechos autenticados y discrepancias quedan auditables; no se sobrescribe el pago canónico ni se vuelve a aplicar dinero.

**Observado:** PAY-17/18 provoca rollback de los efectos financieros y prueba un reintento seguro. PAY-19 verifica conjuntamente evento, transacción, obligación, actuación, conciliación, notificación y Outbox. PAY-20/21 comprueba la barrera de revisión sin pago y el comando normal de Officer después de pago válido. PAY-22 confirma que la indisponibilidad de Tesorería no invalida el pago local.

**Observado:** INT-01..14 prueba creación y reintento de expediente, secuencia de actuaciones, indisponibilidad/recovery, entrega fuera de orden, recibo de Tesorería, reclamos concurrentes, caída después del efecto simulado y antes del ACK local, recuperación del lease, dead letter tras reintentos y ausencia de dispatcher HTTP. INT-11 mantiene un solo caso/actuación en el adaptador después de recuperar el lease.

La evidencia de escenarios está en [payment-tests-standalone.json](../evidence/integrations/2026-12-08/payment-tests-standalone.json) y [payment-tests.json](../evidence/integrations/2026-12-08/payment-tests.json). Las pruebas consultan efectos persistidos; no son solo mocks ni verificaciones de códigos HTTP.

## Recorrido E2E integral

**Observado: PASS, 2/2 recorridos.** El recorrido de aprobación usa registro Citizen, predio, solicitud, anexo, radicación, obligación, pago simulado, confirmación autenticada, despacho local municipal/Tesorería, inicio de revisión, checklist, aprobación y consulta/descarga de constancia por Citizen. El segundo recorrido paga y sincroniza de la misma manera, después rechaza con motivo obligatorio, despacha la actuación final y verifica en Citizen la razón y constancia de rechazo. El estado financiero y administrativo no se modificó con SQL durante los recorridos. SQL se utilizó exclusivamente para crear la identidad sintética de Officer y, al final, leer evidencia persistida.

El resultado final registra el expediente MOS-2026-000015 como APPROVED, pago SATISFIED, conciliación RECONCILED, expediente SYNCED, un pago aplicado, un evento proveedor, una entrega firmada, una notificación y dos eventos Outbox entregados. No se registraron credenciales ni tokens. Los pasos cronometrados en esta corrida fueron: pago Citizen 115 ms; despacho Outbox local 460 ms; inicio de revisión 126 ms; checklist 73 ms; aprobación 77 ms. Son duraciones de una corrida sintética, no benchmark ni SLO.

La evidencia de aprobación es [e2e-result.json](../evidence/integrations/2026-12-08/e2e-9ddf8887-7d0a-45fc-968f-4154b5aff76b/e2e-result.json), con siete capturas y dos PDFs sintéticos de una página. La evidencia de rechazo es [e2e-result.json](../evidence/integrations/2026-12-08/e2e-06a910e6-8161-48a7-8660-814235a79c2e/e2e-result.json), con capturas Citizen/Officer y constancias. Los tiempos por etapa están en esos JSON y en [verification-summary.json](../evidence/integrations/2026-12-08/verification-summary.json); son duraciones locales de una corrida, no benchmark ni SLO. Otra corrida anterior PASS se conserva en e2e-ea4d5054-73f7-4d0a-ae08-fc001ce558b0. Los directorios de intentos sin e2e-result.json se conservaron por integridad de evidencia y se clasifican como incompletos; no cuentan como aceptación. Véase [índice de corridas](../evidence/integrations/2026-12-08/e2e-attempt-index.json).

## Pruebas, regresión y cobertura

| Verificación | Resultado observado | Interpretación |
|---|---|---|
| M5 PAY e INT | 36 IDs de escenario PASS, agrupados en 24 tests de integración | Casos PostgreSQL PAY-01..22 e INT-01..14; no capacidad productiva |
| Regresión total PostgreSQL | 57/57 tests PASS en 19,93 s | 24 tests M5, 24 Officer y 9 Foundation |
| Unitarias | 5/5 PASS en tres archivos | No dependen de LLM |
| E2E M5 | 2/2 PASS | Una aprobación y un rechazo sintéticos; sin objetivo de latencia |
| npm run ci | PASS | Typecheck, build, lint, formato, unitarias y escaneo de secretos |

El build advirtió que el chunk JavaScript cliente supera 500 kB; no falló. En una ejecución E2E se observaron también la advertencia de múltiples instancias GoTrueClient en el navegador de prueba y un 403 esperado al consultar sesión Officer con identidad Citizen. No bloquearon el recorrido y quedan como limpieza/observabilidad menor.

Las tres medidas de cobertura se separan:

- **Líneas ejecutables:** no se midió porcentaje de líneas ni se configuró instrumentación DBMS_PROFILER/coverage para TypeScript. No se afirma cobertura de líneas.
- **Reglas de negocio:** se ejercitaron los comportamientos identificados por PAY e INT, incluyendo integridad financiera, idempotencia, orden de actuaciones, no regresión del expediente, política de revisión y recuperación del Outbox. El inventario de reglas y su relación con requisitos permanece en [TRACEABILITY_MATRIX.md](TRACEABILITY_MATRIX.md); esto no representa aprobación funcional de BA.
- **Cobertura por aserciones:** los 36 IDs tienen resultado PASS; las aserciones consultan estado financiero, discrepancias, recibos, notificaciones, Outbox y adaptadores. Los 57 tests de regresión y el recorrido E2E no se convierten en porcentaje de líneas/reglas.

## Regresiones, incidencias y discrepancias

- Las pruebas iniciales de M5 detectaron permisos insuficientes para la ruta transaccional del rol técnico, falta de SELECT sobre notifications para deduplicación y serialización inconsistente del payload JSON del Outbox. Se corrigieron mediante permisos acotados y cambios de esquema/serialización, manteniendo el acceso RLS y los límites de rol.
- Un primer intento de regresión encontró 17 fallas Officer porque sus fixtures sintéticos seguían insertando pagos sin los nuevos campos obligatorios payment_reference y confirmed_at. Se actualizaron los fixtures y seed determinista; la corrida completa posterior terminó 57/57 PASS. Fue una incompatibilidad de fixture tras la migración, no una alteración a la regla Officer.
- El generador del entorno local inicialmente podía reemplazar APP_DATABASE_URL. Se corrigió para preservar la URL de la pila B existente. Ninguna instancia adicional fue iniciada.
- Se conservaron directorios E2E incompletos. Solo el resultado final con e2e-result.json PASS se usa como evidencia final; las capturas parciales no se presentan como aceptación.
- El primer intento automatizado del E2E de rechazo esperaba tres eventos entregados y observó cuatro (radicación, pago, inicio de revisión y resolución). Se corrigió la aserción de conteo, no el flujo de negocio; el intento parcial quedó preservado y el nuevo recorrido terminó PASS.
- El regresor Citizen completo de la misión anterior sigue pendiente debido a que su smoke amplio incluye borrado de fixtures/Storage. M5 ejercitó los recorridos Citizen necesarios para el E2E; no se ejecutó ese smoke destructivo.

## Preservación de datos y restaurabilidad

Los checkpoints de solo lectura muestran 29 tablas públicas y la seed M2 PASS antes y después. Las cuatro migraciones nuevas son 202612080008 a 202612080011. El Storage pasó de 42 a 55 objetos (+13). La comparación informa 26 tablas con aumento, 3 sin cambio, ninguna con reducción, y un delta neto de conteo de 3.514 filas. Veintisiete fingerprints cambiaron por fixtures sintéticos y backfills de campos de referencia, confirmación, payload y entrega. El checkpoint de 53 objetos previo al recorrido de rechazo se preservó como pre-rejection-state.json.

**Observado:** no hubo decrementos de conteo ni objetos/borrados registrados; los scripts de prueba M5 no borran las filas/objetos persistidos. **Límite:** un delta de conteos y digests no es una prueba de identidad fila por fila ni un respaldo restaurable. Los datos sintéticos y los backfills quedan en la pila local persistente. La reproducción desde cero requiere una restauración/autorización aparte; no se ejecutó reset, se eliminó volumen ni se sobrescribió evidencia anterior.

Las evidencias M4 que el runner reescribió se preservaron como [api-tests-pre-m05-regression.json](../evidence/officer/2026-12-08/api-tests-pre-m05-regression.json); los resultados actuales de M4 están en api-tests.json. No se borraron evidencias ni fixtures previos.

## Capacidades propuestas para producción

**Propuesta, no implementada ni autorizada:** un PaymentReconciliationJob leería reportes firmados del proveedor, correlacionaría reference/transaction/amount/currency y abriría excepciones sin reescribir hechos. OutboxDispatcherJob sustituiría la CLI solo después de elegir scheduler con lease, métricas, alertas y replay autorizado. IntegrationRetryJob limitaría reintentos a errores transitorios, mantendría idempotency key y operaría una dead letter auditable.

Una conciliación bancaria periódica importaría extractos mediante canal aprobado, con separación de funciones, muestreo y resolución humana. Alertas indicarían discrepancias, antigüedad de pendientes y dead letters. Reprocesar exigiría identidad/rol, motivo, autorización y traza inmutable. Un PaymentRefundJob sería una transacción compensatoria separada, idempotente y autorizada; nunca borraría ni editaría el pago original. Un patrón Saga solo se evaluaría si los sistemas reales requieren compensación distribuida. Un fallo de Tesorería no debe revertir un recaudo autenticado localmente porque son límites transaccionales distintos y revertirlo fabricaría una devolución o perdería un hecho financiero.

Nada de lo anterior tiene conexión bancaria/municipal real, job cloud ni conciliación real desplegada.

## Validaciones funcionales humanas pendientes

No se simula la aprobación del BA. Antes de UAT, BA y Finanzas deben validar: tarifa y concepto reales; tratamiento de referencia incorrecta y de pago parcial/sobrepago; política para segundo pago después del primero; bloqueo o no de revisión ante excepción; plazo y evidencia de conciliación; contracargos, compensación y devoluciones; doble autorización; retención financiera; y mensajes/estados visibles al ciudadano.

Municipio/Tesorería y Seguridad deben validar propietario operativo, contratos/versiones reales, campos mínimos, mapping y secuencia de estados, clasificación de datos, identidad/confianza del proveedor, timeouts, SLA, sandbox, canales de soporte, residencia/retención, auditoría, rotación de secretos, alertas, recuperación y prueba de restauración. También falta una regresión Citizen integral no destructiva y cualquier requisito de rendimiento/capacidad definido para UAT.

## Índice de entregables y gate

- Aprobación y plan: source/MISSION_05_APPROVAL_2026-12-08.txt y MISSION_05_EXECUTION_PLAN.md.
- Migraciones: 202612080008_integrations.sql a 202612080011_integration_attachment_snapshot.sql.
- Código: src/server/integrations, src/worker, src/client y scripts/dispatch-outbox.mjs.
- Contrato y reglas: openapi.yaml, INTEGRATIONS.md, PAYMENT_RECONCILIATION.md, OPERATIONS.md.
- Pruebas: tests/integration/mission05.test.ts, tests/e2e/mission05-integration.spec.ts; regresión Foundation/Officer existente.
- Evidencia M5: evidence/integrations/2026-12-08, especialmente isolation-check.json, payment-tests-standalone.json, payment-tests.json, idempotency-readonly.json, pre-state.json, final-state.json y corrida e2e-9ddf8887-7d0a-45fc-968f-4154b5aff76b.
- Evidencia anterior preservada: evidence/officer/2026-12-08/api-tests-pre-m05-regression.json y directorios E2E parciales clasificados en e2e-attempt-index.json.
- Estado de Git: commits incrementales de autorización/línea base, esquema aislado e implementación M5; los IDs exactos están en git log.

**Gate:** MISSION_05_INTEGRATIONS completada experimentalmente y detenida aquí. No se inició Java, PostgreSQL externo, cloud, piloto, MISSION_06 ni producción. Todo resultado simulado queda sujeto a validación funcional humana.

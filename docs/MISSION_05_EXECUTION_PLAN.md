# MISSION_05_INTEGRATIONS — plan de ejecución

**Autorización:** `docs/source/MISSION_05_APPROVAL_2026-12-08.txt`

**Estado:** completada experimentalmente el 2026-12-08; detenida en el gate M5.
**Alcance:** pagos con gateway simulado, webhook HMAC, persistencia financiera idempotente, conciliación simulada, Outbox local y expediente/Tesorería simulados. No se crean recursos cloud, no hay pagos reales ni LLM.

## Límites de ejecución

- Reutilizar la pila local Supabase/PostgreSQL B ya activa en `127.0.0.1:23512`; no iniciar otra instancia ni ejecutar `db:reset`.
- Mantener `SRC_OWNER` y el ambiente Discovery sin cambios; esta misión solo opera sobre la base local de Desafío B.
- Preservar fixtures, objetos Storage y evidencia anterior. Hacer checkpoints de solo lectura antes y después.
- Detener las pruebas de escritura si `memory_pressure` informa menos de 25% de memoria libre.
- Mantener el webhook y los adaptadores aislados de identidades humanas. El secreto HMAC vive solo en variables locales ignoradas por Git.
- No ofrecer un endpoint HTTP de administración para despachar Outbox. Ejecutar el dispatcher mediante CLI local con un rol PostgreSQL acotado.

## Diseño de implementación

1. Extender el esquema mediante una migración aditiva, sin resetear datos. Conservar la referencia de obligación en PostgreSQL y añadir registro auditable de entregas, payload, intentos, lease, errores, conciliación y timestamps.
2. Restringir el rol técnico `integration_runtime` a las tablas y operaciones de integración necesarias; `app_runtime` puede asumirlo dentro de transacciones cortas. Los ciudadanos solo consultan su propia obligación y nunca escriben estado financiero.
3. Implementar `PaymentGatewayPort` ficticio en servidor. La intención toma importe/referencia de persistencia. La confirmación usa el mismo contrato y verificación HMAC de raw body + timestamp que el webhook; el navegador no recibe el secreto ni firma eventos.
4. Serializar pagos y revisión en orden de bloqueo `applications` → `payment_obligations`, preservando el límite transaccional existente. Los efectos financieros locales, notificación y Outbox se confirman o revierten juntos. Las llamadas del dispatcher ocurren fuera de la transacción.
5. Reclamar Outbox con `FOR UPDATE SKIP LOCKED`, lease recuperable, reintento acotado y backoff. Los adaptadores en un esquema local de simulación deduplican por clave estable; el efecto de negocio tolera entrega repetida, sin prometer exactly-once.
6. Implementar pruebas contra PostgreSQL real para PAY-01..22 e INT-01..14, incluyendo concurrencia, conflictos, rollback, leases, deduplicación y autorización. Añadir un recorrido Playwright sin SQL para pago y resolución.
7. Ejecutar regresiones permitidas de Foundation, Citizen y Officer, verificaciones estáticas y checkpoint final. No borrar filas ni objetos anteriores para hacer pasar una prueba.
8. Actualizar contratos, trazabilidad, conciliación, integraciones, operaciones, README y `MISSION_05_RESULTS.md`; registrar resultados observados, limitaciones y decisiones humanas pendientes. Cerrar con commits incrementales y detenerse antes de MISSION_06.

## Línea base observada

El checkpoint de solo lectura previo a cambios está en `evidence/integrations/2026-12-08/pre-state.json`: base local `postgres`, puerto `23512`, 29 tablas públicas, 42 objetos Storage y seed M2 PASS; el conteo/fingerprint no es auditoría de borrado. La memoria libre del host fue 32% al iniciar la inspección; el límite operativo es 25%.

## Decisiones funcionales que siguen pendientes

La simulación no constituye aprobación de BA, Tesorería, alcaldía ni proveedor. Requieren validación humana las reglas reales de conciliación y contracargos; el tratamiento de pagos posteriores a un rechazo; cuándo una segunda transacción bloquea el trámite; los responsables y la doble autorización de ajustes/devoluciones; y los datos, documentos, estados y plazos que aceptarían los sistemas externos reales.

## Cierre observado

- Se aplicaron las migraciones 202612080008–202612080011 sobre la pila B ya activa. La comprobación de permisos/RLS está en [isolation-check.json](../evidence/integrations/2026-12-08/isolation-check.json).
- PAY-01..22 e INT-01..14 terminaron PASS; el conjunto de regresión Foundation/Officer/M5 terminó 57/57. La evidencia y el recorrido E2E se consolidan en [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md).
- Los E2E de aprobación y rechazo terminaron PASS; se ejecutó una consulta de solo lectura para el reporte concurrente. Sin otro reset, instancia, servicio externo ni movimiento real.
- La línea base fue 29 tablas públicas y 42 objetos Storage; el final conservó 29 y la seed M2, con 55 objetos Storage. Se registran además backfills y fixtures retenidos; véase [checkpoint-comparison.json](../evidence/integrations/2026-12-08/checkpoint-comparison.json).
- La guarda de memoria registró 29% libre antes/después del E2E de aprobación y 36%/34% para rechazo (mínimo 25%). npm run ci finalizó PASS con advertencia no bloqueante de chunk cliente >500 kB.

**No iniciados:** piloto Java, PostgreSQL externo, MISSION_06, recursos cloud, pasarela/expediente/Tesorería real ni despliegue. El cierre experimental no equivale a validación funcional externa.

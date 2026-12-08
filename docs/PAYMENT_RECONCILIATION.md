# Pagos e idempotencia — regla, resultados y propuesta

**Estado de MISSION_05:** esta regla se implementó y probó solo con sandbox ficticio en la pila local B. No equivale a aceptación BA ni a una conciliación bancaria. Los escenarios y conteos están en [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md).

## Regla del prototipo pendiente de validación funcional externa

El prototipo satisface una obligación solo con una transacción externa autenticada, aprobada, en COP, con la referencia correcta e importe exactamente COP 50.000. Parcial y sobrepago no satisfacen. Toda transacción autenticada se conserva como evidencia y cualquier excepción requiere revisión financiera. No hay recaudos reales ni devolución automática.

## Separación del modelo

- **Obligación:** COP 50.000, `OPEN` o `SATISFIED`.
- **Transacción externa:** una fila por provider + `external_transaction_id`, monto/moneda/referencia/status/fecha de provider clasificados; nunca sobrescribir el hecho original.
- **Evento provider:** filas por `provider + event_id`, vinculadas a la transacción; los distintos eventos del mismo tx quedan relacionados.
- **Entrega webhook:** cada recepción HTTP, `received_at`, resultado de firma, digest y clasificación, incluyendo reintentos/replays.
- **Discrepancia:** tipo parcial/sobrepago/diferencia de payload/segundo tx/referencia u otro, con revisión y resolución autorizada.
- **Conciliación:** estado independiente de que la transacción haya satisfecho obligación: pendiente, conciliada o excepción.

## Procesamiento atómico

1. Hono lee bytes/raw body para verificar la firma sin reformatear JSON. Valida timestamp/replay, proveedor esperado y campos obligatorios. Si falla autenticación, no se interpreta como pago confirmado.
2. Application valida COP, referencia, estado provider y monto. El registro de toda entrega autenticada se realiza aunque falle la regla de importe, porque el hecho debe quedar disponible para revisión.
3. Dentro de transacción `pg` de Hyperdrive: insertar/reconocer event con unique `(provider,event_id)`; comparar digest si el event ID ya existe; insertar/reconocer tx con unique `(provider,external_transaction_id)`; vincular delivery/event/tx; insertar discrepancia si aplica; solo actualizar obligación de `OPEN` a `SATISFIED` si el evento es exacto, válido, no aplicado y una operación condicional gana. Insertar acción de sistema/audit log si la regla lo requiere.
4. Commit. Replay del mismo event/hash confirma recepción ya procesada sin efectos. Mismo event ID y otro digest agrega discrepancia y no cambia la transacción canónica. Eventos distintos con mismo tx ID se anexan al tx y no reaplican pago.
5. Una segunda transacción real para la obligación se preserva como `DIFFERENT_TRANSACTION`; no se aplica segundo recaudo ni se devuelve automáticamente. La obligación permanece satisfecha si el primer tx exacto ya se aplicó. Si aún estaba abierta, revisar el segundo tx como excepción y no satisfacer hasta su verificación.
6. Conciliación de Tesorería se despacha mediante Outbox separado y puede reintentarse; su caída no elimina el pago validado.

RLS permite a Citizen consultar estado agregado solo de su solicitud; funcionario autorizado puede ver atributos operativos mínimos; identificadores externos completos/detalle de firma quedan restringidos a finanzas/integración. Logs guardan IDs de correlación, no secrets, tokens ni datos sensibles completos.

## Decisiones humanas que quedan pendientes

- Si un segundo tx real tras un primer pago exacto bloquea inicio/revisión/resolución hasta revisión de finanzas.
- Tratamiento de pago recibido después de rechazo; no refund automático se mantiene.
- Reglas reales de contracargo, ajuste, compensación y devolución; responsables, evidencia y autorización dual según política financiera.
- Plazo de conciliación, alertas, retención y códigos de reverso del proveedor real.

## Escenarios deterministas requeridos antes de UAT

Exacto válido; monto parcial; monto superior; COP distinta; referencia incorrecta; firma inválida; provider status no pagado; mismo event y mismo payload; mismo event y payload distinto; eventos distintos mismo tx; dos requests concurrentes mismo evento; dos tx distintos misma obligación; timeout antes/después de commit; replay tras respuesta perdida; caída/reintento de Tesorería. Aserciones verifican cantidad de entregas, events, txs, discrepancias, satisfacción y único efecto persistido.

## Resultado observado

Los escenarios PAY-01..22 se ejecutaron contra PostgreSQL local y pasaron. En particular, diez confirmaciones concurrentes del mismo evento producen diez entregas auditadas, un evento de proveedor, una transacción externa, una aplicación por COP 50.000, una notificación y un evento Outbox. Antes del despacho downstream se observan cero recibos de Tesorería; INT-07/08 comprueba aparte una única recepción de Tesorería después de despachar/reintentar.

PAY-17/18 demuestra rollback y reintento; PAY-09..16 registra incompatibilidades y excepciones sin volver a aplicar el pago. Los detalles por ID, resultados persistidos y reporte SQL solo lectura están en `evidence/integrations/2026-12-08/payment-tests-standalone.json`, `payment-tests.json`, `idempotency-readonly.json` e `idempotency-readonly-check.sql`.

La cobertura de líneas no se midió. El pase de escenarios describe cobertura de reglas/afirmaciones comprobadas, no porcentaje de líneas ni aprobación del BA.

## Escenarios deterministas ejecutados

Los escenarios especificados arriba se ejecutaron contra la base local de MISSION_05. Resultado observado: 22/22 PAY, con cobertura de firma/replay, duplicados secuenciales y concurrentes, discrepancias, atomicidad, revisión y Tesorería no disponible. Para INT-01..14, véase la matriz/resultado de [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md). Las pruebas no usaron dinero, pasarela ni reportes bancarios reales.

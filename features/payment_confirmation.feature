@P0 @REQ-PAY-001 @REQ-PAY-004 @REQ-PAY-005 @REQ-PAY-006
Feature: Confirmación idempotente de pagos
  Scenario: Confirmar pago válido
    Given obligación pendiente de COP 50.000
    And webhook autenticado contiene referencia, COP e importe exacto
    When se procesa
    Then pago y evento quedan persistidos
    And conciliación conserva estado separado
  Scenario: Evento idéntico repetido se audita sin segundo efecto
    Given webhook válido ya aplicado
    When se recibe de nuevo
    Then recepción duplicada queda registrada
    And hay una sola transacción aplicada y un recaudo
  Scenario: Dos webhooks idénticos concurrentes
    Given obligación pendiente y dos copias del mismo evento
    When se procesan simultáneamente
    Then PostgreSQL aplica el pago una sola vez
  Scenario: Datos inválidos no cambian obligación
    Given obligación pendiente
    When firma, referencia, importe o moneda son inválidos
    Then no se modifica estado financiero y queda resultado auditable
  Scenario: Misma idempotency key con otro payload
    Given event id aplicado a cierto monto/referencia
    When llega igual event id con contenido distinto
    Then se marca discrepancia y no se sobrescribe original
  Scenario: Segundo txid para igual obligación
    Given primera transacción aplicada
    When llega transacción externa distinta para la obligación
    Then se conserva como excepción sin segundo recaudo automático
  Scenario: Tesorería caída no invalida pago
    Given pago confirmado
    When integración Tesorería falla
    Then pago sigue confirmado y conciliación queda reintentable

@P0 @REQ-INT-001 @REQ-INT-002 @REQ-INT-003
Feature: Expediente simulado y Outbox
  Scenario: Expediente idempotente por radicado
    Given radicación con evento Outbox
    When se reintenta crear expediente del mismo radicado
    Then hay una referencia externa
  Scenario: Estado de sincronización no altera estado administrativo
    Given solicitud SUBMITTED con Outbox pendiente
    When la integración de expediente falla temporalmente
    Then la solicitud permanece SUBMITTED
    And la sincronización aparece pendiente o reintentable
  Scenario: Timeout deja reintento auditable
    Given Outbox pendiente
    And adaptador municipal responde timeout
    When dispatcher reintenta
    Then estado e intentos quedan registrados
    And consumidor no duplica efecto por clave idempotente
  Scenario: Radicación y Outbox atómicos
    Given intento de radicación
    When falla una escritura de la transacción
    Then no queda radicado sin evento ni evento sin radicado

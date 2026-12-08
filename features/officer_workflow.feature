@P0 @REQ-OFF-001 @REQ-OFF-002 @REQ-OFF-003 @REQ-OFF-004
Feature: Bandeja y resolución municipal
  Scenario: Abrir no inicia revisión
    Given solicitud SUBMITTED
    When funcionario autorizado abre detalle
    Then permanece SUBMITTED
  Scenario: Revisión exige pago confirmado
    Given solicitud sin pago confirmado o con discrepancia bloqueante
    When funcionario inicia revisión
    Then se deniega sin fecha ni actuación de inicio
  Scenario: Pago validado permite revisión
    Given solicitud SUBMITTED con pago válido sin discrepancia
    When funcionario autorizado inicia revisión
    Then pasa a UNDER_REVIEW y registra funcionario/fecha
  Scenario: Aprobar registra fecha final
    Given solicitud UNDER_REVIEW
    When funcionario autorizado aprueba
    Then pasa a APPROVED con fecha, resolución, actuación y notificación
    And no puede reabrirse
  Scenario: Rechazo requiere motivo
    Given solicitud UNDER_REVIEW
    When funcionario intenta rechazar sin motivo
    Then se deniega
    When rechaza con motivo
    Then pasa a REJECTED y notifica
  Scenario: Dos resoluciones contradictorias no coexisten
    Given dos funcionarios compiten por resolver una solicitud
    When intentan decisiones incompatibles concurrentes
    Then como máximo una decisión queda persistida

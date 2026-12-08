@P0 @REQ-INT-001 @REQ-INT-002 @REQ-INT-003
Feature: Expediente municipal y Tesorería simulados con Outbox

  Scenario: INT-01 La radicación crea un expediente ficticio
    Given una solicitud radicada con evento Outbox
    When el dispatcher local entrega APPLICATION_SUBMITTED
    Then el adaptador conserva una referencia externa y los metadatos permitidos

  Scenario: INT-02 Reintentar radicación no duplica expediente
    Given un expediente simulado ya creado para el radicado
    When se procesa otra vez el mismo evento
    Then el consumidor devuelve el mismo expediente externo

  Scenario: INT-03 Las actuaciones posteriores se sincronizan en orden
    Given un expediente ya radicado
    When se entregan inicio de revisión y resolución
    Then el historial del expediente conserva la secuencia de actuaciones

  Scenario: INT-04 La indisponibilidad municipal no deshace la radicación local
    Given un evento de expediente pendiente
    When el adaptador simula timeout
    Then el estado local permanece radicado y Outbox queda reintentable

  Scenario: INT-05 El reintento recupera la sincronización
    Given un evento municipal reintentable
    When el adaptador vuelve a estar disponible
    Then el expediente se sincroniza sin duplicados

  Scenario: INT-06 Un evento atrasado no degrada una actuación más reciente
    Given el expediente ya está en un estado posterior
    When se entrega un evento anterior
    Then el consumidor preserva la versión y estado más recientes

  Scenario: INT-07 Tesorería registra un recaudo simulado idempotente
    Given un pago exacto aplicado
    When el Outbox financiero se procesa
    Then existe un recibo ficticio ligado a obligación y transacción

  Scenario: INT-08 Reenviar un evento no duplica el recaudo
    Given un recibo simulado ya registrado
    When se reentrega el evento financiero
    Then la misma referencia externa queda asociada al pago

  Scenario: INT-09 La caída temporal de Tesorería genera un reintento
    Given un evento financiero pendiente
    When Tesorería no está disponible
    Then el pago permanece aplicado y el evento queda reintentable

  Scenario: INT-10 Ejecutores concurrentes reclaman filas distintas sin pisarse
    Given eventos Outbox listos para procesar
    When dos despachadores locales reclaman lotes simultáneos
    Then cada evento tiene como máximo un lease activo

  Scenario: INT-11 Repetir después del efecto externo no duplica el efecto
    Given Tesorería guardó el efecto externo simulado
    When falla el dispatcher antes de confirmar entrega local
    Then el reintento encuentra el mismo efecto externo idempotente

  Scenario: INT-12 Un lease abandonado se recupera al expirar
    Given un evento reclamado por un ejecutor que dejó de trabajar
    When vence el lease
    Then otro ejecutor puede reclamarlo y completar la entrega

  Scenario: INT-13 Agotar reintentos deja un evento auditable en dead letter
    Given un adaptador que falla temporalmente
    When se supera el límite configurado
    Then Outbox registra DEAD_LETTER e intervención pendiente

  Scenario: INT-14 El despacho no tiene una ruta HTTP pública de administración
    When un ciudadano o funcionario intenta invocar el dispatcher por HTTP
    Then no existe un endpoint que ejecute o autorice el despacho

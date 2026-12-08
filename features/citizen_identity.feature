@P0 @REQ-IAM-001 @REQ-IAM-004
Feature: Identidad ciudadana y rol
  Scenario: Registrar persona natural
    Given una persona ficticia sin cuenta
    When registra documento, nombre, email confirmado, dirección y teléfono
    Then obtiene identidad vinculada a persona y rol CITIZEN
  Scenario: Registrar persona jurídica
    Given una entidad ficticia y representante
    When el representante vincula su usuario a la entidad
    Then identidad, entidad y rol permanecen separados
    And la representación aparece como simulada
  Scenario: Ciudadano no se concede rol privilegiado
    Given una sesión CITIZEN
    When intenta cambiar su propio rol a OFFICER
    Then backend deniega la operación

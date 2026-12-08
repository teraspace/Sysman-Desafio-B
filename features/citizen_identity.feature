@P0 @REQ-IAM-001 @REQ-IAM-004 @REQ-IAM-005 @REQ-IAM-006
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
  Scenario: Representar más de una persona jurídica
    Given una persona natural con dos representaciones sintéticas explícitas
    When inicia una acción en nombre de cualquiera de ellas
    Then solo puede elegir las entidades vinculadas a su identidad
    And conocer el NIT de otra entidad no concede acceso
  Scenario: Documento normalizado es único
    Given un documento registrado con espacios o separadores normalizados
    When se intenta registrar el mismo tipo y número con otros separadores
    Then se rechaza el duplicado normalizado
  Scenario: Ciudadano no se concede rol privilegiado
    Given una sesión CITIZEN
    When intenta cambiar su propio rol a OFFICER
    Then backend deniega la operación

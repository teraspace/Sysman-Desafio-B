@P0 @REQ-IAM-004 @REQ-IAM-005 @REQ-SEC-001
Feature: Acceso restringido
  Scenario: Ciudadano no accede a solicitud de tercero
    Given sesión de un ciudadano y solicitud ajena
    When consulta radicado o anexo directamente
    Then recibe acceso denegado sin datos del tercero
  Scenario: Ciudadano no entra al backoffice
    Given rol CITIZEN
    When invoca API de funcionario
    Then backend y persistencia deniegan
  Scenario: Usuario anónimo no lee solicitud privada
    Given sesión ausente
    When consulta solicitud o anexo
    Then recibe acceso denegado
  Scenario: Secreto privilegiado no llega al navegador
    Given configuración del cliente
    When se inspecciona bundle
    Then no contiene service_role ni secreto

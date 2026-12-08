@P0 @REQ-IAM-004 @REQ-IAM-005 @REQ-SEC-001
Feature: Acceso restringido
  Scenario: Ciudadano no accede a solicitud de tercero
    Given sesión de un ciudadano y solicitud ajena
    When consulta radicado o anexo directamente
    Then recibe acceso denegado sin datos del tercero
  @OFFICER-02
  Scenario: Ciudadano no entra al backoffice
    Given rol CITIZEN
    When invoca API de funcionario
    Then backend y persistencia deniegan
  Scenario: Usuario anónimo no lee solicitud privada
    Given sesión ausente
    When consulta solicitud o anexo
    Then recibe acceso denegado
  @OFFICER-03
  Scenario: Ciudadano no resuelve mediante API
    Given una sesión CITIZEN autenticada y una solicitud UNDER_REVIEW ajena
    When invoca endpoints de inicio, aprobación o rechazo
    Then la API y PostgreSQL niegan cada operación sin efectos

  @OFFICER-23
  Scenario: Ciudadano no consulta resultado ni anexo ajenos
    Given solicitudes resueltas y anexos de otro ciudadano
    When consulta resultado o descarga por identificador ajeno
    Then no recibe datos ni una URL firmada

  @OFFICER-24
  Scenario: No se eluden reglas con persistencia directa
    Given una sesión CITIZEN u OFFICER sin privilegio de migración
    When intenta alterar estado o insertar actuación directamente
    Then PostgreSQL deniega la escritura fuera de los casos de uso autorizados

  Scenario: Secreto privilegiado no llega al navegador
    Given configuración del cliente
    When se inspecciona bundle
    Then no contiene service_role ni secreto

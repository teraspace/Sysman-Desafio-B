@P0 @REQ-CASE-001 @REQ-CASE-004 @REQ-CASE-005 @REQ-CASE-006
Feature: Borrador, anexos y radicación
  Scenario: Continuar borrador
    Given ciudadano inició solicitud
    When guarda avance parcial
    Then puede continuar y retirar anexos mientras siga en DRAFT
  Scenario: Radicar solicitud válida
    Given formulario válido, predio identificado, anexo persistido y confirmación
    When ciudadano radica
    Then obtiene radicado MOS-AAAA-###### único e inmutable
    And se crea obligación ficticia COP 50.000
    And actuación y evento Outbox se asocian a radicación
  Scenario: Sin anexo no radica
    Given no hay anexo válido persistido
    When intenta radicar
    Then no se crea radicado ni obligación
  Scenario: Archivo con contenido inválido es rechazado
    Given extensión o MIME declarado no coincide con contenido real
    When intenta adjuntar archivo
    Then backend deniega el archivo
  Scenario: Aplicar límites de archivo
    Given cinco anexos dentro de 5 MB
    When agrega un sexto o uno mayor
    Then backend deniega la operación
  Scenario: Doble envío concurrente produce un radicado
    Given borrador completo y dos solicitudes concurrentes de radicación
    When ambas envían el mismo borrador
    Then persiste como máximo un radicado y una obligación
  Scenario: Solicitud radicada es inmutable
    Given solicitud SUBMITTED
    When ciudadano modifica descripción o anexo
    Then backend deniega el cambio

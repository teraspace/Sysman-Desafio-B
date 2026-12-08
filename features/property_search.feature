@P0 @REQ-PROP-001 @REQ-PROP-005 @BR-PROP-01
Feature: Búsqueda e identificación de predios
  Scenario: Buscar predios vinculados a identidad autorizada
    Given una persona vinculada a predios ficticios y existe un predio de tercero
    When busca por su documento autenticado
    Then solo recibe predios vinculados y no datos del tercero
  Scenario: Preservar ficha de 25 dígitos
    Given ficha ficticia con ceros iniciales
    When busca por ficha catastral
    Then conserva texto y exige exactamente 25 dígitos
  Scenario: Identificación manual pendiente
    Given una búsqueda sin coincidencias
    When aporta dirección e identificador predial
    Then la identificación queda pendiente
    And catálogo no cambia
  Scenario: Coincidencia no prueba autorización legal
    Given un predio visible a la cuenta
    When no hay evidencia de relación requerida
    Then no se interpreta coincidencia como permiso de intervención

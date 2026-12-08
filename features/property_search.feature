@P0 @REQ-PROP-001 @REQ-PROP-005 @REQ-PROP-006 @REQ-PROP-007 @REQ-PROP-008 @BR-PROP-01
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
  Scenario Outline: Declarar relación para revisión humana
    Given una persona autenticada y un predio ficticio
    When declara relación "<relacion>" y adjunta soportes
    Then la solicitud conserva declaración y referencias de evidencia
    And no afirma verificación oficial de propiedad, identidad o representación
    Examples:
      | relacion |
      | propietario |
      | copropietario |
      | representante autorizado |
      | otra |
  Scenario: Predio manual conserva snapshot y no modifica catálogo
    Given una identificación manual marcada pendiente
    When el ciudadano radica y después un funcionario verifica el predio
    Then el snapshot de radicación permanece igual
    And el catálogo catastral no recibe cambios
  Scenario: No aprobar sin checklist de relación
    Given una solicitud en revisión sin registro de revisión de identificación, relación y soportes
    When el funcionario intenta aprobar
    Then la aprobación es denegada
  Scenario: Identidad y documento normalizado únicos
    Given una persona con documento ficticio normalizado
    When otra cuenta intenta crear una persona con el mismo tipo y número normalizado
    Then se deniega el duplicado
    And conocer un NIT no concede acceso a la persona jurídica

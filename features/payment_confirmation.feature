@P0 @REQ-PAY-001 @REQ-PAY-004 @REQ-PAY-005 @REQ-PAY-006 @REQ-PAY-007
Feature: Pago simulado, confirmación autenticada y aplicación idempotente

  Scenario: PAY-01 El ciudadano consulta su obligación
    Given una obligación persistida para el ciudadano autenticado
    When consulta el recibo
    Then ve radicado, referencia, concepto, importe, moneda y estado financiero

  Scenario: PAY-02 El ciudadano no consulta ni inicia pagos ajenos
    Given una obligación de otro ciudadano
    When manipula el identificador de la solicitud
    Then el backend deniega la consulta y no inicia una transacción

  Scenario: PAY-03 La pasarela simulada crea una transacción desde persistencia
    Given una obligación propia abierta
    When el ciudadano inicia el pago ficticio
    Then el backend obtiene la referencia e importe desde PostgreSQL
    And genera identificadores externos ficticios sin solicitar datos financieros

  Scenario: PAY-04 Un webhook con HMAC y timestamp válidos se procesa
    Given un evento estricto firmado sobre el cuerpo original
    When llega dentro de la tolerancia temporal
    Then la confirmación se valida y persiste antes de responder

  Scenario: PAY-05 Una firma ausente o inválida se rechaza
    When llega un webhook sin autenticación válida
    Then responde no autorizado y no cambia el estado financiero

  Scenario: PAY-06 La alteración del cuerpo firmado se rechaza
    Given un cuerpo firmado por el adaptador simulado
    When cambia un byte del cuerpo antes de enviarlo
    Then la firma deja de validar y no se aplica el pago

  Scenario: PAY-07 Un mismo evento repetido deja un único efecto
    Given una confirmación ya procesada
    When se recibe de nuevo con el mismo identificador y payload
    Then se registra la recepción y no se duplica transacción, recaudo, notificación ni Outbox

  Scenario: PAY-08 Copias concurrentes de un mismo evento se serializan
    Given diez confirmaciones firmadas del mismo evento válido
    When PostgreSQL las procesa concurrentemente
    Then queda una transacción y una aplicación del importe exacto

  Scenario: PAY-09 Eventos distintos de una transacción se vinculan al mismo pago
    Given una transacción externa ya persistida
    When llega un evento diferente para el mismo identificador externo y mismos datos
    Then se conserva cada evento sin reaplicar el pago

  Scenario: PAY-10 Un identificador de transacción con importe incompatible queda en discrepancia
    Given una transacción externa canónica
    When otro evento firmado reutiliza el identificador con datos incompatibles
    Then se conserva el conflicto y no se sobrescribe ni se aplica otro pago

  Scenario: PAY-11 Una referencia desconocida queda en cuarentena financiera
    When llega una confirmación firmada sin obligación correspondiente
    Then se conserva el evento y se registra una discrepancia no aplicada

  Scenario Outline: PAY-12 y PAY-13 Pago parcial o sobrepago no satisface la obligación
    Given una obligación de COP 50.000
    When llega un pago autenticado por <importe> COP
    Then la transacción se conserva como discrepancia
    And la obligación continúa abierta
    Examples:
      | importe |
      | 25000   |
      | 75000   |

  Scenario: PAY-14 Una moneda diferente de COP no satisface la obligación
    When llega una confirmación válida en otra moneda
    Then se preserva la discrepancia sin aplicar el importe

  Scenario: PAY-15 Una segunda transacción se conserva sin segundo recaudo
    Given una obligación satisfecha por una transacción exacta
    When llega otra transacción externa diferente
    Then el pago original permanece válido
    And la segunda transacción queda como excepción sin devolución automática

  Scenario: PAY-16 Transacciones diferentes concurrentes aplican como máximo una vez
    Given una obligación abierta
    When dos transacciones externas válidas compiten por ella
    Then PostgreSQL aplica una sola y conserva la otra como discrepancia

  Scenario: PAY-17 Un fallo provocado revierte todos los efectos financieros locales
    Given una confirmación exacta
    When ocurre un error dentro de la transacción de aplicación
    Then no queda pago aplicado, actuación, notificación ni Outbox parcial

  Scenario: PAY-18 Un reintento posterior al rollback aplica el pago una sola vez
    Given un evento cuyo intento previo hizo rollback
    When se reintenta la confirmación válida
    Then la obligación se satisface y el único efecto queda persistido

  Scenario: PAY-19 El pago conserva consistencia transaccional
    When una confirmación exacta se confirma
    Then evento, transacción, obligación, actuación, conciliación, notificación y Outbox coinciden

  Scenario: PAY-20 No se permite iniciar revisión sin pago válido
    Given una obligación abierta o en excepción
    When el funcionario intenta iniciar revisión
    Then la precondición existente deniega la transición

  Scenario: PAY-21 El pago válido habilita la revisión por el caso de uso existente
    Given una obligación satisfecha por un pago exacto aplicado
    When el funcionario inicia revisión mediante la API
    Then la transición administrativa se confirma

  Scenario: PAY-22 La caída de Tesorería no invalida el pago aplicado
    Given un pago exacto confirmado
    When Tesorería simulada no está disponible
    Then el pago permanece aplicado y su conciliación queda reintentable

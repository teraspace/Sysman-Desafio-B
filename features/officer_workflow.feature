@MISSION_04
Feature: Backoffice y resolución municipal
  Como funcionario autorizado del municipio sintético
  Quiero revisar solicitudes radicadas y resolverlas
  Para mantener una decisión administrativa trazable y atómica

  @OFFICER-01
  Scenario: Funcionario autorizado accede al backoffice
    Given una identidad autenticada con asignación OFFICER activa en Mosquera
    When abre el backoffice
    Then ve su sesión y la bandeja autorizada del municipio

  @OFFICER-04
  Scenario: La bandeja excluye borradores
    Given hay solicitudes DRAFT y solicitudes radicadas dentro del ámbito
    When el funcionario consulta la bandeja
    Then no aparecen borradores ciudadanos

  @OFFICER-05
  Scenario: Los filtros y la búsqueda respetan el ámbito
    Given hay radicados con estados, documentos y predios ficticios distintos
    When filtra por estado o busca radicado, documento o predio
    Then solo aparecen coincidencias autorizadas y paginadas

  @OFFICER-06
  Scenario: Abrir un detalle no cambia el estado
    Given una solicitud SUBMITTED
    When el funcionario autorizado consulta su detalle
    Then continúa SUBMITTED y no se crea actuación

  @OFFICER-07
  Scenario: El funcionario autorizado abre anexos privados
    Given una solicitud del ámbito con un anexo validado
    When el funcionario autorizado solicita su descarga
    Then recibe una URL firmada temporal para ese anexo

  @OFFICER-08
  Scenario: No iniciar revisión sin pago válido
    Given una solicitud SUBMITTED sin pago aplicado exacto
    When el funcionario intenta iniciar revisión
    Then se deniega y no se persisten fecha ni actuación

  @OFFICER-09
  Scenario: Iniciar revisión con pago válido
    Given una solicitud SUBMITTED con obligación satisfecha por pago exacto
    When un funcionario autorizado inicia revisión
    Then pasa a UNDER_REVIEW con fecha, responsable y actuación persistidos

  @OFFICER-10
  Scenario: Una discrepancia bloqueante impide revisar
    Given una solicitud con discrepancia financiera bloqueante abierta
    When el funcionario intenta iniciar revisión
    Then se deniega sin cambiar estado ni crear efectos

  @OFFICER-11
  Scenario: Un segundo pago no invalida el pago aplicado válido
    Given la obligación está satisfecha por un pago exacto y existe otro transaction_id como excepción
    When el funcionario inicia revisión
    Then el pago aplicado conserva validez y la solicitud pasa a UNDER_REVIEW

  @OFFICER-12
  Scenario: No aprobar con checklist incompleto
    Given una solicitud UNDER_REVIEW con al menos un control obligatorio pendiente
    When el funcionario intenta aprobar
    Then se deniega y la solicitud permanece UNDER_REVIEW

  @OFFICER-13
  Scenario: Predio manual requiere verificación
    Given una solicitud de predio manual sin verificación registrada
    When el funcionario intenta aprobar con los demás controles conformes
    Then se deniega y la solicitud permanece UNDER_REVIEW

  @OFFICER-14
  Scenario: Aprobar registra estado y fechas
    Given una solicitud pagada UNDER_REVIEW con checklist conforme
    When el funcionario la aprueba
    Then se persisten APPROVED, reviewed_at, resolved_at, actor y actuación

  @OFFICER-15
  Scenario: Rechazar requiere motivo
    Given una solicitud UNDER_REVIEW
    When el funcionario intenta rechazar con motivo vacío
    Then se deniega sin resolver la solicitud

  @OFFICER-16
  Scenario: Rechazar registra motivo y resultado
    Given una solicitud UNDER_REVIEW
    When el funcionario la rechaza con motivo válido
    Then se persisten REJECTED, fechas, actor, motivo y actuación

  @OFFICER-17
  Scenario: No hay saltos ni reaperturas
    Given una solicitud DRAFT, SUBMITTED o terminal
    When se intenta una transición no permitida
    Then se deniega y se conserva el estado original

  @OFFICER-18
  Scenario: Aprobación y rechazo concurrentes tienen un solo ganador
    Given dos funcionarios autorizados resuelven a la vez la misma solicitud
    When uno aprueba y el otro rechaza
    Then una sola resolución y sus efectos quedan persistidos

  @OFFICER-19
  Scenario: Un fallo tardío revierte todos los efectos
    Given el almacenamiento de Outbox provoca un error después de actualizar el estado
    When se ejecuta una transición administrativa
    Then no quedan estado, actuación, notificación ni Outbox parciales

  @OFFICER-20
  Scenario: Un reintento idempotente no duplica efectos
    Given una transición ya completada con una clave de idempotencia
    When se reenvía la misma operación y el mismo contenido
    Then se devuelve el resultado previo sin actuaciones duplicadas

  @OFFICER-21
  Scenario: Actuación, notificación y Outbox son atómicos
    Given una solicitud elegible para iniciar revisión o resolver
    When la transición administrativa confirma
    Then estado, actuación, notificación y evento Outbox persisten juntos

  @OFFICER-22
  Scenario: El ciudadano consulta el resultado propio
    Given una solicitud propia aprobada o rechazada
    When el ciudadano consulta su seguimiento
    Then ve resultado, fecha, motivo de rechazo e historial autorizado

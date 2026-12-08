@P1 @REQ-OFF-005 @REQ-CASE-008
Feature: Notificaciones internas
  Scenario: Notificar decisión
    Given solicitud en revisión
    When funcionario aprueba o rechaza
    Then dueño recibe notificación interna de actuación autorizada
  Scenario: Constancia demostrativa
    Given solicitud APPROVED
    When ciudadano descarga constancia
    Then documento declara que no tiene validez jurídica

# Modelo conceptual MISSION_00

User identidad; Person; PersonPropertyRelationship; Property; PermitApplication con snapshot; Attachment privado; AdministrativeAction; PaymentObligation; PaymentEvent; PaymentTransaction; ReconciliationRecord; MunicipalCaseReference; Notification; OutboxEvent; IdempotencyRecord.

Persona-predio muchos-a-muchos. Solicitud conserva snapshot y mantiene estado admin separado de financiero. Una obligación puede registrar eventos repetidos; aplicación financiera como máximo una vez y discrepancia para segundo txid. No es esquema ni clases implementadas; no define PK/FK/SQL.

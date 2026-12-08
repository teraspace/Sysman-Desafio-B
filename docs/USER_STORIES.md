# Historias de usuario

**Estado:** alcance de MISSION_00 aprobado explícitamente por el usuario el 2026-12-07; no equivale a aceptación de BA, Sysman o alcaldía. Reglas municipales reales pendientes.

- **US-CIT-01 P0:** como ciudadano natural o representante explícito, quiero autenticarme separado de las personas que puedo representar. REQ-IAM-001..006; `citizen_identity`.
- **US-CIT-02 P0:** como ciudadano, quiero buscar predios autorizados sin revelar terceros. REQ-PROP-001..004; `property_search`.
- **US-CIT-03 P0:** quiero declarar relación con el predio y adjuntar evidencia para revisión humana. REQ-PROP-006/007; `property_search`, `officer_workflow`.
- **US-CIT-04 P0:** quiero indicar predio manual, conservarlo pendiente y radicar manteniendo snapshot. REQ-PROP-005/008, REQ-CASE-005/009; `property_search`, `filing_submission`.
- **US-CIT-05 P0:** quiero guardar y continuar borradores. REQ-CASE-001..003.
- **US-CIT-06 P0:** quiero adjuntar documentos privados validados. REQ-CASE-004, REQ-SEC-001.
- **US-CIT-07 P0:** quiero radicar una vez, obtener número local y obligación de COP 50.000. REQ-CASE-005..009, REQ-PAY-001.
- **US-CIT-08 P0:** quiero consultar mis estados y actuaciones sin acceso a terceros. REQ-CASE-008, REQ-IAM-004.
- **US-OFF-01 P0:** quiero buscar/consultar sin iniciar revisión automáticamente. REQ-OFF-001/002.
- **US-OFF-02 P0:** quiero iniciar revisión solo con pago exacto validado y sin discrepancia bloqueante. REQ-OFF-003/004.
- **US-OFF-03 P0:** quiero registrar revisión de identificación, relación y soportes y verificar predio manual antes de aprobar. REQ-OFF-006.
- **US-OFF-04 P0:** quiero aprobar/rechazar con fechas UTC, actor, actuación y motivo cuando aplique. REQ-OFF-005/007/008.
- **US-PAY-01 P0:** como responsable financiero, quiero que repetición de evento y varios eventos de un mismo tx no dupliquen recaudo. REQ-PAY-002..005.
- **US-PAY-02 P0:** quiero conservar pagos parciales, sobrepagos y segundo tx como discrepancia sin satisfacer/aplicar dos veces. REQ-PAY-005..007.
- **US-INT-01 P1:** quiero sincronizar expediente eventual e idempotentemente sin bloquear radicación. REQ-CASE-009, REQ-INT-001..004.
- **US-UAT-01 P0:** como evaluador, quiero demo ficticia reproducible, documentada y sin secretos expuestos. REQ-UAT-001.

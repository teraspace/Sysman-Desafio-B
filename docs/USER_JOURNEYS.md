# Recorridos propuestos

CI-01 ciudadano: login → búsqueda/identificación manual → describir cambio → anexo válido → resumen/veracidad → radicado/obligación → pago simulado → seguimiento de estados separados.

CI-02 representante jurídico: cuenta vinculada → búsqueda por NIT → declaración de relación → misma radicación; representación es simulada.

OF-01 funcionario: bandeja → abrir sin transicionar → comprobar pago → iniciar revisión → aprobar/rechazar con actor/fecha/motivo → actuación/notificación.

PAY-01: webhook autenticado → validar → persistir; duplicado concurrente un efecto; otro txid discrepancia; Tesorería caída conserva pago y retry.

INT-01: radicación y Outbox atómicos; adaptador expediente reintenta idempotentemente.

No son recorridos de sistema real. Reembolso real, apelación, subsanación, correo y juicio profesional quedan fuera.

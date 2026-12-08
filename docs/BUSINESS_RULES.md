# Reglas de negocio — MISSION_00 aprobada

Las reglas siguientes fueron aprobadas explícitamente por el usuario el 2026-12-07 para el prototipo y conforme a `docs/ASSUMPTIONS.md`. No equivalen a norma municipal ni a aprobación de BA/Sysman/alcaldía.

## Identidad y predios

- **BR-IAM-01:** identidad de autenticación, persona, rol y autorización son conceptos separados.
- **BR-IAM-02:** CITIZEN no puede asignarse OFFICER ni una identidad de máquina obtiene rol humano.
- **BR-IAM-03:** documento normalizado por tipo+número es único.
- **BR-IAM-04:** acceso a persona jurídica requiere representación explícita; saber el NIT no concede acceso. Vínculos de demo son sintéticos.
- **BR-PROP-01:** encontrar o estar vinculado a un predio no acredita autoridad ni revela titulares ajenos.
- **BR-PROP-02:** ficha ficticia se guarda como texto de 25 dígitos, con ceros.
- **BR-PROP-03:** ciudadano declara relación (propietario/copropietario/representante/otra) y aporta soportes; se conserva como evidencia sin validación oficial.
- **BR-PROP-04:** antes de aprobar, funcionario registra revisión de identificación, relación y soportes.
- **BR-PROP-05:** predio manual puede radicarse, queda pendiente, no muta catálogo y conserva snapshot; funcionario registra verificación antes de aprobar.

## Solicitud y actuación

- **BR-CASE-01:** radicar exige formulario válido, predio, anexo válido, declaración de veracidad y declaración/evidencia de relación.
- **BR-CASE-02:** portal crea radicado local único e inmutable; año en `America/Bogota`, concurrencia protegida y sin `MAX(id)+1`.
- **BR-CASE-03:** solicitud, snapshot, radicado, obligación, actuación inicial y Outbox se guardan en una transacción.
- **BR-CASE-04:** indisponibilidad externa no cancela radicación; sync eventual no cambia estado administrativo.
- **BR-CASE-05:** máquina administrativa `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED|REJECTED`; no saltos, auto-inicio al abrir ni reversa de terminales.
- **BR-CASE-06:** iniciar revisión exige obligación satisfecha y ausencia de discrepancia bloqueante. Aprobar exige checklist de relación/evidencia y, en predio manual, verificación.
- **BR-CASE-07:** toda actuación registra actor, fecha UTC, acción y resultado; rechazo requiere motivo.
- **BR-CASE-08:** transición, actuación y fechas se actualizan atómicamente; solo una resolución concurrente persiste.
- **BR-TIME-01:** persistir UTC y mostrar `America/Bogota`. Inicio marca `review_started_at`; aprobar/rechazar marca `reviewed_at` y `resolved_at`.

## Archivos

- **BR-FILE-01:** 1–5 PDF/JPG/PNG hasta 5 MB cada uno; servidor valida contenido y autorización.
- **BR-FILE-02:** archivos privados; IDOR/ruta conocida no da acceso.
- **BR-FILE-03:** anexos de borrador se pueden retirar; los radicados no se editan por ciudadano.

## Finanzas e integración

- **BR-PAY-01:** obligación demo exacta COP 50.000; solo transacción autenticada, exitosa, en COP, con referencia y monto exactos puede satisfacerla.
- **BR-PAY-02:** parcial o sobrepago autenticado se conserva como discrepancia y no satisface obligación.
- **BR-PAY-03:** replay del mismo evento o eventos distintos del mismo transaction ID no repiten aplicación.
- **BR-PAY-04:** segundo transaction ID real se guarda como excepción; sin segundo recaudo ni devolución automática. Si el pago original exacto mantiene satisfecha la obligación, la excepción no bloquea automáticamente el trámite.
- **BR-PAY-05:** mismo event ID con payload incompatible no sobrescribe original y crea discrepancia auditable.
- **BR-PAY-06:** pago y conciliación son estados distintos; fallo de Tesorería no borra pago. Compensación/devolución requiere autorización humana e idempotencia.
- **BR-INT-01:** Outbox se escribe en la transacción de origen; despacho posterior al commit, al menos una vez, consumo idempotente; no se promete exactly-once.
- **BR-INT-02:** expediente idempotente por radicado y su sincronización se muestra aparte del trámite.

**Resultado experimental MISSION_05:** PAY-01..22 e INT-01..14 pasan en la pila local B con datos y adaptadores sintéticos; la ráfaga PAY-08 confirma que las entregas repetidas conservan una sola aplicación. Este resultado verifica comportamiento técnico del prototipo, no valida tarifas, excepciones, devoluciones ni interpretación municipal con BA o responsables financieros. Véase [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md).

## IA y demo

- **BR-AI-01:** IA puede proponer artefactos de desarrollo, pero no decide elegibilidad, identidad, autorización, estado o dinero ni participa en runtime.
- **BR-DEMO-01:** datos/proveedores ficticios; el demo no es oficial y no produce licencia ni acto jurídico.

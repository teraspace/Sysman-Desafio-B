# Requisitos formalizados — borrador

IAM: REQ-IAM-001 alta natural/jurídica, correo confirmado y representante; 002 separar User/Person/Role, no género; 003 funcionarios aprovisionados; 004 citizen no obtiene officer; 005 acceso propio/autorizado.

Predios: REQ-PROP-001 buscar por documento vinculado/ficha/matrícula; 002 ficha reportada 25 dígitos y texto con ceros; 003 relación muchos-a-muchos; 004 no revelar titulares y coincidencia no acredita autoridad; 005 identificación manual con dirección/id, pendiente y sin cambiar catálogo.

Caso: REQ-CASE-001 wizard predio/intervención/anexos/confirmación; 002 tipo/uso/áreas/estructura/justificación; 003 borrador y quitar anexos antes de enviar; 004 1–5 PDF/JPG/PNG hasta 5 MB, validar servidor; 005 resumen/veracidad/datos/anexo persistidos; 006 radicado MOS-AAAA-###### único, inmutable, año America/Bogota, concurrente, no MAX(id)+1; 007 radicado no editable/borrable, rechazo terminal; 008 seguimiento de estados y datos autorizados.

Funcionario: REQ-OFF-001 bandeja paginada/búsqueda; 002 abrir no cambia; 003 DRAFT→SUBMITTED→UNDER_REVIEW→APPROVED o REJECTED, terminales; 004 funcionario autorizado y pago validado antes de review; 005 fecha/actor/actuación, rechazo con motivo/notificación; 006 atomicidad y no doble resolución.

Pago/integración: REQ-PAY-001 obligación ficticia COP 50.000 al radicar; 002 webhook autenticado con event/tx/provider/ref/amount/currency/status/date; 003 validar firma/monto/COP/ref/estado, dinero exacto; 004 duplicado idempotente auditado, conflicto no sobrescribe; 005 segundo txid para misma obligación discrepancia, no recaudo doble; 006 separar pago/conciliación; 007 no refund automático. REQ-INT-001 adaptadores simulados predio/expediente/pago/tesorería; 002 expediente idempotente por radicado; 003 Outbox atómico, retry/reentrega idempotente.

No funcionales: REQ-SEC-001 Auth/RBAC/RLS/Storage privado, signed URLs, IDOR/BOLA, no exponer service_role; QUAL-001 unit/integration/Playwright; QUAL-002 demostrar pagos duplicados concurrentes con efecto PostgreSQL; QUAL-003 Gherkin no es test; UX-001 español/accesible/demo sin marcas; TECH-001 stack indicado aún por validar; CLOUD-001 no recursos/deploy sin aprobación; OPS-001 Mac 8 GiB informado, estado actual no medido; AI-001 sin LLM runtime/determinismo; AI-002 no enviar datos/secrets reales; UAT-001 demo/guía/credenciales seguras; UAT-002 reset y aislamiento; LEGAL-001 sin validez jurídica.

P0: recorrido citizen, radicar/anexar/seguir, backoffice/revisión/aprobación/fecha, acceso, pago simulado/duplicado, pruebas, plan y docs. P1: rechazo, notificaciones, PDF, expediente, Outbox básico, dashboard. P2: banco, compensaciones, devoluciones, integración real, observabilidad/DR. Seguridad/idempotencia no se recortan.

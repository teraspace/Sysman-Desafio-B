# Requisitos formalizados — MISSION_00 aprobada

**Estado funcional:** aprobados explícitamente por el usuario el 2026-12-07, sujetos a las resoluciones de `docs/ASSUMPTIONS.md`. Esta aprobación no es aprobación de BA, Sysman ni alcaldía. Comportamientos no contrastados con sistemas reales son requisitos de prototipo.

## Identidad, personas y autorización

- **REQ-IAM-001:** permitir cuentas ciudadanas asociadas con persona natural o jurídica y correo confirmado.
- **REQ-IAM-002:** separar identidad de autenticación, persona y autorización; no solicitar género.
- **REQ-IAM-003:** aprovisionar funcionarios mediante proceso autorizado; CITIZEN no puede asignarse OFFICER.
- **REQ-IAM-004:** limitar el acceso a solicitudes propias o a personas jurídicas representadas explícitamente.
- **REQ-IAM-005:** normalizar tipo y número de documento y garantizar su unicidad. Un usuario que conozca un NIT no obtiene acceso a la persona jurídica.
- **REQ-IAM-006:** permitir que una persona natural represente a varias personas jurídicas y que una persona jurídica tenga varios representantes explícitos. El vínculo del prototipo es sintético; no consulta un registro legal externo.

## Predios y declaración de relación

- **REQ-PROP-001:** buscar predios ficticios por documento vinculado, ficha catastral o matrícula.
- **REQ-PROP-002:** tratar la ficha como texto de exactamente 25 dígitos, preservando ceros iniciales; esta longitud se reportó desde Simona y no proviene de fuente catastral oficial.
- **REQ-PROP-003:** modelar la relación persona-predio muchos-a-muchos y no revelar información de titulares ajenos.
- **REQ-PROP-004:** una coincidencia de búsqueda no demuestra autorización para intervenir.
- **REQ-PROP-005:** permitir identificación manual mediante dirección y al menos un identificador; marcarla pendiente, no modificar el catálogo y permitir radicar conservando un snapshot.
- **REQ-PROP-006:** al radicar, el solicitante declara propietario, copropietario, representante autorizado u otra relación y aporta soportes como evidencia para revisión humana. No hay verificación oficial de propiedad, identidad o representación.
- **REQ-PROP-007:** antes de aprobar, el funcionario registra que revisó identificación, relación declarada y soportes. Si la relación es “otra”, registra detalle y evidencia revisada.
- **REQ-PROP-008:** si la identificación manual está pendiente, el funcionario registra su verificación antes de aprobar; esta acción no actualiza el catálogo catastral simulado.

## Solicitud, radicación y seguimiento

- **REQ-CASE-001:** ofrecer wizard de predio, intervención, anexos y confirmación; conservar borrador editable antes de radicar.
- **REQ-CASE-002:** capturar tipo/uso de inmueble, tipo y descripción de modificación, áreas, impacto estructural, cambio de área construida y justificación.
- **REQ-CASE-003:** permitir retirar anexos solo mientras la solicitud sea borrador.
- **REQ-CASE-004:** aceptar 1–5 PDF/JPG/PNG, máximo 5 MB por archivo; validar contenido, tamaño, cantidad y autorización en servidor.
- **REQ-CASE-005:** persistir resumen confirmado, declaración de veracidad y snapshot del predio/solicitante al radicar.
- **REQ-CASE-006:** generar radicado local único e inmutable con año `America/Bogota`, resistente a concurrencia y sin `MAX(id)+1`. Formato propuesto de demo: `MOS-AAAA-######`.
- **REQ-CASE-007:** no permitir editar o eliminar una solicitud radicada; APPROVED y REJECTED son estados terminales.
- **REQ-CASE-008:** permitir seguimiento de estados administrativos, financieros y de sincronización como dimensiones separadas; proteger actuaciones/documentos por propietario y ámbito.
- **REQ-CASE-009:** la indisponibilidad del expediente municipal no bloquea la radicación. Solicitud, radicado local, actuación inicial y evento Outbox se guardan atómicamente; el expediente externo se sincroniza de forma eventual e idempotente.

## Backoffice, actuaciones y tiempo

- **REQ-OFF-001:** bandeja paginada y filtros por radicado, estado, documento y predio dentro del ámbito autorizado.
- **REQ-OFF-002:** consultar un detalle no inicia revisión.
- **REQ-OFF-003:** permitir SUBMITTED → UNDER_REVIEW → APPROVED o REJECTED, sin saltos ni reversa de estados terminales.
- **REQ-OFF-004:** iniciar revisión solo con obligación satisfecha por pago exacto y validado y sin discrepancia bloqueante.
- **REQ-OFF-005:** registrar actor, fecha y actuación; rechazo requiere motivo.
- **REQ-OFF-006:** aprobar requiere revisión documentada de identidad, relación declarada y soportes; para predio manual, verificación registrada.
- **REQ-OFF-007:** registrar `created_at`, `updated_at`, `submitted_at`, `review_started_at`, `reviewed_at` y `resolved_at`. `review_started_at` se fija al iniciar; `reviewed_at` y `resolved_at` al aprobar o rechazar. Persistir UTC y presentar `America/Bogota`; cada actuación identifica al funcionario responsable.
- **REQ-OFF-008:** actualizar transición, actuación y campos temporales en una operación atómica y evitar doble resolución concurrente.

## Pago, conciliación e integraciones

- **REQ-PAY-001:** generar obligación ficticia por exactamente COP 50.000 al radicar.
- **REQ-PAY-002:** recibir webhooks autenticados con ID de evento/transacción, referencia, monto, moneda, estado y fecha.
- **REQ-PAY-003:** validar firma, referencia, estado, COP e importe exacto antes de satisfacer obligación.
- **REQ-PAY-004:** aplicar idempotencia bajo repetición/concurrencia; mismo evento o eventos distintos de la misma transacción externa no producen efecto financiero duplicado.
- **REQ-PAY-005:** una transacción externa distinta para la obligación se conserva como evidencia/excepción y no aplica segundo recaudo, invalida el pago original, bloquea automáticamente el trámite ni genera devolución automática cuando la obligación permanece satisfecha.
- **REQ-PAY-006:** pagos parciales y superiores a COP 50.000 se registran como discrepancias, no satisfacen obligación y no se descartan si fueron autenticados.
- **REQ-PAY-007:** separar satisfacción de obligación, recepción de transacción y conciliación con Tesorería. Compensación/devolución exige revisión y autorización financiera.
- **REQ-INT-001:** aislar adaptadores de predio, expediente, pasarela y Tesorería detrás de contratos.
- **REQ-INT-002:** el expediente externo acepta idempotencia por radicado; disponibilidad y sincronización no alteran el estado administrativo.
- **REQ-INT-003:** usar Outbox transaccional con entrega al menos una vez y efectos idempotentes; no prometer exactly-once.
- **REQ-INT-004:** confirmar autoridad definitiva del número de radicado y folio de expediente con Sysman y la alcaldía antes de producción.

## Calidad, seguridad y operación

- **REQ-SEC-001:** Auth, RBAC y RLS; bucket privado; URL firmada de duración limitada; controles contra IDOR/BOLA; claves de servicio solo en servidor.
- **REQ-SEC-002:** impedir escritura directa que eluda transiciones, validación financiera o inmutabilidad de radicación.
- **QUAL-001:** pruebas futuras unitarias, integración PostgreSQL y Playwright asociadas a IDs; Gherkin es documentación, no evidencia de ejecución.
- **QUAL-002:** antes de UAT, demostrar concurrencia de webhooks duplicados y efectos persistidos en PostgreSQL.
- **TECH-001:** React/Vite/TypeScript, Hono/Workers y Supabase se evalúan documentalmente en MISSION_01; compatibilidad en ejecución no verificada.
- **CLOUD-001:** no crear cloud, contratar, editar proyectos o desplegar sin aprobación específica.
- **OPS-001:** host Mac Apple Silicon 8 GiB es informado, no medido en MISSION_01; no iniciar servicios locales en esta misión.
- **AI-001:** sin LLM en runtime; identidad, autorización, pago y estado son deterministas.
- **UAT-001:** datos ficticios, demo sin valor jurídico y credenciales por canal separado.

## Prioridad

P0: identidad/acceso, búsqueda y declaración de relación, radicación y snapshot, documentos, revisión/resolución, exactitud e idempotencia financiera. P1: expediente simulado/Outbox, notificaciones y conciliación básica. P2: pagos/integraciones reales, compensaciones/devoluciones, conciliación bancaria, monitoreo y recuperación productiva.

# Decisiones funcionales y asuntos pendientes

## Alcance fijado por el prompt

Un municipio de referencia (Mosquera), un permiso simulado, datos ficticios, tarifa demo COP 50.000, sin pagos reales, apelación, subsanación ni reapertura, sin LLM en runtime. El host Mac Apple Silicon con 8 GiB es informado, no medido en esta misión.

## Resuelto por aprobación explícita del usuario — 2026-12-07

MISSION_00 y MISSION_01 fueron aprobadas por el usuario el 2026-12-07. La aprobación separada de MISSION_02 y sus decisiones están preservadas en `docs/source/MISSION_02_APPROVAL_2026-12-07.txt`. Ninguna se atribuye a BA, Sysman ni alcaldía.

1. **Relación con predio:** el ciudadano declara propietario, copropietario, representante autorizado u otra relación y presenta soportes para revisión humana. No se hace verificación oficial. El funcionario marca revisión de identificación, relación y soportes antes de aprobar.
2. **Predio manual:** se puede radicar y permanece pendiente de verificación. El funcionario registra verificación antes de aprobar. No se actualiza el catálogo y se conserva snapshot de radicación.
3. **Importe:** solo COP 50.000 exactos satisfacen obligación. Parcial o sobrepago son discrepancia, no satisfacen y se conserva la transacción externa autenticada; revisión financiera y compensación son manuales/autorizadas.
4. **Duplicados:** separar replay del mismo webhook, eventos distintos de la misma transacción y segunda transacción real. Los dos primeros no duplican efectos; la tercera se conserva como excepción sin segundo recaudo ni devolución automática. Si el pago original exacto sigue satisfaciendo la obligación, esa segunda transacción no bloquea automáticamente el trámite.
5. **Radicación:** el portal genera radicado local. Caída del expediente municipal no bloquea. Solicitud, número, actuación inicial y Outbox son atómicos; sincronización eventual e idempotente, separada del estado administrativo. Autoridad de producción queda pendiente con Sysman/alcaldía.
6. **Fechas:** guardar UTC `created_at`, `updated_at`, `submitted_at`, `review_started_at`, `reviewed_at`, `resolved_at`; presentar `America/Bogota`. Inicio fija `review_started_at`; aprobar/rechazar fija `reviewed_at` y `resolved_at`; cada actuación identifica actor.
7. **Identidad y representación:** unicidad por tipo y número de documento normalizado; identidad, persona y autorización separadas; una persona natural puede representar varias entidades jurídicas; una entidad puede tener representantes explícitos; conocer el NIT no concede acceso. Vínculos de demo sintéticos, sin verificación externa.

## Pendiente de validación humana antes de implementación/UAT o producción

- Confirmar autoridad y formato definitivo del radicado oficial/folio y expediente con Sysman y la alcaldía.
- Acordar qué documentos y criterio de revisión bastan para declarar relación con el inmueble y cómo se registra “otra”. El prototipo no sustituye criterio jurídico.
- Acordar procesos de alta, revisión, suspensión y baja de representantes; en laboratorio se usarán vínculos sintéticos explícitos.
- Definir responsable, plazos y autorizaciones para conciliar, compensar o devolver dinero en un sistema real.
- Acordar el tratamiento de una transacción que llegue después del rechazo; el prototipo no hace devolución automática.
- Obtener contratos, firma, reintentos y códigos de respuesta de pasarela, Tesorería y expediente antes de reemplazar adaptadores simulados.
- Confirmar retención, borrado legal, análisis antimalware, límites documentales y privacidad para producción.
- Definir estados y visibilidad de notificaciones/actuaciones, identidad/cargo de funcionarios y reglas municipales de revisión.
- Autorizar proyecto UAT, región, custodios de secretos y canal seguro de credenciales antes de crear recursos.

## Observaciones reportadas, no verificadas

- La ficha catastral de 25 dígitos y comportamientos de Simona se describen en el prompt; no se inspeccionaron capturas ni sistemas durante MISSION_01.
- No se conoce ni infiere API, base de datos, arquitectura interna o contrato de Sysman o de la alcaldía.
- No se midió latencia, carga, rendimiento, cobertura o consumo de recursos; no existe aplicación en este repositorio.

# ADR-004 — Estados separados y Outbox transaccional

- **Estado:** propuesta para revisión en gate MISSION_01.
- **Fecha:** 2026-12-07.
- **Contexto:** el radicado local debe confirmarse sin disponibilidad del expediente externo. Pago, actuación, conciliación y sincronización tienen ciclos de vida distintos.

## Decisión propuesta

Guardar máquina administrativa, satisfacción de obligación, estado de conciliación y sync state como atributos/dominios distintos. Submit escribe solicitud + snapshot + folio local + obligación + acción inicial + evento Outbox en la transacción PostgreSQL. Un dispatcher posterior envía el evento mediante `MunicipalCasePort` idempotente por folio; transacción externa no participa del commit local.

## Consecuencias

- Radicar no prueba que el expediente municipal externo exista; la UI presenta estado sync separado.
- Outbox entrega al menos una vez. Receptor o adaptador deduplica por clave. No hay exactly-once ni se esconde retry/dead-letter.
- El manejo de conflicto al reintentar en municipal/Tesorería requiere contrato real; sin idempotency support no iniciar integración productiva.
- El doble tx externo no duplica satisfacción ni recaudo; conserva excepción financiera.
- El gate humano pendiente determina si esa excepción bloquea trabajo administrativo.

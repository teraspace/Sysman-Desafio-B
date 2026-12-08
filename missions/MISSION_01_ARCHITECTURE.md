# MISSION_01_ARCHITECTURE

## Estado y autorización

**Completada documentalmente el 2026-12-07.** El usuario autorizó MISSION_01 en el mismo mensaje que aprobó MISSION_00. El alcance no permite implementar ni crear infraestructura. El gate siguiente es revisión del diseño y autorización específica para MISSION_02_FOUNDATION.

## Objetivo

Diseñar el monolito modular/hexagonal, modelo de datos, contratos y OpenAPI, estados administrativo/financiero, autorización/RLS, protección de archivos, integraciones, idempotencia, Outbox, transacciones, compatibilidad y presupuesto UAT.

## Entradas

MISSION_00 aprobada por el usuario para el prototipo; siete decisiones funcionales incorporadas; prompt conservado en `docs/source/CHALLENGE_B_PROMPT.txt`; documentación oficial de Cloudflare y Supabase consultada el 2026-12-07.

## Dependencias

MISSION_00 y permiso explícito para MISSION_01: satisfechos. Pruebas de compatibilidad en runtime: pospuestas a implementación y aprobación posterior. Aprobación de BA/municipio para reglas productivas: pendiente.

## Tareas completadas

- Delimitar módulos del monolito hexagonal y máquinas de estado.
- Refinar ER conceptual incluyendo identidad/persona/representación, snapshot, checklist, transacción/evento webhook, conciliación y Outbox.
- Comparar Supabase REST/RPC con Hyperdrive y drivers Workers; elegir límite transaccional.
- Definir REST/OpenAPI propuesto, puertos/adaptadores e integración eventual.
- Proponer AuthZ/RLS, acceso a Storage privado, idempotencia y auditoría.
- Evaluar frontend Vite + Hono bajo mismo origen.
- Registrar ADRs, cuotas/precios públicos y asuntos funcionales pendientes.

## Entregables

`docs/ARCHITECTURE.md`, `docs/DOMAIN_MODEL.md`, `docs/INTEGRATIONS.md`, `docs/PAYMENT_RECONCILIATION.md`, `docs/SECURITY.md`, `docs/OPERATIONS.md`, `docs/EXECUTION_PLAN.md`, `docs/TECHNICAL_SOURCES.md`, `docs/TRACEABILITY_MATRIX.md`, cuatro ADRs y `openapi.yaml` propuesto.

## Restricciones

Solo documentación. No instalar, iniciar Oracle/PostgreSQL/Colima, crear recursos cloud, contratar, cambiar proyectos, desplegar o implementar aplicación. No modificar Desafío A. Fuentes oficiales sustentan compatibilidad documental; no se afirma ejecución probada.

## Criterios de aceptación

- Cada requisito P0 se vincula a módulo/actor y transacción/garantía de autorización.
- Las escrituras que requieren atomicidad tienen frontera transaccional explícita; llamadas REST independientes no se presentan como transacción común.
- Las reglas de negocio permanecen en TypeScript; si se añade una función SQL/RPC, se limita a un invariante o frontera transaccional documentada.
- Estados administrativo, financiero y de sincronización se mantienen separados.
- No se simula aprobación de BA. Pendientes humanos y autoridad productiva visibles.
- Compatibilidad/precios/quota están fechados y citados en referencias oficiales.
- No se crean recursos ni se ejecutan pruebas.

## Evidencias y limitaciones

Diseño, ADR, contrato propuesto, matriz y referencias están en los entregables listados. Hono/Workers, Supabase, PostgREST/RPC, Hyperdrive y Storage se evaluaron mediante documentación oficial; no se compilaron ni ejecutaron. Las tarifas se observaron en páginas oficiales el 2026-12-07 y pueden cambiar.

## Gate de salida

**Pendiente de revisión del usuario.** No iniciar MISSION_02_FOUNDATION sin autorización explícita. Antes de UAT/producción también se requiere validación humana de autoridad del radicado, política de discrepancias, representación y contratos de integración reales.

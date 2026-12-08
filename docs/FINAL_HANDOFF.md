# Final handoff — Desafío B

**Corte:** 2026-12-08. Prototipo con datos ficticios. Este handoff separa evidencia observada, inferencias y propuestas; no declara aprobación de BA, Sysman ni alcaldía.

## Resumen ejecutivo

El prototipo implementa un recorrido municipal sintético de ciudadano y funcionario: identificación de predio, radicación, anexo privado, pago simulado, revisión y resolución. MISSION_00..05 construyeron y probaron las capacidades; MISSION_06 consolidó los resultados y publicó el UAT aislado. La [trazabilidad](TRACEABILITY_MATRIX.md) vincula requisitos, reglas, pruebas y evidencia.

**UAT observado:** [portal en Cloudflare Workers](https://sysman-desafio-b-uat.carlos-patino.workers.dev), Vite static assets y Hono, conectado a Supabase PostgreSQL mediante Hyperdrive; Supabase Auth y Storage completan identidad y anexos. El smoke remoto dirigido pasó **21/21**. Su evidencia no contiene credenciales: [remote-smoke.json](../evidence/uat/2026-12-08/remote-smoke.json). La aprobación incluida en ese recorrido fue sintética, ejercida por una cuenta Officer de prueba, y no tiene valor municipal.

## Requisitos y arquitectura

- **Satisfechos en el prototipo:** login por rol, perfiles/autorizaciones, búsqueda de predio ficticio, solicitud, anexo con validación de contenido, pago simulado, cola Officer, checklist, resolución y denegación de acceso a expediente ajeno. El UAT desplegado repitió esos pasos por API contra los servicios remotos.
- **Arquitectura observada:** React/Vite publica assets estáticos; Cloudflare Worker/Hono expone API del mismo origen; Supabase Auth administra las sesiones sintéticas; Hyperdrive alcanza PostgreSQL con rol de mínimo privilegio `app_runtime`; Supabase Storage guarda objetos privados. Los adaptadores de pago, Tesorería y expediente municipal continúan simulados. El Worker usa una clave pública de Supabase, no una service-role key.
- No se inició Java ni se creó una base PostgreSQL externa. Challenge A sigue en otro repositorio independiente.

## Resultados experimentales

### Evidencia previa local

MISSION_05 registró 36 IDs PAY/INT PASS en 24 pruebas, regresión PostgreSQL 57/57, unitarias 5/5 y dos E2E completos PASS (aprobación/rechazo); los gates locales typecheck, build, lint, formato y escaneo de secretos terminaron PASS en la corrida registrada. La prueba de diez webhooks simultáneos del mismo evento aplicó COP 50.000 una vez y produjo una transacción, notificación y evento Outbox; hubo una aceptación y nueve duplicados. Fuentes: [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md), [idempotency-readonly.json](../evidence/integrations/2026-12-08/idempotency-readonly.json) y [consulta reproducible](../evidence/integrations/2026-12-08/idempotency-readonly-check.sql). Son pruebas sintéticas locales, no SLO ni evidencia productiva.

### Evidencia remota UAT

Smoke dirigido 21/21 PASS contra la URL desplegada. Incluye HTTP 200 de portal/salud/configuración, 3/3 inicios Auth, perfil y predio ciudadano, sesión Officer, consultas/escrituras de dominio por Hyperdrive, intento/validación de archivo en Storage, radicación, COP 50.000 simulado en estado `SATISFIED`, 404 al segundo ciudadano, revisión Officer y consulta de la resolución `APPROVED`. El caso sintético creado tiene el folio `MOS-2026-000001` y un anexo.

Los 17 pasos HTTP medidos en una sola corrida tuvieron mediana de 1.069 ms y rango de 131–3.446 ms. Pago simulado: 3.446 ms; validación de anexo: 2.742 ms; borrador: 2.090 ms. Son observaciones de una ejecución secuencial, no p95/p99, benchmark, prueba de carga o promesa de latencia. No se hizo un recorrido manual en navegador; la evidencia remota corresponde a solicitudes HTTP/API y SDK Auth/Storage.

## Selección del piloto, representatividad y riesgo — propuesta

**Piloto recomendado:** una modalidad de solicitud de modificación de predio, en una única dependencia y municipio, desde radicación hasta resolución. El prototipo ya demuestra el flujo vertical, pero cualquier piloto con funcionarios reales requiere aprobación previa de negocio, seguridad, municipio y operación. No es un piloto Java ni autoriza datos reales.

**Representatividad:** el flujo recorre identidad y roles, autorización entre ciudadanos, búsqueda/captura de predio, persistencia, anexos, obligación/pago, checklist Officer, actuaciones y resolución. Cubre el intercambio más relevante entre ciudadano, funcionario y módulos financieros/municipales simulados. No representa solicitudes legales complejas, verificaciones catastrales oficiales, integraciones externas certificadas, reclamaciones, ni excepciones de producción; esas variantes requieren selección y aprobación BA.

**Métricas propuestas para un piloto real:** medir por separado login, guardar borrador, radicar, cargar/descargar anexo, simular/confirmar pago, iniciar/revisar/resolver y consulta ciudadana; informar p50/p95/p99 con carga acordada por PO. Añadir error/timeout por servicio, saturación de conexiones Hyperdrive, latencia de SQL, anexos rechazados, denegaciones de autorización, duplicados/idempotencia, pagos en excepción y tiempo humano de resolución. Los umbrales y SLO los deben fijar dueños de proceso/operación antes de probar.

| Riesgo inferido | Nivel propuesto | Tratamiento antes de piloto productivo |
| --- | --- | --- |
| Decisiones de tarifa, estados o checklist sin BA/municipio | Alto | Cerrar reglas y textos con responsables funcionales y versionar aprobación. |
| Exposición de identidad, documentos y anexos | Alto | Threat model, revisión RLS/AuthZ/Storage, privacidad y prueba de penetración. |
| Pago, Tesorería o radicado duplicado/inconsistente con proveedor real | Alto | Sandbox certificado, firma, idempotencia, conciliación independiente y plan de excepción/reverso. |
| Cuotas/free tier, pausa y límites del host | Medio | Elegir tier aprobado, configurar alertas/guardrails y probar backup/restore/capacidad. |
| Muestras de latencia pequeñas | Alto | Repetir con escenarios de carga y población definidos; no usar la demo como SLA. |

## Presupuesto de IA — escenario estimado, no consumo observado

No existe telemetría verificable de tokens de Codex para esta construcción. No se atribuye costo real ni se confunde con la infraestructura UAT. La siguiente base es una **proyección hipotética de API** a partir del inventario de código observado en este checkout al 2026-12-08: 18 archivos bajo `src/`, incluidos 17 TypeScript/TSX con 6.759 líneas en conjunto, y 17 migraciones SQL. Se supone una pasada por 34 artefactos y revisión transversal; ventanas de contexto son supuestos de presupuesto, no conteos leídos de la sesión.

Tarifas oficiales consultadas el 2026-12-08, USD por millón de tokens: GPT-5.4 mini $0,75 entrada/$4,50 salida; GPT-5.4 $2,50/$15. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) · [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4). Se presuponen cero tokens cacheados; un 30% de contingencia cubre reintentos/revisión. No incluye impuestos ni herramientas externas.

| Alcance presupuestado | Modelo | Tokens entrada | Tokens salida | Tarifa aplicada | Estimado |
| --- | --- | ---: | ---: | --- | ---: |
| Una lectura/revisión por cada uno de los 34 artefactos (18k/4k por artefacto) | GPT-5.4 mini | 612.000 | 136.000 | $0,75 / $4,50 por millón | USD 1,071 |
| Ocho análisis transversales de seguridad, integración y diseño (40k/8k) | GPT-5.4 | 320.000 | 64.000 | $2,50 / $15 por millón | USD 1,760 |
| Diez tareas de pruebas y handoff (25k/6k) | GPT-5.4 mini | 250.000 | 60.000 | $0,75 / $4,50 por millón | USD 0,458 |
| Subtotal |  | 1.182.000 | 260.000 |  | USD 3,289 |
| Reserva de 30% por repetición/revisión |  |  |  |  | USD 0,987 |
| **Estimado por un paquete de trabajo de este tamaño** |  |  |  |  | **USD 4,28** |

**Proyección empresarial simple:** diez equipos ejecutando un paquete de tamaño equivalente una vez al mes: **USD 42,80/mes de API**. Es una extrapolación lineal de tokens hipotéticos, no pronóstico de uso; se debe recalcular con inventario y contadores reales por tarea. Propuesta de control: alertas al 70% y 90%; congelar tareas no críticas al 90%; techo hipotético USD 4,28 por paquete y apagado al llegar al techo, salvo nueva autorización. La IA no corre en runtime; el costo IA runtime observado es cero porque no se invocan modelos.

## Infraestructura y costos

- **Observado:** Supabase Free se creó en organización del usuario, región `sa-east-1`, con cotización USD 0/mes aprobada por el usuario. La página oficial indica límites del plan gratuito y pausa por inactividad; no ofrece backups automáticos. [Precios Supabase](https://supabase.com/pricing).
- **Observado/propuesta de continuidad:** Worker y Hyperdrive están publicados en Cloudflare; no se contrató servicio ni se autorizó gasto. Los planes Free tienen cuotas; revisar límites vigentes antes de un evento público. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/).
- **Pendiente para producción:** costo de infraestructura y soporte no estimado por falta de carga, retención, disponibilidad, backup, correo, proveedor de pagos y municipio reales. Requiere cotización y autorización separadas.

## Transición reversible y autorización — propuesta estratégica

1. Congelar contrato funcional aprobado, matrices de estado, formatos, tarifa y autoridad de datos. Registrar dueño de cada decisión y versión.
2. Aislar ambientes y credenciales; usar sandbox del municipio/pasarela con datos de prueba y pruebas de contrato. Aprobar el mapeo de identidad y residencia/retención antes de datos personales.
3. Desplegar cambios de esquema con `expand/contract`: primero migración compatible, backfill verificable, lectura paralela de solo diagnóstico y validación de conteos; retirar columnas/comportamiento antiguo en una ventana posterior autorizada.
4. Canario de tráfico solo con fuente de verdad definida, métricas, alertas, responsables y umbrales de rollback. Conservar versiones del Worker para volver a código previo; nunca borrar hechos financieros o de auditoría al hacer rollback.
5. Ensayar restauración y recuperación de Outbox, pagos pendientes y anexos. Reconciliar con la fuente autoritativa; compensaciones financieras necesitan aprobación independiente.
6. Pasar a producción únicamente con aceptación escrita de responsables: PO/BA municipal (reglas/mensajes), Finanzas/Tesorería (tarifa/conciliación), Jurídica/Privacidad (tratamiento/retención), Seguridad (amenazas/RLS), municipio/proveedores (contratos/sandbox), QA (aceptación) y Operaciones (SLO, alertas, backups, soporte, rollback). Cerrar hallazgos críticos/altos y documentar autorización de ventana y responsables de guardia.

Ninguna autorización de producción está implícita en el UAT ni en este handoff. Mantener trazas y decisiones funcionales auditables; no migrar datos reales sin aprobación específica.

## Limitaciones y decisiones humanas pendientes

- BA/PO, Finanzas, Jurídica y Municipio deben confirmar tarifas, pagos parciales/sobrepagos/duplicados, revisión ante discrepancia, devolución, vigencia de representación, checklist, estados, textos y fuerza jurídica del folio/resolución.
- No hay identidad estatal, catastro, banco/Wompi, SMTP/SMS, API municipal ni Tesorería reales. Ningún documento, persona, pago o acto sintético tiene validez oficial.
- No se midió cobertura de líneas, carga sostenida, p95/p99 ni SLO; Citizen full regression no destructiva sigue pendiente. No se realizó revisión integral de seguridad ni evaluación manual visual de navegador en el Worker.
- El bundle cliente genera una advertencia Vite (>500 kB), pero el build y despliegue fueron exitosos y no bloqueó el alcance.
- Supabase Free puede pausar por inactividad y no ofrece backup automático; Workers/Hyperdrive Free tienen cuotas. UAT podría requerir reanudación manual y revalidación tras pausa.
- Las cuentas de demo y contraseñas se entregan por el archivo local protegido fuera del repo; rotarlas tras la demostración y eliminar/recrear el UAT solo con autorización.
- No se implementó piloto Java ni PostgreSQL externo.

## Índice de entregables y evidencias

- Requisitos/aprobaciones: `docs/source/CHALLENGE_B_PROMPT.txt` y `docs/source/MISSION_00..05_APPROVAL_*.txt`.
- Arquitectura, modelo y reglas: `docs/ARCHITECTURE.md`, `docs/DOMAIN_MODEL.md`, `docs/BUSINESS_RULES.md`, `docs/SECURITY.md`, `openapi.yaml`.
- Trazabilidad e informes: `docs/TRACEABILITY_MATRIX.md`, `docs/FOUNDATION_RESULTS.md`, `docs/MISSION_03_RESULTS.md`, `docs/MISSION_04_RESULTS.md`, `docs/MISSION_05_RESULTS.md`, `docs/MISSION_06_RESULTS.md`.
- Idempotencia: `evidence/integrations/2026-12-08/idempotency-readonly.json` y `idempotency-readonly-check.sql`.
- UAT: `docs/UAT_GUIDE.md`, `evidence/uat/2026-12-08/supabase-predeploy.json` (snapshot histórico previo al despliegue) y `remote-smoke.json` (resultado actual).
- Seed de filas sintéticas UAT: `supabase/seed-uat.sql`; no contiene claves ni blobs.
- Credenciales de demo: archivo local externo al repo, modo `0600`; no se incluye en Git ni en este documento.
- Entrega Git: tag local `submission-v1.0` sobre el commit final. No publicar ni compartir externamente sin autorización.

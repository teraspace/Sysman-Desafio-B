# Estrategia de calidad — propuesta, no ejecutada

Los archivos `features/*.feature` especifican aceptación. No son pruebas automatizadas ni evidencian ejecución. La arquitectura de MISSION_01 propone casos deterministas sin LLM en runtime.

## Cobertura prevista por capas

- Unitarias: validación de COP exactos, normalización documental, máquinas de estado, checklist de revisión, conversiones UTC/Bogota y clasificación de evento/transacción.
- Integración PostgreSQL/Supabase: unicidad de documento y radicado, RLS por actor/persona, atomicidad de submit + actuación + obligación + Outbox, transición concurrente, pagos replay/concurrentes, preservación de discrepancias y rol/privacidad de Storage.
- Contrato: OpenAPI y adaptadores simulados de pasarela, expediente y Tesorería; reintentos idempotentes con error temporal/permanente.
- E2E Playwright: vertical de ciudadano y funcionario con dos usuarios y datos ficticios; intentar IDOR/BOLA en API y archivos.
- Resiliencia: inyectar caída del expediente después de confirmar radicación; el radicado local debe sobrevivir y la sincronización aparecer pendiente/reintentable.

## Evidencia futura requerida

Registrar comando, versiones, entorno, dataset semilla, commit, fecha, resultado, assertions y consultas de estado final. En concurrencia, evidenciar dos o más recepciones y una única aplicación; el mock/log/respuesta HTTP no reemplaza lectura persistida en PostgreSQL. MISSION_01 no instaló dependencias, no inició infraestructura ni ejecutó pruebas.

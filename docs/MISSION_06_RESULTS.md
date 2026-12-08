# MISSION_06_QUALITY — cierre abreviado

**Fecha:** 2026-12-08. **Alcance:** consolidación MISSION_02..05 y verificaciones UAT dirigidas. No se repitieron suites completas ni se midió cobertura de líneas, conforme a la autorización.

## Resultados experimentales consolidados

- La [matriz de trazabilidad](TRACEABILITY_MATRIX.md) enlaza requisitos, reglas, escenarios, pruebas y evidencias. No se halló un requisito P0 marcado como fallido en la evidencia consolidada; esto no equivale a aprobación funcional de BA.
- MISSION_05: 36 IDs PAY/INT PASS en 24 pruebas; regresión PostgreSQL 57/57; unitarias 5/5; dos E2E completos PASS (aprobación/rechazo); gates locales typecheck, build, lint, formato y escaneo de secretos PASS en la corrida registrada. Ver [MISSION_05_RESULTS.md](MISSION_05_RESULTS.md) y `evidence/integrations/2026-12-08/`.
- Idempotencia concurrente: 10 entregas simultáneas del mismo evento produjeron 1 transacción, COP 50.000 aplicados una vez, 1 evento, 1 notificación y 1 evento Outbox financiero; respuestas 1 aceptada y 9 duplicadas. Fuentes: [idempotency-readonly.json](../evidence/integrations/2026-12-08/idempotency-readonly.json) y consulta reproducible `idempotency-readonly-check.sql`.
- Supabase UAT se observó `ACTIVE_HEALTHY`; las 17 migraciones y el seed mínimo sintético se aplicaron. El snapshot de predespliegue y sus conteos están preservados en [supabase-predeploy.json](../evidence/uat/2026-12-08/supabase-predeploy.json); sus estados `PENDING` describen ese momento, no el cierre actual.
- Cloudflare Worker publicado en [URL UAT](https://sysman-desafio-b-uat.carlos-patino.workers.dev), con Vite assets, binding `HYPERDRIVE` y tres secretos de runtime. El secreto PostgreSQL de Hyperdrive usa el rol técnico `app_runtime`; no se distribuye en el repositorio.
- Smoke remoto dirigido: **21/21 PASS** en 2026-12-08. Ver [remote-smoke.json](../evidence/uat/2026-12-08/remote-smoke.json). Comprobó página (200), `/api/health` (200), `/api/config` (200), los tres logins Auth, perfil/propiedad y sesión Officer vía API, conectividad de lectura/escritura PostgreSQL por Hyperdrive, carga privada y validación de un PDF sintético, radicación, pago sandbox, denegación del segundo ciudadano (404), cola/revisión/checklist/aprobación sintética y consulta ciudadana de resolución `APPROVED`.
- La aprobación del recorrido remoto fue una **acción técnica con identidad Officer sintética** para probar el flujo. No constituye aprobación de BA, funcionario municipal ni alcaldía.

## Rendimiento observado y seguridad

- En una única corrida remota, 17 solicitudes HTTP instrumentadas dieron una mediana observada de 1.069 ms y rango de 131–3.446 ms. Crear borrador: 2.090 ms; validar el anexo: 2.742 ms; pago simulado: 3.446 ms; resolución ciudadana: 1.226 ms. Son muestras de una demo, no percentiles, benchmark, capacidad ni SLO. No se midieron carga sostenida ni p95/p99.
- Se verificó el rechazo de lectura del expediente de un ciudadano por otra identidad sintética. Esta comprobación no reemplaza una auditoría de seguridad, prueba de penetración o revisión completa de RLS.
- La confirmación de correo global de Supabase sigue deshabilitada para auto-confirmación (`mailer_autoconfirm=false`); solo se crearon las tres cuentas sintéticas de demo desde el panel con “Auto confirm user”. No se configuró SMTP ni se enviaron correos.
- Los archivos locales `.dev.vars`, `supabase/.env.local`, `supabase/config.toml` y configuración de la pila están ignorados por Git. La credencial de demo y los secretos runtime se mantienen fuera del repositorio, con modo `0600`. El escaneo final de secretos y la inspección del conjunto Git se registran al cierre.
- El bundle cliente supera la recomendación de 500 kB de Vite, pero el build y despliegue pasaron; no bloqueó la publicación y no se optimizó según el alcance abreviado.

## Defectos bloqueantes y límites

No hay un defecto bloqueante de despliegue en el recorrido remoto observado. Límites que permanecen: Citizen full regression no destructiva pendiente, cobertura de líneas no medida, ausencia de carga/SLO, proveedores municipales/financieros reales no conectados y reglas funcionales aún sujetas a las validaciones humanas listadas en [FINAL_HANDOFF.md](FINAL_HANDOFF.md). Supabase Free puede pausar el proyecto por inactividad y no incluye backups automáticos; Cloudflare Free aplica cuotas. UAT no es producción.

Los resultados MISSION_02..05 corresponden a experimentación local sintética; el smoke documentado aquí se ejecutó contra Cloudflare/Supabase UAT. Ambos grupos se mantienen diferenciados. No se inició piloto Java ni PostgreSQL externo.

## Trazabilidad de cierre

El [handoff final](FINAL_HANDOFF.md) reúne estrategia, riesgos, presupuesto hipotético e índice de evidencias. La [guía UAT](UAT_GUIDE.md) contiene la URL y los recorridos de demostración. No se simula aprobación funcional.

# Operación, cuotas y presupuesto de infraestructura

**Corte de precios/cuotas:** documentación pública consultada el 2026-12-07. Valores nominales en USD, antes de impuestos/moneda local/uso extra. Es una proyección; no hay cuentas ni consumo medido y no se creó recurso.

## Configuración propuesta para UAT

- React/Vite como assets estáticos del mismo Worker de Hono.
- API `/api/*` ejecuta Worker; assets públicos no invocan código Hono. Headers de cache: assets versionados públicos cacheables; API privada `Cache-Control: no-store`.
- Supabase PostgreSQL/Auth/Storage como servicios externos separados; Hyperdrive con conexión directa a Postgres y login de privilegio mínimo. No usar pooler Supabase detrás de Hyperdrive.
- Una instancia/proyecto UAT con datos falsos, semilla repetible y plan de reset autorizado. No compartir con producción ni desafío A.
- Esta es una propuesta de despliegue. MISSION_05 usó solamente la pila experimental local B; no inició otra instancia, Oracle ni Colima.

## Cuotas y costos observados

| Servicio/plan | Precio base publicado | Incluido relevante | Límite/consideración para esta demo |
|---|---:|---|---|
| Workers Free | USD 0 | 100.000 invocaciones/día; hasta 10 ms CPU por invocación; assets estáticos gratis/ilimitados | Rutas `/api/*` ejecutan Worker y consumen cuota. Sobre cuota el endpoint puede responder 429. |
| Hyperdrive Free | USD 0 adicional | incluido con Workers; 100.000 sentencias DB/día | cuenta cada SQL incluso cacheada; exceso falla. Concurrencia/origin connections menor que Paid; mantener transacciones cortas. |
| Supabase Free | USD 0 | 500 MB DB, 1 GB Storage, 50.000 MAU, 5 GB egress y 5 GB cached egress, hasta 2 proyectos activos | pausa tras 1 semana de inactividad; sin backups automáticos. Conveniente para prueba episódica con datos restaurables; no para UAT persistente o SLA. |
| Workers Paid Standard | USD 5/mes mínimo de cuenta | 10 M requests/mes y 30 M CPU-ms; Hyperdrive incluido sin cargo adicional | exceso publicado: USD 0.30/M request y USD 0.02/M CPU-ms; assets estáticos siguen gratis. |
| Supabase Pro | USD 25/mes, primer proyecto | USD 10/mes de crédito compute cubre una instancia Micro; 8 GB disco DB, 100 GB Storage, 250 GB egress + 250 GB cached, backup diario por 7 días | compute superior, uso excedente, custom domain y otros add-ons pueden cobrar; spend cap está activo por defecto según la página consultada. |

Las cuotas de Supabase se comparten a nivel de organización según componente. Una página de precios resume egress total, mientras la tabla de Storage separa egress cacheado; aquí se presentan los dos topes tal como desglosa la misma página. Hyperdrive no cobra por separado en plan Paid y tiene cuota de consulta en Free.

## Proyección para evaluación

- **Demo episódica / smoke UAT breve:** USD 0 de costo fijo publicado con Free + Free, si uso permanece en cuota. Riesgos: pausa por inactividad de Supabase, sin backup, 100K queries Hyperdrive/día, 100K Worker requests/día y CPU Free 10ms.
- **UAT siempre disponible con backup básico:** estimación base **USD 25/mes** (Supabase Pro; Cloudflare Workers Free si la API cabe en sus cuotas). La cuota compute $10 cubre Micro del primer proyecto según pricing observado.
- **UAT con cuota Workers aumentada:** estimación base **USD 30/mes** (Supabase Pro + Workers Paid mínimo USD 5/mes). Hyperdrive está incluido, no sumar otra tarifa Hyperdrive. Aún no incluye add-ons/uso excedente.
- **No incluir:** dominio custom Supabase (publicado desde USD 10/mes/proyecto), log drain Supabase (USD 60/mes por drain según tabla), conversiones COP, impuestos, egress/compute extra, correo/SMS, proveedor de pagos o expediente externo. No se requieren para un diseño local.

**Recomendación documental:** comenzar con entorno Free de corta duración solo si evaluador acepta pausa/sin backup y se crea tras autorización. Para una UAT persistente que necesite backup diario, presupuestar USD 25/mes de base; escalar Workers solo si estimación/medición supera cuota Free. Ningún proveedor se contrató ni se habilitó.

## Observabilidad y límites de seguridad

Registrar métricas futuras: requests Worker, CPU p50/p95, SQL por ruta, tx commit/rollback, conexiones, lock wait, RLS deny, webhook replay/different tx, Outbox retry/dead letter, Storage GB/egress, cuotas y backup restore. Nunca almacenar payload completo ni tokens. Alertas de billing/caps deben configurarse antes de UAT; las páginas publicadas y cuotas pueden cambiar y hay que revalidarlas al autorizar despliegue.

## Recursos locales

El host dispone de 8 GiB. En el E2E MISSION_05 de aprobación la memoria libre fue 29% antes y después; en el de rechazo, 36% antes y 34% después. Ambos respetaron la guarda de abortar bajo 25%. El entorno utilizó una sola pila Supabase/PostgreSQL local B ya activa en 127.0.0.1:23512; no se inició PostgreSQL por separado ni Colima. No se midió capacidad, carga sostenida ni rendimiento cloud.

## Costo y consumo observados en MISSION_05

- **Observado:** cero movimiento financiero real, cero servicios cloud creados y cero nuevas instancias de base de datos.
- **Observado:** cero tokens/costo de LLM; no se usó un LLM durante la misión.
- **Observado:** las duraciones anotadas son una muestra sintética local (detalle en MISSION_05_RESULTS.md). No son proyección de cuota Worker/Hyperdrive, benchmark ni SLO.
- **No medido:** costos de hosting, CPU/DB productivos, correo/SMS, soporte de proveedor y tarifas de integraciones reales. El presupuesto de esta sección sigue siendo una proyección de precios públicos consultados el 2026-12-07, no un gasto ejecutado. Hay que volver a verificar precio y cuota antes de cualquier autorización UAT.

No se contrató servicio ni se generó gasto cloud por esta experimentación local.

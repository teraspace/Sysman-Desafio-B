# Contratos de integración — propuesta

**Estado:** puertos/adaptadores de un prototipo ficticio. No se conoce API real de Sysman, pasarela, Tesorería o municipio. El contrato REST del portal está en `openapi.yaml`; los conectores externos son interfaces de dominio, no endpoints afirmados existentes.

## Puertos y contratos mínimos

| Puerto | Entrada/operación propuesta | Salida/errores | Política |
|---|---|---|---|
| `PropertyRegistryPort` | búsqueda autorizada por clave de ficha/matrícula o persona | cero/uno/muchos; no revelar titulares ajenos | adaptador de catálogo ficticio; fuente externa pendiente |
| `PaymentGatewayPort` | crear intención de pago demo por obligación/radicado | referencia y URL/simulación | solo sandbox/fake; jamás dinero real en el prototipo |
| `PaymentWebhookPort` | provider, `event_id`, `transaction_id`, referencia, COP, monto, estado, hora, firma | accepted / duplicate / financial exception / rejected | autenticación y persistencia idempotente; conservar hechos autenticados |
| `MunicipalCasePort` | evento `ApplicationFiled`, folio local, fecha UTC, solicitante autorizado, snapshot necesario y referencias privadas | `external_case_id`, estado y correlación | entrega eventual e idempotente por folio; datos mínimos; archivos por URL de corta duración solo si contrato real lo exige |
| `TreasuryPort` | registrar un recaudo ya validado con clave idempotente | referencia/estado de conciliación o error clasificado | no formar parte de transacción de negocio; reintento y revisión humana |
| `PrivateDocumentPort` | crear intento de subida, confirmar metadatos, generar descarga temporal | storage key no predecible / URL temporal | bucket privado; no almacenar bytes/URL pública en evento Outbox |
| `Clock` | `nowUtc()` | instante UTC | inyectable para pruebas; año de folio se deriva con zona Bogota |
| `LocalFolioPort` | año local y emisión | folio `MOS-AAAA-######` de demo | transacción PostgreSQL/sequence; formato/autoridad productiva pendiente |

## Outbox

Envelope propuesto: `event_id`, `event_type`, `schema_version`, `aggregate_id`, `local_folio`, `occurred_at_utc`, `correlation_id`, `idempotency_key`, y payload permitido. No incluir credenciales, firma del webhook, documento completo, token de descarga ni archivo adjunto. Las referencias externas de persona se minimizan/seudonimizan en UAT.

Radicación confirma localmente solamente después de que se confirmen solicitud, folio, actuación inicial, obligación y Outbox en un mismo commit. Un fallo del expediente tras ese commit produce `RETRYABLE` y no borra ni revierte radicado local. El dispatcher toma un lote con lease/claim, llama al adaptador fuera de la transacción y en otra transacción almacena intento/resultado.

Reintentos con backoff exponencial y jitter, timeout, número máximo configurable y clasificación transitorio/permanente. Al agotar intentos: `DEAD_LETTER`, alerta/cola de trabajo y reparación autorizada. Cada replay mantiene idempotency key. El receptor externo debe hacer upsert/lookup por folio o aceptar clave explícita; si no soporta idempotencia, resolver riesgo de duplicado en discovery antes del piloto.

## Propuesta de endpoints del portal

Todos los endpoints del portal usan `/api/v1`. El navegador habla solo con origen del portal. Supabase Auth puede iniciar sesión en el proveedor; Hono verifica el JWT. La API no es un API existente de Sysman.

| Operación | Ruta | Atomicidad/actor |
|---|---|---|
| Buscar catálogo permitido | `GET /properties` | Citizen autorizado; campos mínimos |
| Crear/editar borrador | `POST /applications`, `PATCH /applications/{id}` | dueño, solo DRAFT |
| Crear intención de upload y confirmar archivo | `POST /applications/{id}/attachments/upload-intents`, `POST /applications/{id}/attachments/{attachmentId}/complete` | dueño, DRAFT, bucket privado; contenido revisado server-side |
| Radicar | `POST /applications/{id}/submit` | dueño; `Idempotency-Key`; una transacción DB |
| Consultar/seguir | `GET /applications`, `GET /applications/{id}` | dueño/representante explícito/Officer de ámbito |
| Bandeja | `GET /officer/applications` | Officer aprobado y limitado al municipio/dependencia |
| Empezar revisión | `POST /officer/applications/{id}/review` | Officer; pago satisface; una transacción |
| Registrar checklist/verificación | `POST /officer/applications/{id}/property-review` | Officer; actor auditado |
| Resolver | `POST /officer/applications/{id}/approve` o `/reject` | Officer; check de negocio + transición/acción atómicas; `Idempotency-Key` |
| Webhook | `POST /webhooks/payments/{provider}` | sin sesión usuario; firma proveedor de prueba; rol técnico limitado |

## Idempotencia y conflictos HTTP

- `Idempotency-Key` protege submit y resolución. Persistir key, actor, operación y hash del comando en la misma transacción. Repetir mismo hash devuelve resultado persistido; misma key con hash diferente devuelve `409` y audita discrepancia.
- Unique constraints protegen `(provider,event_id)`, `(provider,external_transaction_id)`, folio local, documento normalizado y acción terminal.
- Updates condicionales comprueban estado esperado; carrera perdedora responde `409 Conflict` sin efectos parciales.
- `400` errores de forma; `401` token ausente/inválido; `403` rol/ámbito; `404` recurso inexistente/no visible; `409` estado/clave duplicada en conflicto; `413` tamaño; `415` contenido no admitido; `422` regla funcional; `429` límite; `5xx` fallo temporal sin indicar confirmación no persistida.

## Webhook simulado

HMAC/firma se verifica en Hono con clave del adaptador fake solo en secret. Verificar timestamp/replay de acuerdo con contrato de prueba. No persistir secreto en logs. Separar cada `webhook_delivery` de evento del proveedor y transacción financiera canónica. Una respuesta al proveedor indica recibido/duplicado/discrepancia después de commit. Especificación real de firma, retry y estados queda pendiente del proveedor.

## Sistemas municipales reales

Antes de reemplazar adapter fake se requieren endpoints/versiones y auth, contrato de folio, campos obligatorios, catálogo/status mapping, errores y retry contract, idempotency key aceptada, SLA/ventana de mantenimiento, clasificación de datos, sandbox, dueño operacional y plan de conciliación. No se infiere integración actual de Sysman ni de Mosquera.

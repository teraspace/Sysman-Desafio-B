# Arquitectura propuesta — MISSION_01

**Estado:** propuesta documental, no implementación ni aprobación de producción. MISSION_00 fue aprobada por el usuario; esto no es una aprobación de BA, Sysman o alcaldía. Diseño consultado el 2026-12-07.

## Objetivos y límites

- Entregar una sola aplicación de demostración con un monolito modular, no microservicios.
- Mantener reglas y casos de uso deterministas en TypeScript y aislados de HTTP, Cloudflare y PostgreSQL.
- Usar PostgreSQL para integridad relacional, RLS, unicidad y transacciones cortas.
- Separar estado administrativo, satisfacción/conciliación financiera y sincronización municipal.
- Operar solamente con datos/proveedores ficticios en UAT.
- No implementar, compilar, aprovisionar ni desplegar dentro de MISSION_01.

## Diagrama de contenedores y módulos

```mermaid
flowchart LR
  Browser[Browser: React + Vite SPA]
  Worker[Cloudflare Worker: Hono]
  Auth[Supabase Auth]
  DB[(Supabase PostgreSQL)]
  HD[Hyperdrive]
  Files[Supabase Storage: private bucket]
  Gateway[PaymentGatewayPort: fake]
  Case[MunicipalCasePort: fake]
  Treasury[TreasuryPort: fake]

  Browser -->|same-origin /api/v1| Worker
  Browser -->|sign-in/token| Auth
  Worker -->|verify JWT / JWKS| Auth
  Worker -->|pg + short transaction| HD --> DB
  Worker -->|signed upload/download intent| Files
  Worker -->|Outbox dispatcher after commit| Case
  Gateway -->|signed test webhook| Worker
  Worker --> Treasury

  subgraph Hono modular monolith
    HTTP[Presentation: routes, OpenAPI, middleware]
    App[Application: explicit use cases]
    Domain[Domain: rules and state machines]
    Ports[Ports: repositories, clock, storage, gateways]
    Adapters[Adapters: pg/Hyperdrive, Auth, Storage, fake integrations]
    HTTP --> App --> Domain
    App --> Ports
    Adapters -. implements .-> Ports
  end
  Worker --- HTTP
```

### Módulos y ownership

| Módulo | Responsabilidad | Reglas que posee |
|---|---|---|
| Identity & Authorization | Auth subject, persona, representación sintética, ámbitos Citizen/Officer | documento normalizado único; NIT no concede acceso |
| Property | Catálogo ficticio, búsqueda permitida, declaración de relación y snapshot | búsqueda no acredita derecho; manual permanece pendiente |
| Filing | Borrador, validación y radicación local | campos y anexos completos; folio inmutable; snapshot congelado |
| Review | Bandeja, checklist de funcionario, máquina administrativa | pago habilitante, revisión de evidencia, fecha/actor y resolución única |
| Finance | obligación, eventos, transacciones, discrepancias y conciliación | exactamente COP 50.000 para satisfacer; no duplicar ni devolver automáticamente |
| Integration | puertos, Outbox, dispatch/retry, referencias de expediente | entrega repetible e idempotente; sync no cambia estado administrativo |
| Documents | metadatos, URLs firmadas y acceso privado | tipo real/tamaño/propiedad; anexos radicados no mutables |
| Notifications | bandeja interna de notificaciones | visible solo a destinatarios autorizados |

Domain no importa Hono, `pg`, Supabase ni Cloudflare. Application invoca puertos en casos de uso explícitos. Infrastructure implementa adaptadores. Presentation traduce HTTP a comandos/resultados. Los módulos comparten un proceso y despliegue; no comparten escrituras CRUD genéricas.

## Máquinas de estado

### Administrativa

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: ciudadano radica
  SUBMITTED --> UNDER_REVIEW: funcionario inicia / pago habilitante
  UNDER_REVIEW --> APPROVED: checklist completo / aprueba
  UNDER_REVIEW --> REJECTED: motivo / rechaza
  APPROVED --> [*]
  REJECTED --> [*]
```

`GET` de detalle no transiciona. La radicación congela datos; no se edita ni elimina. Resolver requiere compare-and-set del estado esperado dentro de la transacción; actor/fecha/actuación se guardan en esa operación.

### Financiera y obligación

Mantener dos dimensiones para no confundir un pago válido con un caso que aún necesita revisión financiera:

```mermaid
stateDiagram-v2
  state "Satisfacción de obligación" as obligation {
    [*] --> OPEN
    OPEN --> SATISFIED: primer tx autenticado, exacto y válido
    OPEN --> OPEN: parcial/sobrepago / discrepancia
    SATISFIED --> SATISFIED: replay o tx diferente en excepción
  }
```

```mermaid
stateDiagram-v2
  state "Conciliación" as reconciliation {
    [*] --> NOT_STARTED
    NOT_STARTED --> PENDING: payment validado
    PENDING --> RECONCILED: Tesorería confirma
    PENDING --> EXCEPTION: diferencia / segunda transacción
    EXCEPTION --> PENDING: reintento autorizado
    EXCEPTION --> RECONCILED: conciliación manual documentada
  }
```

La clasificación de la entrega webhook diferencia `SAME_EVENT_REPLAY`, `SAME_TRANSACTION_NEW_EVENT`, `EXACT_VALID`, `PARTIAL`, `OVERPAYMENT`, `DIFFERENT_TRANSACTION` e `INVALID`. Un pago exacto previo conserva la satisfacción si llega otro tx; la segunda transacción permanece como excepción independiente y no bloquea automáticamente el trámite. Esta regla fue resuelta por la aprobación del usuario de MISSION_02; no implica aprobación de BA ni política productiva.

### Sincronización externa

Outbox: `PENDING → PROCESSING → DELIVERED`; fallo transitorio produce `RETRYABLE` con `next_attempt_at`; agotamiento produce `DEAD_LETTER` y requiere revisión/acción autorizada. El estado administrativo no cambia al reintentar. Se aceptan duplicados del dispatcher; idempotency key = radicado + tipo/versión de evento.

## Transacciones PostgreSQL desde Workers — decisión

### Alternativas evaluadas

| Opción | Atomicidad observada en documentos | RLS y operación | Evaluación |
|---|---|---|---|
| Supabase REST, requests de tablas | Cada request de Data API se ejecuta dentro de su propia transacción; varias requests HTTP independientes no comparten una transacción | JWT de usuario y RLS resultan naturales; sencilla para operaciones de una sola request | Adecuada para CRUD independiente; insuficiente por sí sola para radicación y resolución atómicas |
| Supabase/PostgREST `POST /rpc/...` | Cada RPC `POST` ejecuta la función dentro de la transacción del request y revierte si falla | Función expuesta/grants y límites de `SECURITY INVOKER/DEFINER` deben revisarse | Alternativa viable si el equipo prefiere comandos SQL transaccionales compactos; no trasladar todo el dominio a PL/pgSQL |
| Cloudflare Hyperdrive + `pg` | Driver mantiene conexión de transacción explícita corta (`BEGIN/COMMIT/ROLLBACK`) a través del pool transaccional | RLS se conserva al verificar JWT, usar claims transaction-local y ejecutar como `authenticated`; un rol de integración separado es necesario para jobs | **Elegida como adaptador principal propuesto**: orquestación de reglas en TypeScript, límites ACID explícitos y repositorios detrás de puertos |

Supabase documenta un patrón de conexión directa que, por cada query, inicia transacción, establece `request.jwt.claims`, cambia a rol `authenticated` y cierra transacción. MISSION_02 deberá implementar/verificar ese contexto en el adaptador de Workers y establecer grants mínimos. No se ejecutó una prueba en este diseño.

Como el camino relacional propuesto es Hyperdrive/`pg`, la Data API/PostgREST no necesita exponer tablas al navegador. Proponer su desactivación en Foundation salvo dependencia concreta de `rpc()`; Supabase Auth y Storage conservan sus APIs separadas. Si la Data API queda habilitada, todas las tablas/vistas expuestas deben mantener RLS y grants deny-by-default probados.

### Límite de una transacción

1. Hono valida token/firma, expiración, emisor, audiencia y actor/ámbito.
2. El adaptador obtiene un `pg.Client` por invocación a partir del binding de Hyperdrive; no conserva cliente global.
3. Una transacción corta fija claims JWT y `SET LOCAL ROLE authenticated`, o, para Outbox/webhook, un rol `integration_runtime` restringido. Parámetros siempre enlazados.
4. Application aplica reglas en TypeScript y llama repositorios. La escritura usa constraints, unique keys, row locks/updates condicionales y `RETURNING` para decidir el resultado concurrente.
5. Persistencia commit/rollback. La comunicación con expediente/Tesorería, subida de archivo, correo u otro servicio nunca ocurre dentro del bloque transaccional.
6. Después del commit, worker/job toma Outbox y llama adaptador remoto; confirma resultado o programa retry en una segunda transacción breve.

Comandos que exigen atomicidad:

- `submitApplication`: validación final; asignación del folio por secuencia/contador; solicitud y snapshot; obligación; actuación inicial; evento Outbox.
- `startReview`: transición guardada condicionalmente, `review_started_at`, actor y acción.
- `approveApplication` / `rejectApplication`: transición, checklist, fechas finales, actor y acción juntos.
- `recordPaymentDelivery`: dedupe de event ID y external tx ID, evento, transacción financiera/discrepancia y satisfacción condicional en COP exactos.
- `claimOutbox` / `completeOutbox`: reserva/reintento/resultado del dispatcher sin confundirlo con estado de negocio.

Las transacciones deben ser cortas y no incluir HTTP externo ni parseo de archivo. Advisory locks de sesión no se usan. Toda decisión final se ampara en constraint/guard concurrente, no en “SELECT previo y luego INSERT” sin protección.

### Por qué no se elige RPC como ruta principal

La función Postgres sigue disponible para un pequeño invariante o comando si la prueba revela que reduce riesgo. Sin embargo, el alcance tiene casos de uso con validaciones y branching que se conservarán en TypeScript, y ya requiere un adaptador de base de datos de servidor. Usar un driver con transacción real evita duplicar ese flujo en PL/pgSQL. `POST /rpc` sigue siendo opción si el equipo elige una API DB-first con operaciones compactas, nunca una serie de calls que se asume atómica.

### Coherencia con Desafío A

**Inferido de la propuesta escrita del Desafío A** (`../../Sysman/assessment/MIGRATION_RECOMMENDATIONS.md`, consultada en modo lectura): reglas de dominio independientes de JDBC/motor, puertos para lectura/escritura y adaptador de persistencia separado, moviendo orquestación/reglas a casos de uso explícitos y dejando SQL para persistencia/integridad. Para B se conserva esa frontera en TypeScript y se sustituye JDBC/Oracle por un puerto PostgreSQL/Hyperdrive. No se copia código ni semántica Oracle; el laboratorio A no autoriza B ni demuestra rendimiento de esta arquitectura.

## Compatibilidad consultada

**Documentalmente compatible, no probado al ejecutar:** Cloudflare documenta React/Vite SPA con assets estáticos y API Worker; documenta Hono como framework de Workers. Hyperdrive documenta Supabase y recomienda usar conexión directa, no pooler Supabase, porque Hyperdrive ya hace pooling. `node-postgres` (`pg`) está en la lista soportada; Cloudflare recomienda versión mínima `pg@8.16.3` y compatibilidad Node para el driver. En fechas de compatibilidad 2026-08-04 o posteriores, los flags de Node compat están activados por defecto según la guía actual.

**Pendiente MISSION_02:** fijar versiones/lockfile, ejecutar smoke en Workers local, comprobar firma de JWT, rol/claims/RLS, begin/commit/rollback, concurrencia y compatibilidad real de Hyperdrive-Supabase en el plan/región UAT aprobados.

## Riesgos/decisiones abiertos

- Contexto de claims y rol debe establecerse en cada transacción; error aquí rompe RLS o identidad.
- Hyperdrive usa pooling transaccional: no sesión persistente, estado local fuera de transacción ni locks de sesión; configurar límites de conexiones y timeouts conservadores.
- No activar caché de query para datos de usuario, finanzas, bandejas ni datos que requieran read-after-write. La caché de Hyperdrive no invalida por una escritura posterior.
- Credencial DB solo en binding/secret de Worker; rotación, usuario sin privilegios de DDL y grants mínimos.
- Contratos externos y autoridad del radicado no están disponibles. No se implementan hasta recibir validación.

# Recorridos — alcance funcional aprobado

## CI-01 Ciudadano natural

Autenticar → buscar predio → declarar propietario/copropietario/representante autorizado/otra relación → aportar soportes → completar intervención → subir archivos privados → revisar snapshot y declarar veracidad → radicar localmente → recibir obligación exacta COP 50.000 → seguir estado administrativo, financiero y de sincronización por separado.

La declaración y los archivos son evidencia para revisión humana, no verificación oficial. Antes de aprobar, el checklist del funcionario registra revisión de identificación, relación y soportes.

## CI-02 Representante de entidad jurídica

Autenticar con identidad separada de las personas representadas → seleccionar entidad para la que hay vínculo sintético explícito → declarar relación respecto del predio y aportar evidencia → radicar/seguir. Conocer o escribir un NIT no crea relación ni otorga acceso.

## CI-03 Identificación manual

Sin coincidencia → capturar dirección e identificador → conservar declaración pendiente, sin mutar catálogo → permitir radicar y congelar snapshot → funcionario registra verificación antes de aprobar. Actualizar el catálogo después no reescribe el snapshot.

## OF-01 Funcionario

Bandeja autorizada → abrir sin cambio de estado → comprobar obligación satisfecha y discrepancias → iniciar revisión (marca `review_started_at`) → revisar identificación, relación y soportes → registrar verificación si el predio es manual → aprobar/rechazar (marca `reviewed_at`, `resolved_at`, actor y actuación) → notificación interna.

## PAY-01 Pago simulado

Webhook con firma de prueba → validar referencia, estado, COP y COP 50.000 exactos → guardar evento/transacción y aplicar satisfacción una vez. Replay o eventos distintos del mismo tx no duplican efecto. Parcial/sobrepago no satisface y queda discrepancia. Segunda transacción real queda como excepción sin segundo recaudo, bloqueo automático ni devolución automática mientras el pago original siga satisfaciendo la obligación.

## INT-01 Expediente

Radicación persiste localmente y coloca evento Outbox en la misma transacción. El dispatcher entrega después del commit. Caída externa deja reintento observable y no bloquea radicación; la clave idempotente es el radicado. La sincronización se mantiene aparte de la máquina administrativa.

Son recorridos del prototipo. Autoridad del radicado oficial, revisión jurídica, compensaciones y contratos reales requieren validación humana.

# MISSION_05_INTEGRATIONS

## Objetivo
Implementar pago simulado, idempotencia, conciliación básica, Outbox y adaptadores.

## Entradas
Contratos aprobados; responsabilidad financiera y transacciones definidas.

## Dependencias
Gates Citizen/Officer y ADR.

## Tareas
Webhook, validación, persistencia de eventos, reconciliación, retries, adaptadores case/treasury.

## Entregables
Adaptadores, Outbox y pruebas concurrentes/reintentos.

## Restricciones
Sin dinero o servicios reales; no borrar historia; no exactly-once.

## Criterios de aceptación
Doble webhook produce efecto único; transacción distinta discrepancia; Tesorería caída no invalida pago.

## Evidencias
Consultas PostgreSQL, logs de eventos y tests concurrency.

## Gate de salida
Revisión financiera/funcional para Quality.

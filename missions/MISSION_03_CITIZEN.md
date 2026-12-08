# MISSION_03_CITIZEN

## Estado y autorización

**Autorizada el 2026-12-07 y completada experimentalmente** en `62ff259`; véase `docs/MISSION_03_RESULTS.md`. La autorización es del usuario para ejecutar el laboratorio; no representa aprobación de BA, Sysman ni alcaldía. No iniciar MISSION_04 sin otro permiso explícito.

## Objetivo

Implementar el recorrido ciudadano P0 sobre los requisitos aprobados, con persistencia real, autorización aplicada en backend/PostgreSQL y evidencia verificable. El demo usa personas, predios y documentos ficticios y no es un servicio municipal oficial.

## Alcance autorizado

- Registro e inicio de sesión natural y jurídico con Supabase Auth; perfil propio y representación jurídica sintética. No permitir autoasignar OFFICER ni inferir representación por conocer un NIT.
- Dashboard ciudadano, búsqueda en catálogo ficticio y captura manual de predio. Referencia catastral se conserva como texto de 25 dígitos, incluidos ceros.
- Wizard de cuatro pasos: predio, intervención, anexos y confirmación. Formularios con React, Vite, TypeScript, Tailwind/shadcn, React Hook Form y Zod; interfaz en español y adaptable a móvil.
- Anexos privados: de 1 a 5 por solicitud, PDF/JPG/PNG, máximo 5 MB cada uno, detección de tipo desde contenido real, vista previa y retiro solo durante DRAFT. Documentar la operación parcial entre Storage y PostgreSQL y la recuperación de archivos huérfanos; no prometer una transacción ACID entre servicios.
- Creación/edición autorizada de borradores; envío atómico en PostgreSQL con folio local `MOS-AAAA-######`, snapshot, estado SUBMITTED, actuación inicial, obligación demo de COP 50.000, notificación y Outbox. Reintentos y concurrencia producen un solo efecto. Sin llamadas externas dentro de la transacción.
- Confirmación y consulta del estado del trámite. Pago permanece pendiente; no afirmar pago exitoso. Solicitudes radicadas no se editan ni eliminan por UI ni por API.
- API y OpenAPI se mantienen alineados con la implementación. Registrar limitaciones y decisiones funcionales pendientes de validación humana.
- Pruebas unitarias, integración contra la pila local existente y E2E Playwright; capturas de escritorio y móvil por pantalla relevante.

## Preservación, aislamiento y recursos

- Mantener la pila e infraestructura MISSION_02 y todos los datos/objetos previos. No ejecutar `db:reset`, borrar registros/archivos de pruebas anteriores, cambiar la raíz de proyecto ni modificar recursos cloud.
- Aplicar exclusivamente migraciones aditivas en la pila local B ya creada. Antes de iniciarla, verificar raíz/puertos, uso de memoria libre y disco; mantener al menos 25% de memoria libre. Detener el trabajo de runtime si el margen cae por debajo de ese umbral.
- Usar un identificador de corrida único en cada fixture nuevo y preservar la evidencia de corridas fallidas. No usar PostgreSQL Homebrew ni conectar herramientas a Challenge A, `SRC_OWNER` o `DISCOVERY_CATALOG`.
- Reutilizar la pila nativa Supabase experimental. El acceso local al JWT legacy HS256 podrá validarse mediante el endpoint Auth `/user`; no exponer el secreto JWT al Worker. Para claves asimétricas conservar la verificación de firma por JWKS. Las limitaciones locales de correo/confirmación y limpieza física de Storage deben reportarse, no ocultarse.

## Exclusiones

MISSION_04 funcionario, MISSION_05 integraciones/dispatcher, pagos reales o mock de aprobación de pago, lookup legal externo, recursos cloud/despliegue, Hyperdrive cloud, integración municipal real, OCR/antimalware no disponible, PostgreSQL externo y cambios al Challenge A.

## Pruebas obligatorias y evidencia

Registro/login; autorizaciones natural/jurídica; búsqueda; formato catastral inválido; predio manual pendiente; alta/edición de borrador; archivos válidos/inválidos, ausencia de anexo y retiro de DRAFT; submit completo; doble submit concurrente; rollback; IDOR en personas/solicitudes/archivos; acceso privado a Storage; inmutabilidad tras submit; unicidad de obligación/folio; persistencia de actuación y Outbox. Afirmar solo lo que respalden logs, aserciones, consultas y capturas conservados.

## Gate de salida

Cerrar únicamente con informe de resultados y discrepancias, matrices de cobertura por regla y aserción, evidencia visual/automatizada reproducible, limitaciones del laboratorio y decisiones humanas pendientes. No simular aprobación del BA. La siguiente misión queda bloqueada hasta autorización explícita del usuario.

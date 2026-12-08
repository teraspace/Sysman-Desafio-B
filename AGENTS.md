# Instrucciones permanentes

- Este repo es solo Desafío B. Mantener `../Sysman` (Desafío A) intacto; no copiar destructivamente bases, volúmenes, código, credenciales o evidencia.
- Ejecutar una misión a la vez y en orden. MISSION_00 fue aprobada funcionalmente por el usuario el 2026-12-07, condicionada a incorporar siete decisiones en la documentación. MISSION_01_ARCHITECTURE fue aprobada; MISSION_02_FOUNDATION y MISSION_03_CITIZEN se cerraron experimentalmente. El usuario autorizó MISSION_04_OFFICER el 2026-12-08 mediante `docs/source/MISSION_04_APPROVAL_2026-12-08.txt`; su alcance y plan están en `docs/MISSION_04_EXECUTION_PLAN.md`. MISSION_05 y posteriores no están autorizadas.
- La aprobación directa del usuario no equivale a aprobación de BA, Sysman ni de la alcaldía. No simular ninguna de ellas.
- Aplicar SDD/BDD/TDD cuando haya implementación. Clasificar afirmaciones como requisito, observación reportada, supuesto, propuesta, pendiente, observado en ejecución o no verificado.
- Las capturas de Simona se describen en el prompt; no afirmar inspección visual independiente.
- Gherkin documental no equivale a pruebas. No inventar resultados, cobertura, UAT, métricas o aprobación funcional externa.
- Usar datos ficticios; no usar pagos reales, secretos ni datos personales reales. No enviar información no autorizada a IA.
- Aplicar autorización en backend y persistencia; no confiar en la UI. Nunca exponer claves de servicio al navegador, repositorio o logs.
- No instalar/iniciar servicios, crear recursos cloud, contratar, modificar proyectos existentes o desplegar sin misión y autorización específica.
- Inspeccionar recursos antes de iniciar; no detener ni borrar servicios ajenos.
- Foundation local se limita al stack Supabase aislado de este repo; no usar ni modificar el PostgreSQL Homebrew ni el perfil/contenedor Oracle de Desafío A. No crear recursos cloud.
- Para MISSION_04 reutilizar el stack local B existente, mantener al menos 25% de memoria libre antes de pruebas intensivas y no ejecutar `db:reset`, eliminar fixtures/blobs ni iniciar otra base. No implementar pagos/webhooks, piloto Java, PostgreSQL separado, integraciones, despliegue ni MISSION_05.
- Documentación principal en español. El demo no es oficial ni tiene validez legal. No usar LLM en runtime.

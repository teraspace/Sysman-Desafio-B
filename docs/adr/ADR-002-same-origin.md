# ADR-002 — Monolito modular y despliegue bajo mismo origen

- **Estado:** propuesta para revisión en gate MISSION_01.
- **Fecha:** 2026-12-07.
- **Contexto:** prototipo con front React/Vite y API Hono pequeña, sin necesidad demostrada de microservicios ni CORS entre front/API.

## Decisión propuesta

Un monolito modular TypeScript con límites hexagonales; React/Vite compila a assets en el mismo Cloudflare Worker que ejecuta Hono. Enrutamiento Worker-first solo para `/api/*` y rutas de webhooks; assets y fallback SPA se sirven como assets. Supabase Auth, PostgreSQL y Storage permanecen servicios gestionados independientes.

## Consecuencias

- Un solo origen de navegador reduce complejidad CORS; no reemplaza XSS, autorización ni CSRF si se escoge sesión por cookie.
- La API consume cuota de Worker; archivos estáticos no invocan Worker bajo el routing propuesto. El fallback SPA no debe convertir `/api/unknown` en `index.html`.
- Deploy conjunto mantiene un release sencillo para piloto. Se requiere tratar version skew y publicar assets con nombres versionados.
- No crear frontend/backend separados ni microservicios hasta que escala, seguridad o ownership lo requieran.
- Subidas de archivos se transmiten a Storage por URL firmada; no usar Worker como proxy de bytes sin revisar límites del request body.

## Evidencia/limitaciones

Cloudflare documenta React/Vite SPA con API Routes y Hono como framework Workers. `run_worker_first` permite `/api/*`, `not_found_handling=single-page-application` admite deep links; assets son gratis/ilimitados según la página de precios consultada. Ningún deploy o build fue ejecutado.

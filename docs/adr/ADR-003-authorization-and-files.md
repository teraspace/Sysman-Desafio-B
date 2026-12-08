# ADR-003 — Autorización, RLS y documentos

- **Estado:** propuesta para revisión en gate MISSION_01.
- **Fecha:** 2026-12-07.
- **Contexto:** solicitud contiene identidad, relación de predio y soportes. El backend y DB deben evitar IDOR/BOLA y privilegios implícitos.

## Decisión propuesta

Hono verifica JWT de Supabase Auth; identidad, persona, representación y roles son entidades separadas. Backend realiza autorización por actor/acción/ámbito y el adaptador PostgreSQL establece claims verificados en contexto transaction-local, ejecuta con rol `authenticated` y aplica RLS. El runtime usa credencial de DB `NOINHERIT`, sin DDL/BYPASSRLS. Un rol técnico independiente y restringido gestiona integración/webhook. El navegador nunca recibe password de DB ni `service_role`.

Bucket de soportes privado, path aleatoria y URL firmada de corta duración solo después de autorización. RLS de `storage.objects` controla operaciones; metadatos se asocian a solicitud. Citizen no modifica adjuntos después de radicación.

## Consecuencias

- Defensa por capas: autorización en caso de uso, RLS y privacidad Storage. Las queries directas DB quedan limitadas al rol del actor; no abrir Data API genérica sin RLS.
- Todas las tablas/funciones expuestas requieren grants explícitos. `SECURITY DEFINER` excepcional, `search_path` vacío y `EXECUTE` estrecho.
- Las URLs firmadas siguen utilizables hasta expiración; limitar TTL, evitar logging y no poner URL en outbox/notifications.
- Control documental real debe incluir antimalware, retención, privacidad y respuesta a incidentes; queda pendiente.

## Verificación previa a UAT

Tests positivos/negativos para cada rol, dos identidades y una persona jurídica representada; identidad no autorizada que conoce NIT/id; storage de tercero; manipular ruta/estado; cliente sin token; usuario con rol falso en metadata; y transacción sin claims. Revisar permisos de las funciones RPC.

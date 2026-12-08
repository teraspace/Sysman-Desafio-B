# Seguridad y autorización — propuesta

**Estado:** estrategia para aplicación ficticia. No se crearon roles, reglas RLS, buckets ni secretos. Los controles se deben implementar y probar antes de UAT.

## Identidad y roles

- Supabase Auth autentica y emite access token JWT. Hono verifica firma mediante claves públicas/JWKS, `iss`, `aud`, `exp`, `nbf` y sujeto; decodificar sin verificar no autentica.
- `auth_subject` se vincula a `AUTH_IDENTITY`; persona y permisos se mantienen en tablas de dominio.
- CITIZEN/OFFICER y ámbitos son asignaciones administradas en DB. Nunca se acepta el rol desde UI o `user_metadata` editable.
- Un representante puede actuar por una entidad solo con vínculo explícito en `REPRESENTATION`/`ACCOUNT_PERSON_AUTHORIZATION`; saber NIT, documento o id de solicitud no acredita permiso.
- Identidades de integración (webhook, Outbox) no se modelan como ciudadanos ni funcionarios.

## JWT, driver directo y RLS

El patrón propuesto para `pg` con Hyperdrive, dentro de **cada** transacción, es: Hono verifica el token y claims; el adaptador inicia transacción; establece `request.jwt.claims` desde el JWT verificado mediante configuración transaction-local; luego `SET LOCAL ROLE authenticated`; después consulta/escribe; al terminar `COMMIT`/`ROLLBACK`. Nunca aceptar claims JSON del request ni reutilizar una conexión con contexto anterior. Para procesos backend usar rol `integration_runtime` distinto, no `authenticated` con usuario ficticio.

El login de Hyperdrive debe ser `NOINHERIT` y tener solo membresía `SET ROLE` a los roles requeridos, sin `BYPASSRLS`, DDL ni ownership de tablas. El rol de integración recibe grants/RLS mínimos sobre Outbox y operaciones financieras necesarias. Secret/connection string solo como binding de Worker; no al browser, bundle, Git o log. El usuario técnico no se usa para solicitudes de ciudadanos sin claims verificados.

Políticas conceptuales a implementar por tabla:

| Recurso | SELECT | INSERT/UPDATE |
|---|---|---|
| Persona y autorización | Su propia identidad y vínculos visibles | solo flujo de alta/invitación previsto; no autopromover representación |
| Solicitud y snapshot | propietario/representante explícito; Officer solo ámbito autorizado | Citizen crea/edita DRAFT propia; submit solo por caso de uso; no CRUD para estado terminal |
| Catálogo de predio | campos mínimos dentro del ámbito vinculado; enmascarar titulares ajenos | adaptador/proceso de catálogo autorizado, no radicación manual |
| Anexos/Storage | mismo propietario o Officer asignado | DRAFT y ruta correspondiente; bloqueado tras radicación para ciudadano |
| Checklist y actuaciones | actor/partes según política de visibilidad | Officer autorizado; append-only; transición consistente |
| Obligación/evento/transacción | Citizen ve resumen propio; detalle sensible solo finanzas | pagos por caso de uso/backend técnico; no permitir alteración desde browser |
| Outbox/entregas | rol técnico | `integration_runtime`/dispatcher; no Citizen ni Officer directo |

RLS se habilita explícitamente para toda tabla expuesta; acceso sin policy se deniega. Hono verifica actor/ámbito y DB vuelve a aplicar RLS. Si se usa una función PostgreSQL privilegiada: preferir `SECURITY INVOKER`; si excepcionalmente `DEFINER`, propietario dedicado, `search_path=''`, tablas calificadas, autorización explícita en cuerpo, `EXECUTE` revocado a `PUBLIC` y grant por rol. Nunca usar definer para saltar la regla del portal.

## Seguridad de documentos

- Bucket Supabase Storage privado. No usar URLs públicas para soportes de solicitudes.
- Hono autoriza propietario/Officer antes de emitir URL firmada de subida/descarga con duración breve. Una URL firmada concede acceso hasta expirar; no se puede revocar individualmente por política, por lo que no incluirla en logs, notificaciones ni Outbox.
- Intención de upload asigna key aleatoria, asociada al application id; no usar nombre de archivo dado por usuario como key. Límite server-side 5 documentos × 5 MB, allowlist de PDF/JPG/PNG, detección real de tipo, checksum, nombre sanitizado y ruta controlada. Validar antes de cerrar el archivo como attachment definitivo.
- Política RLS en `storage.objects` restringe bucket, path/application y actor para cargar, listar, leer, mover o borrar. Aun con signed URL, el backend debe autorizar antes de emitirla y proteger su duración.
- Al radicar, attachment metadata/key se congelan. Borrado/retención legal de producción queda pendiente.
- Antimalware, CDR, límites de contenido PDF, metadatos EXIF, retención/backup y revisión de proveedor son gates de seguridad productiva; no implementados.

## API, abuso y auditoría

- Bearer token en header `Authorization`, TLS del proveedor, validar esquema/tamaño y usar query parametrizada.
- Mismo origen evita CORS entre SPA y API; no suprime XSS/CSRF por sí mismo. Propuesta: no autenticar cambios por cookie implícita; si se adopta cookie, agregar `SameSite`, CSRF token y validación de `Origin`. Aplicar CSP, encoding y controles XSS.
- Límites por actor/IP para login, búsqueda, upload y webhook; validar firma y ventana temporal del webhook, comparar firma en tiempo constante y deduplicar. No loguear cuerpo íntegro/secretos/tokens/documento/monto asociado a identidad si no es necesario.
- Errores públicos no revelan si un tercero existe; 404 puede ocultar recurso no autorizado.
- Registrar actor, correlation ID, comando, resultado, fechas UTC, versiones y cambios de estado. No actualizar ni borrar la auditoría funcional desde roles de aplicación.
- Datos falsos únicamente. Runtime sin LLM. No enviar información real o credenciales a un modelo.

## Matriz de amenazas resumida

IDOR/BOLA; escalamiento CITIZEN→OFFICER; abuso de NIT; acceso a predio ajeno; token JWT vencido/alterado; intento de saltar checklist/estado por REST o SQL; ruta Storage adivinada; URL firmada expirada/reutilizada; archivo con MIME falso; doble webhook/concurrencia; replay de firma; conexión DB sin claims locales; `service_role`/password en bundle/log; reintento Outbox duplicado. Cada riesgo tiene controles arriba y requiere pruebas negativas de integración/E2E antes de UAT.

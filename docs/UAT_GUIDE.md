# UAT — guía de demostración

## Estado verificado al 2026-12-08

- **Portal:** [https://sysman-desafio-b-uat.carlos-patino.workers.dev](https://sysman-desafio-b-uat.carlos-patino.workers.dev), Worker Cloudflare con Vite static assets.
- **Backend/datos:** proyecto Supabase UAT separado (`sysman-desafio-b-uat`, región `sa-east-1`), plan Free cotizado en USD 0/mes. Las 17 migraciones del repositorio y un seed mínimo ficticio se aplicaron; Hyperdrive conecta al rol técnico `app_runtime`.
- **Auth y Storage:** tres cuentas sintéticas (ciudadano, segundo ciudadano, funcionario) iniciaron sesión; un PDF sintético se cargó en el bucket privado y pasó validación de contenido.
- **Smoke remoto:** 21/21 PASS el 2026-12-08. Los pasos, estados HTTP y tiempos puntuales están en [remote-smoke.json](../evidence/uat/2026-12-08/remote-smoke.json). Se comprobó radicación, pago simulado, autorización cruzada, revisión/aprobación sintética y consulta de resolución a través de la URL desplegada.
- **Caso ya creado por el smoke:** folio sintético `MOS-2026-000001`, estado `APPROVED`, obligación `SATISFIED`, un anexo. La aprobación fue una prueba técnica con una cuenta Officer sintética; no es decisión administrativa ni aprobación BA.

Las credenciales están en `/Users/charly/.codex/secure-delivery/sysman-desafio-b-uat.txt`, fuera del repositorio y con permisos `0600`. Entregarlas por el canal seguro acordado; no copiarlas a este documento, al chat o al repositorio. La contraseña técnica de Hyperdrive y los secretos del Worker permanecen en archivos locales separados, también modo `0600`; no son credenciales de demostración.

## Recorrido de demostración

1. Abrir la URL UAT y seleccionar el acceso ciudadano. Tomar las credenciales de la cuenta **CIUDADANO** en el archivo protegido.
2. Consultar el caso preexistente `MOS-2026-000001` para mostrar el estado final, el pago simulado, el anexo y la resolución. El caso contiene exclusivamente datos ficticios.
3. Para demostrar radicación de punta a punta, crear otra solicitud con el predio sintético de Mosquera, describir una intervención ficticia, subir un PDF/JPG/PNG ficticio de hasta 5 MB y radicar. El portal genera el folio y muestra una obligación demo de COP 50.000.
4. Usar el pago simulado. No se realiza cargo ni transacción externa.
5. En una sesión separada, ingresar como **FUNCIONARIO**; buscar el nuevo folio, iniciar revisión, completar el checklist y resolverlo. Toda acción es de demostración y no tiene validez municipal.
6. Volver con el ciudadano y consultar la resolución.
7. Iniciar sesión como **SEGUNDO CIUDADANO** e intentar abrir un expediente de la primera cuenta. El smoke remoto observó HTTP 404 para esa lectura ajena.

No presentar una aprobación de este recorrido como decisión de la alcaldía. Pago, Tesorería y expediente municipal son simuladores; no hay Wompi, banco, correo de producción ni API municipal real.

## Evidencia remota y límites

El smoke ejecutado fue una secuencia de HTTP/API contra el Worker desplegado, con SDK de Supabase Auth/Storage para los pasos correspondientes; no se reporta como una sesión de evaluación humana en navegador. Cada verificación quedó clasificada en `remote-smoke.json`. Los tiempos son una muestra de una ejecución; no son p95/p99, benchmark ni SLO.

El snapshot [supabase-predeploy.json](../evidence/uat/2026-12-08/supabase-predeploy.json) conserva la evidencia de antes de publicar el Worker; sus campos `PENDING` son históricos. El seed reproducible para restablecer únicamente las filas sintéticas es `supabase/seed-uat.sql`, que requiere que existan previamente las cuentas Auth. No ejecutar `supabase db reset` en UAT. El proyecto Free puede pausarse por inactividad y carece de backups automáticos; una restauración/reseed puede requerir acciones administrativas.

## Ejecución local alternativa

En checkout con Node.js `>=26.11.1` y npm `>=11.20.0`:

```sh
npm ci
npm run db:start
npm run db:env
npm run db:provision
npm run dev
```

URL local: `http://127.0.0.1:5173`. No ejecutar `npm run db:reset` para una demostración que deba conservar la pila local. Los resultados locales y UAT se documentan por separado.

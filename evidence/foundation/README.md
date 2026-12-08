# Evidencia de Foundation

Cada fecha de `America/Bogota` tiene un directorio `evidence/foundation/YYYY-MM-DD/`; cada ejecución conserva sus logs bajo `run-01/`, `run-02/`, etc. Los fallos de intentos anteriores no se reemplazan.

`npm run foundation:verify` produce logs con secretos redactados, resumen de comandos y fingerprints del seed. Los archivos de entorno, la configuración materializada con secretos y archivos binarios de Storage quedan ignorados localmente y no se adjuntan al repositorio. `run.json` y la matriz `docs/FOUNDATION_TEST_MATRIX.md` identifican qué se ejecutó; no se infieren aprobaciones de pruebas que no terminaron.

El reporte `RESULTS.md` se completa al terminar MISSION_02 con resultados observados, limitaciones y pendientes funcionales. Los logs de prueba contienen solo salidas necesarias para reproducir y revisar cada criterio.

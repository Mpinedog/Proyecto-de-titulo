# Scripts de evaluación experimental

Scripts de las mediciones de la memoria (octubre y noviembre de 2026): comparación de modelos, calibración, transcripción, herramientas, costos y orden del mensaje. Son el registro de lo que se corrió, no parte de la app ni de `npm test`.

**Este repositorio no incluye los datos.** Los exámenes, las transcripciones, las notas del corrector y los resultados quedan fuera por privacidad, en `Memoria/Datos validacion 2026-10/`, junto con los informes (`RESULTADOS.md`, `VARIACION_TRANSCRIPCION.md`, `HERRAMIENTAS_APP.md`, `MEDICION_COSTOS.md`, `ORDEN_MENSAJE.md`). `cruce.py` y `demo.mjs` conservan solo identificadores de la base local y códigos A1..A8, sin nombres ni RUT.

## Cómo correrlos

Requieren la base local (`npm run db:up`), la evaluación de demo y los PDF anonimizados. Los `*.tmp.test.ts` llaman a APIs pagadas. Se corren desde `sa/`, con el costo limitado por sus variables de entorno:

```bash
MC_OUT=<carpeta> MC_ANON_DIR=<Pruebas/anonimizados> MC_RUNS=3 MC_BUDGET_USD=1.2 \
  npx vitest run --config Model_studie/benchmark/vitest.config.ts medicion_costos
```

Cada script indica sus variables en el encabezado. Los análisis son Python sin dependencias, salvo `cruce.py`, `exportar.py` e `informe.py`. Algunas rutas absolutas corresponden al equipo donde se corrieron y hay que ajustarlas.

Los scripts más antiguos se escribieron contra el código de su fecha y pueden no compilar con el actual. Por eso esta carpeta queda fuera de `tsc` y ESLint.

## Scripts

| Experimento | Corrida | Análisis |
|---|---|---|
| Comparación de modelos | `bench.tmp.test.ts`, `lote.mjs`, `reps.mjs` | `bench.py`, `comparar.py`, `tres.py`, `cuatro.py`, `stats.py` |
| Variantes de calibración | `variantes.tmp.test.ts`, `herramientas.tmp.test.ts` | `variantes.py` |
| Modelos de Amazon Bedrock | `bedrock.tmp.test.ts`, `transcribir_bedrock.mjs` | `calidad_transcripcion.py` |
| Transcripción con la app | `transcribe.tmp.test.ts`, `variacion_transcripcion.tmp.test.ts` | `variacion_transcripcion.py` |
| Herramientas con la app | `herramientas_app.tmp.test.ts` | `herramientas_app.py` |
| Costos (31-oct) | `medicion_costos.tmp.test.ts` | `medicion_costos.py` |
| Orden del mensaje (1-nov) | `orden_mensaje.tmp.test.ts` | `orden_mensaje.py` |
| Preparación e informes | `anonimizar.py`, `demo.mjs`, `flujo.mjs`, `volcar_bd.cjs` | `cruce.py`, `exportar.py`, `informe.py` |

Las métricas de Kappa y F1 a partir de un CSV están en `../pipeline.py`.

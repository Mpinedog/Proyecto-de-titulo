# Scripts de evaluación experimental

Scripts de las mediciones de la memoria (octubre y noviembre de 2026): comparación de modelos, calibración, transcripción, herramientas, costos, orden del mensaje y el piloto con los datos nuevos. Son el registro de lo que se corrió, no parte de la app ni de `npm test`.

**Este repositorio no incluye los datos.** Los exámenes, las transcripciones, las notas del corrector y los resultados quedan fuera por privacidad, en `Memoria/Datos validacion 2026-10/`, junto con los informes (`RESULTADOS.md`, `VARIACION_TRANSCRIPCION.md`, `HERRAMIENTAS_APP.md`, `MEDICION_COSTOS.md`, `ORDEN_MENSAJE.md`). `cruce.py` y `demo.mjs` conservan solo identificadores de la base local y códigos A1..A8, sin nombres ni RUT.

## Cómo correrlos

Requieren la base local (`npm run db:up`), la evaluación de demo y los PDF anonimizados. Los `*.tmp.test.ts` llaman a APIs pagadas. Se corren desde `sa/`, con el costo limitado por sus variables de entorno:

```bash
MC_OUT=<carpeta> MC_ANON_DIR=<Pruebas/anonimizados> MC_RUNS=3 MC_BUDGET_USD=1.2 \
  npx vitest run --config Model_studie/benchmark/vitest.config.ts medicion_costos
```

Cada script indica sus variables en el encabezado. Para correr uno solo, filtrar por su nombre completo (`... bench_alto.tmp`): el filtro `bench` coincide con todos, porque la carpeta se llama `benchmark`. Los análisis son Python sin dependencias, salvo `anonimizar.py` y `cruce.py`. Algunas rutas absolutas corresponden al equipo donde se corrieron y hay que ajustarlas.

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
| Gemini 3.1 Pro y 3.6 Flash con identificador real (3-nov) | `bench_alto.tmp.test.ts` (como `bench.tmp.test.ts`, sin tomar lo ya corregido como corrida 1) | `analisis_modelo.py` |
| Gemini 4 Hydrogen (21-nov), contra la línea de base de 3.6 Flash del 3-nov | `flujo.mjs gemini-4-hydrogen` y `bench_alto.tmp.test.ts` (3 corridas) | `analisis_modelo.py` → `Memoria/Datos validacion 2026-11/gemini-4-hydrogen/RESULTADOS_HYDROGEN.md` |
| Piloto con los datos nuevos (6-nov): armar PDF por alumno, borrar la tinta del corrector, comparar con la nota humana | `piloto_2026-11/` (ver su README; las correcciones se hicieron en la corrección rápida de la app) | `piloto_2026-11/comparar.cjs`, `contam.cjs` |
| Asignatura nueva sin nota humana (9-nov, Antropología Médica, 20 exámenes): preparar la sesión de corrección rápida desde la terminal y corregir | `corrida_rapida.tmp.test.ts` (dos fases: pauta y luego corrección; retoma lo que falte) | — (por ahora sin referencia humana) |
| Experimento de prompts en Antropología (9-nov): guía de la asignatura × dos pasos con transcripción de prosa, 3 corridas, y el curso en la app | `experimento_antropologia.tmp.test.ts` (fases preparar, correr y curso), `exportar_quick.cjs` | `analizar_antropologia.py` → `Memoria/Datos validacion 2026-11/EXPERIMENTO_PROMPTS_ANTROPOLOGIA.md` |
| Lectura del JSON del Grader (9-nov): cuántas fallas «respuesta deforme» se leen con el arreglo de `llmJson.ts` | `diag_json.tmp.test.ts`, `diag_json2.tmp.test.ts` | — |
| Rango de aprobación dudosa (7-nov) | — (usa las corridas ya hechas) | `rango_dudoso.py` → `Memoria/Datos validacion 2026-11/RANGO_DUDOSO.md` |
| Anexo de costos por modelo (7-nov) | — (precios de `src/lib/models.ts` y tokens medidos) | `anexo_costos.py` → `Memoria/Datos validacion 2026-11/ANEXO_COSTOS.md` y `anexo_costos.tex` |
| Preparación e informes | `anonimizar.py`, `demo.mjs`, `flujo.mjs`, `volcar_bd.cjs` | `cruce.py`, `exportar.py`, `informe.py` |

Las métricas de Kappa y F1 a partir de un CSV están en `../pipeline.py`.

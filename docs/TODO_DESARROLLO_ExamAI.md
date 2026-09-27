# TODO de desarrollo ExamAI — PT2

Plan vigente desde la revisión de arquitectura del 26-sep-2026. Las decisiones de diseño y su justificación están en Notion ("Bitácora de decisiones de diseño" y "Arquitectura — del Hito 2 a la implementación"). El TODO anterior (21-ago al 21-sep) quedó archivado en [`docs/historial/TODO_ago-sep-2026.md`](historial/TODO_ago-sep-2026.md) y describe un estado que ya no existe.

## Estado actual (27-sep-2026, actualizado tras el P1)

El flujo Ingesta → Router → Grader → consola de auditoría funciona de punta a punta. La ingesta es lectura multimodal nativa (Claude lee el PDF, sin OCR), el Grader corrige de forma holística y la nota es la suma de los puntajes por pregunta, como define la pauta. Desde el P1, el **Router enruta por asignatura** con una tabla de ruteo (`RoutingPolicy`): el Agente de pauta clasifica la asignatura al leer la pauta, el profesor la puede fijar, y cada asignatura tiene su agente corrector (modelo, razonamiento extendido, esfuerzo, temperatura y guía de corrección). Por ahora todas las políticas usan Sonnet 4.6 sin razonamiento extendido: llenarlas con el mejor modelo por asignatura es el trabajo del benchmark (P2, OE7), que ahora es el camino crítico y depende de conseguir las pruebas corregidas por ayudantes. Solver y RAG quedaron fuera de alcance, pendiente de acordarlo con el profesor guía. El P0 de seguridad y trazabilidad quedó hecho: cada profesor opera solo sobre sus cursos, cada llamada a un LLM queda registrada (también las fallidas) y las pruebas y pautas están en un bucket S3 privado.

## Hecho

| Fecha | Qué |
|---|---|
| 26-sep | **Eliminado el OCR** (`/api/ocr`, `@google-cloud/vision`, `Submission.ocrTranscript`, `textoExtraido`). |
| 26-sep | **Eliminado RAG** (`CourseMaterial`, `vectorIndexId`, `ragReferencesUsed`, rutas y pestaña de materiales). |
| 26-sep | **Eliminado `grade-all`:** "Calificar con IA" llama a `/grade` por entrega desde el cliente, con progreso y corte por límite (429). |
| 26-sep | **`Model_studie/pipeline.py` solo con métricas** (`--generar-plantilla-humano`, `--validar-humano`). |
| 26-sep | **Login** sin el recuadro de cuentas demo. |
| 26-sep | **Cookie de sesión firmada** (HMAC-SHA256 con `SESSION_SECRET`, vencimiento en el servidor, `secure` en producción). |
| 26-sep | **`STAGE=dev` ignorado en producción** (`src/lib/stage.ts`). |
| 26-sep | **Nota = suma de los puntajes por pregunta**; `GradingVersion` guarda `holisticTotalScore` y `totalSource`. |
| 26-sep | **Re-ingreso de pruebas:** confirmación antes de reemplazar, la corrección vuelve a PENDING, la auditoría humana se archiva en `GradingVersion` (`audited*`), `submissionFileUrlUsed`, nombres de archivo únicos al subir (`src/lib/gradingReset.ts`). |
| 26-sep | Carpetas huérfanas de `public/uploads/` borradas. |
| 26-sep | **P0.1 — Permisos por recurso** (`src/lib/authz.ts`): todas las rutas verifican que el curso, la evaluación o la entrega sean del profesor (el ADMIN, todo). `GET /api/submissions/[id]` no pedía sesión. Las páginas `mis-examenes` y `resultados` filtran por profesor. Solo el ADMIN crea cursos a nombre de otro. `/api/records/batch` exige que el archivo esté en la carpeta de la evaluación y que el alumno esté matriculado. |
| 26-sep | **P0.2 — Registro de ejecuciones** (`src/lib/llmRun.ts`): cada llamada a un LLM (Grader y Agente de pauta) queda en `EvaluationTrace`, incluidas las fallidas, con estado, error, parámetros, prompts, respuesta cruda, tokens (con caché) y tiempo, enlazada a la corrección y a la versión. Se eliminaron las trazas por criterio. El panel de admin volvió a mostrar consumo (antes mostraba cero desde la corrección holística). El límite de correcciones cuenta ejecuciones del Grader, no entregas. |
| 27-sep | **El registro de ejecuciones sobrevive a borrar una evaluación, entrega o corrección** (relaciones con `onDelete: SetNull`) y guarda el profesor (`EvaluationTrace.professorId`), así el costo sigue atribuido y el límite de correcciones no se "devuelve" al borrar. El panel de admin muestra "Evaluación eliminada". |
| 27-sep | **Alumnos de prueba** (`npm run db:alumnos-prueba`, `prisma/alumnos-prueba.mjs`): 12 alumnos ficticios (correos `@alumnos-prueba.examai.test`, RUT válidos inventados) matriculados en un curso, para probar la corrección de varios alumnos. `-- --borrar` los elimina con sus entregas. |
| 26-sep | **P0.3 — Almacenamiento privado** (`src/lib/storage.ts`, `/api/files/...`): pruebas y pautas fuera de `public/`, en `storage/uploads/` (excluido de git); las URLs `/uploads/...` pasan por una ruta que verifica sesión y permisos. Borrar una evaluación o un curso borra sus archivos. |
| 27-sep | **Modelos de OpenAI y Google en toda la app.** `models.ts` suma GPT-6 Astra, Sol y Luna (API Responses) y Gemini 3.1 Pro (preview) y 3.8 Flash, con precios verificados en la documentación oficial; `llmRun.ts` despacha a cada proveedor, traduce los adjuntos (PDF/imagen) y normaliza la respuesta (texto, resumen del razonamiento, tokens, rechazo, corte). Selector de Config IA agrupado por proveedor, con los modelos sin clave API deshabilitados. SDKs `openai` y `@google/genai`; claves `OPENAI_API_KEY` y `GEMINI_API_KEY`. Probado con un PDF sintético: GPT-6 Luna y Gemini 3.8 Flash leen el PDF y responden el JSON. Hallazgo: Gemini 3.8 Flash rechaza el nivel de razonamiento "minimal" (el mínimo usable es "low"). |
| 27-sep | **P1 — Router por asignatura.** Servicio único de corrección (`src/lib/gradingService.ts`: preparar → Router → Grader → guardar). Catálogo único de modelos y precios (`src/lib/models.ts`) con los parámetros que acepta cada modelo. Tabla de ruteo `RoutingPolicy` con Álgebra Lineal, Cálculo, EDO y General (`src/lib/routingPolicies.ts`, se crean solas). `Assessment.subjectCategory` (+ origen y justificación), que propone el Agente de pauta en la misma llamada y el profesor puede fijar. Router reescrito (`routeAssessment`); se eliminó la clasificación por keywords y `Assessment.aiExamType`. Grader con guía de la asignatura, razonamiento extendido y esfuerzo. Config IA con asignatura, modelo y temperatura "según la asignatura" y vista previa de la ruta; la consola de auditoría y el historial muestran la ruta y el porqué. Panel de admin con precios vigentes y costo de caché. |

## Pendiente

### P0 — Seguridad y trazabilidad ✅ Listo (27-sep-2026)

Todo el P0 está hecho y probado en la app:
- [x] Permisos por recurso (18 operaciones sobre un curso ajeno → 403).
- [x] Registro de ejecuciones: una corrección real y una re-corrección del 27-sep quedaron registradas y enlazadas a su corrección, versión, entrega y profesor; una corrección fallida queda como "error"; el registro se conserva al borrar la evaluación.
- [x] Almacenamiento privado en un bucket S3 (subir, leer, borrar; descarga directa → 403).
- [x] Prompt caching verificado: la segunda corrección leyó la pauta desde caché (8.787 tokens).

Hallazgo de la prueba del 27-sep: en las dos correcciones la IA declaró un total 2–2,5 puntos más alto que la suma de su propio desglose (8,4 vs 5,9 y 7,6 vs 5,6). Con el total declarado ambos exámenes habrían aprobado; con la suma (la nota que se usa) reprueban. Confirma que la nota debe calcularse con la suma por pregunta y es un resultado para la memoria.

### P1 — Router por asignatura (núcleo de OE4)

4. [x] **Servicio único de corrección** (`src/lib/gradingService.ts`): `prepareGrading` (carga y ruta), `runGrading` (Grader), `saveGrading` (corrección, versión y registro). `/grade` quedó solo con permisos y límite. Errores con código HTTP (`GradingError`) para reutilizarlo en el benchmark.
5. [x] **Modelos y precios en un solo archivo** (`src/lib/models.ts`): Sonnet 5, Opus 5 y Haiku 4.5 (generación actual) y Sonnet 4.6 y Opus 4.8 (anterior), con precios vigentes, caché y los parámetros que acepta cada uno (`resolveGenerationParams`). El panel de admin calcula el costo con caché y sin SQL con precios a mano.
6. [x] **Schema:** `RoutingPolicy` (asignatura, modelo, razonamiento extendido, esfuerzo, temperatura, guía, origen) y `Assessment.subjectCategory` (+ `subjectCategorySource`, `subjectCategoryReason`). `GradingVersion` y `EvaluationTrace` guardan la política, el razonamiento y el esfuerzo; `EvaluationTrace` también el resumen del razonamiento extendido (`thinking`) y los parámetros omitidos (`notes`). Las 4 políticas se crean solas.
7. [x] **Agente de pauta** clasifica la asignatura en la misma llamada (con justificación); no pisa una asignatura fijada por el profesor.
8. [x] **Router reescrito** (`routeAssessment`) sobre `RoutingPolicy`; eliminados `detectExamType`, las guías math/humanities/general y `Assessment.aiExamType`. El modelo y la temperatura fijados en la evaluación ganan sobre la tabla. La decisión queda en el registro, enlazada a la versión.
9. [x] **Grader:** guía desde la política, razonamiento extendido y esfuerzo; lee solo los bloques de texto y guarda el resumen del razonamiento aparte. `max_tokens` 16.000 por defecto (antes 4.096).
10. [x] **Guías de corrección** de Álgebra Lineal, Cálculo, EDO y General — primera versión. [ ] Validarlas con los ayudantes de cada ramo.
11. [x] **Interfaz:** en Config IA, selector de asignatura (con la justificación de la IA), modelo y temperatura "según la asignatura", y vista previa de la ruta con la guía; en la consola de auditoría y el historial, la ruta con que se corrigió y el porqué.

Verificación: `tsc` y lint limpios; tabla de ruteo, decisiones del Router y parámetros por modelo probados con un script local (sin API). En la app: Config IA (vista previa de la ruta, guardar y quitar la asignatura), validaciones de la API (modelo, asignatura o temperatura inválidos → 400 sin cambiar datos), consola de auditoría e historial con versiones anteriores al P1 ("Router anterior") y panel de admin con los precios nuevos y la caché.
- [ ] Falta probar con llamadas reales (pagadas): re-subir una pauta para ver la clasificación de asignatura, y una corrección con la ruta nueva para ver la ruta y el porqué en la consola.

Cambios de comportamiento a tener presentes:
- La temperatura por defecto baja de 0,2 a 0,1 en las asignaturas matemáticas (la de General sigue en 0,2).
- Elegir Opus 4.8 en Config IA fallaba siempre con error 400 (la app mandaba temperatura, que ese modelo rechaza). Ahora la temperatura se omite en los modelos que no la aceptan y queda anotado en el registro.
- Opus 5 lleva respaldo ante rechazos: si declina una corrección, la API la reintenta con Opus 4.8 en la misma llamada; el registro y la versión guardan el modelo que respondió.

### P2 — Benchmark (OE7)

12. [ ] Script de benchmark por línea de comandos (entregas × configuraciones × repeticiones), usando el servicio del punto 4. Incluir Sonnet 5 (más nuevo y más barato que Sonnet 4.6: $2/$10 vs $3/$15 por millón de tokens), los GPT-6 y los Gemini, y probar cada modelo con y sin razonamiento extendido (en Gemini 3 y GPT-6 Astra no se puede apagar: comparar niveles de esfuerzo).
    - [ ] **Cargar saldo en la cuenta de OpenAI:** en la prueba del 27-sep una llamada a GPT-6 Sol respondió 429 "no credits remaining".
    - [ ] **Activar la facturación en el proyecto de Gemini** antes de enviar exámenes reales: la API gratuita puede usar lo enviado para mejorar productos de Google.
    - [ ] Verificar con una corrección real que el resumen del razonamiento de OpenAI y Gemini llega al registro (en la prueba con un PDF trivial vino vacío, porque casi no razonaron).
13. [ ] Exportar a CSV e importar notas de ayudantes por pregunta.
14. [ ] Métricas en `pipeline.py`: QWK, error medio en puntos de nota, sesgo y desviación entre repeticiones; separación calibración (30%) / evaluación (70%).
15. [ ] Calibración con ejemplos corregidos (few-shot) por política.

### P3 — Deuda y documentación

16. [ ] Contraseña por defecto `demo1234` para cuentas nuevas (matrícula manual, import CSV, admin) — postergado a pedido.
17. [ ] Versionar `.env.example`: el `.gitignore` lo ignora con `.env*` y ahora documenta `SESSION_SECRET`.
18. [ ] Actualizar README, `PROJECT_STRUCTURE.md` y el `CLAUDE.md` de la raíz: `session.ts` firmado, `stage.ts`, `gradingReset.ts`, `authz.ts`, `storage.ts`, `llmRun.ts`, `/api/files`, `SESSION_SECRET`, `STORAGE_DRIVER`/`STORAGE_DIR`/`S3_BUCKET`/`AWS_*`, campos nuevos de `GradingVersion` y `EvaluationTrace`, y el Router por asignatura. (`sa/CLAUDE.md` y la skill de convenciones ya se actualizaron en el P1.)
19. [ ] Probar "Re-calificar con IA" sobre una entrega auditada (requiere una llamada real a la API).
20. [ ] Opcional: migraciones versionadas de Prisma en vez de `db push`.
21. [ ] Al actualizar `@anthropic-ai/sdk` (hoy 0.105): pasar el respaldo de Opus 5 a `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), que Anthropic recomienda porque elige el respaldo según el motivo del rechazo. Hoy va fijo a Opus 4.8 porque el SDK no tipa la forma nueva.

### P4 — Despliegue en la nube (antes de que otras personas usen la app)

Hoy la app y la base de datos corren en local (Postgres en Docker); solo los archivos están en la nube (S3). Local basta para desarrollar y para el benchmark (compara con un CSV de notas de ayudantes, no necesita que ellos entren a la app). Pasa a ser necesario si el profesor guía, Raimundo o los ayudantes van a usar la consola, y fortalece el "computación en la nube" del objetivo general.

22. [ ] Mientras siga en local: respaldo periódico de la base (`pg_dump` al bucket S3). Hoy los resultados de la memoria (correcciones, versiones, registro de ejecuciones) viven en un solo computador sin respaldo.
23. [ ] Migraciones versionadas de Prisma (`prisma migrate`) en vez de `db push`, requisito antes de tener una base de producción (ver punto 20).
24. [ ] Base administrada: **AWS RDS PostgreSQL en `us-east-2`**, misma región y proveedor que el bucket, con respaldos automáticos y cifrado. Alternativa más simple: Neon o Supabase (declarar la ubicación de los datos).
25. [ ] Desplegar la app (AWS App Runner o Vercel), con las variables de entorno como secretos y `STAGE` sin `dev`.
26. [ ] Resolver antes la contraseña por defecto `demo1234` (punto 16): con la app expuesta a internet deja de ser aceptable.
27. [ ] En la memoria: declarar dónde quedan los datos de los alumnos (S3 y RDS en EE.UU., más los proveedores de IA: Anthropic, OpenAI y Google) o, si no se despliega, describir la plataforma como "preparada para la nube, validada en local".

## Decisiones pendientes

- **"Confianza IA":** la autodeclara el modelo. ¿Sacarla de la consola o dejarla con una etiqueta que lo aclare?
- **Corridas del benchmark:** ¿tabla aparte (`BenchmarkRun`, recomendado) o como versiones de la corrección?
- **`RubricTemplate` (biblioteca de rúbricas):** ¿se sigue usando ahora que la pauta se estructura sola?
- ~~**AWS:** cuenta y región para el bucket S3.~~ Resuelto el 26-sep: bucket privado en `us-east-2` (Ohio). Los exámenes quedan almacenados en EE.UU. (igual que al enviarlos a la API de Anthropic); mencionarlo en la memoria.
- ~~**Registro de ejecuciones al borrar una evaluación.**~~ Resuelto el 27-sep: se conserva (ver "Hecho").

## Fuera del código

- [ ] **Pedir las pruebas corregidas por ayudantes** (Álgebra Lineal, Cálculo 1, EDO), con puntaje por pregunta, anonimizadas y con autorización. Idealmente un subconjunto corregido por dos ayudantes (techo de acuerdo humano).
- [ ] **Acordar con el profesor guía** el cambio de alcance: Solver redefinido como Agente de pauta, RAG a trabajo futuro, Router por asignatura en vez de por pregunta.
- [ ] La entrega de prueba de la evaluación "p1" es un examen real sin anonimizar (también quedó en el bucket S3): reemplazarla por una anonimizada y borrar la original del bucket.

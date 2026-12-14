# TODO de desarrollo Mateo (antes ExamAI) — PT2

Plan vigente desde la revisión de arquitectura del 26-sep-2026. Las decisiones de diseño y su justificación están en Notion ("Bitácora de decisiones de diseño" y "Arquitectura — del Hito 2 a la implementación"). El TODO anterior (21-ago al 21-sep) quedó archivado en [`docs/historial/TODO_ago-sep-2026.md`](historial/TODO_ago-sep-2026.md) y describe un estado que ya no existe.

## Estado actual (06-nov-2026)

La app se llama **Mateo** desde el 06-nov (antes ExamAI). El código está completo para la validación: Agente de pauta → Router por asignatura → Ingesta (opcional, en dos pasos) → Grader → consola de revisión, en producción (Vercel + Supabase + S3). En producción las cuatro asignaturas corrigen con **Gemini 3.5 Flash** (`source: "benchmark"`, por el benchmark del 10–12 oct); solo Álgebra Lineal va en dos pasos. La tabla vive en la base y el ADMIN la edita en `/configuracion`. Para experimentar sin terminal hay tres pantallas de ADMIN: laboratorio de transcripción, corrección rápida (pipeline completo con modelo, pasos, herramientas y prompts forzables) y modelos de Amazon Bedrock.

**El camino crítico es la validación (OE7) y la escritura de la memoria**, no más funciones: según la Carta Gantt ambas van atrasadas (validación 01–20 oct, Metodología y Resultados 07–27 oct). El 06-nov llegaron datos nuevos con nota humana (ver "Datos nuevos"), con los que se puede pasar de 8 pruebas a varios cientos.

Lo que sigue describe el estado al 27-sep y se conserva como historia:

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
| 27-sep | **Rutas sin `/dashboard`.** El panel pasa a un grupo de rutas (`src/app/(panel)/`): `/inicio`, `/cursos`, `/evaluaciones/[id]`, `/evaluaciones/[id]/revisar/[entrega]` (antes `.../auditar/...`), `/entregas` (antes `/dashboard/resultados`), `/configuracion`, `/admin`. `proxy.ts` protege cada prefijo; las URLs viejas redirigen (`next.config.ts`). En la interfaz "auditar" pasó a "revisar" y "Aprobar / Aprobar y publicar" a "Guardar revisión / Guardar y publicar". Evaluaciones del curso clickeables; "Calificar todo" pide confirmación. |
| 27-sep | **Limpieza de vistas.** Se quitaron "Nuevo escaneo" (duplicaba "Ingresar exámenes" de la evaluación) y "Mis exámenes"; queda una sola vista **Entregas** (`/dashboard/resultados`) con indicadores y filtros que funcionan (búsqueda, curso, evaluación, estado). Filas clickeables en todas las tablas de entregas y ejecuciones (`ClickableRow`). Se quitaron los botones que no hacían nada ("Reportar", "Exportar reporte"). La "Confianza IA" ya no se muestra (la autodeclara el modelo; se sigue guardando). Las listas muestran la nota del profesor si la corrección fue auditada (antes siempre la de la IA). **Configuración** real: nombre editable y cambio de contraseña (`/api/account`, `/api/account/password`, exige la contraseña actual). |
| 27-sep | **Pestaña "Ejecuciones" en el panel de admin** (`dashboard/admin/ejecuciones`): todo el registro de ejecuciones con filtros (agente, estado, modelo, profesor, fechas, evaluación), totales de tokens, costo y tiempo de lo filtrado, paginación y exportación a CSV sin nombres de alumnos (`/api/admin/executions/export`); detalle por ejecución con parámetros, costo por componente (entrada, caché, salida), prompts, respuesta cruda, razonamiento y ejecuciones de la misma corrección. El panel de admin pasa a tener pestañas (Resumen, Ejecuciones, Usuarios). |
| 27-sep | **Consola de auditoría rehecha:** visor único examen/pauta fijo al hacer scroll, propuesta y retroalimentación primero; las tarjetas ya no se estiran (el `Card` tenía `h-100` por defecto). La pauta y el prompt se editan solo en la evaluación; la consola los muestra en solo lectura. Los PDF se cargan una vez (antes se volvían a descargar de S3 en cada cambio de pestaña; `/api/files` pasa de `no-store` a `private, max-age=600`). |
| 27-sep | **Modelos de OpenAI y Google en toda la app.** `models.ts` suma GPT-6 Astra, Sol y Luna (API Responses) y Gemini 3.1 Pro (preview) y 3.8 Flash, con precios verificados en la documentación oficial; `llmRun.ts` despacha a cada proveedor, traduce los adjuntos (PDF/imagen) y normaliza la respuesta (texto, resumen del razonamiento, tokens, rechazo, corte). Selector de Config IA agrupado por proveedor, con los modelos sin clave API deshabilitados. SDKs `openai` y `@google/genai`; claves `OPENAI_API_KEY` y `GEMINI_API_KEY`. Probado con un PDF sintético: GPT-6 Luna y Gemini 3.8 Flash leen el PDF y responden el JSON. Hallazgo: Gemini 3.8 Flash rechaza el nivel de razonamiento "minimal" (el mínimo usable es "low"). |
| 27-sep | **P1 — Router por asignatura.** Servicio único de corrección (`src/lib/gradingService.ts`: preparar → Router → Grader → guardar). Catálogo único de modelos y precios (`src/lib/models.ts`) con los parámetros que acepta cada modelo. Tabla de ruteo `RoutingPolicy` con Álgebra Lineal, Cálculo, EDO y General (`src/lib/routingPolicies.ts`, se crean solas). `Assessment.subjectCategory` (+ origen y justificación), que propone el Agente de pauta en la misma llamada y el profesor puede fijar. Router reescrito (`routeAssessment`); se eliminó la clasificación por keywords y `Assessment.aiExamType`. Grader con guía de la asignatura, razonamiento extendido y esfuerzo. Config IA con asignatura, modelo y temperatura "según la asignatura" y vista previa de la ruta; la consola de auditoría y el historial muestran la ruta y el porqué. Panel de admin con precios vigentes y costo de caché. |
| 04-nov | **Alumno como texto libre en "Ingresar exámenes".** El selector de matriculados pasa a un campo de texto con sugerencias (nombre o correo; con nombres repetidos se elige por correo). Si lo escrito no es un matriculado, la fila queda como "Nuevo", se pide confirmar la lista de alumnos nuevos y `/api/records/batch` (`studentName` + `createIfMissing`) los crea y matricula en la misma transacción que su entrega, sin correo (correo interno `.invalid`, "Sin correo" en las vistas; `src/lib/studentPlaceholder.ts`). Matricularlo después con su correo, a mano o por CSV, completa ese registro con sus entregas. Nunca se crea un alumno desde el nombre del archivo. Tests en `studentIdentity.test.ts`. |
| 18-oct | **Corrección en dos pasos** (`transcriber.ts`): el Agente de Ingesta transcribe el examen (Gemini), borra nombres y RUT del texto y el Grader corrige sobre la transcripción; se activa por asignatura (`RoutingPolicy.twoStep`) y, si falla, se corrige en un paso. **Herramientas de cálculo exacto** para el Grader (`RoutingPolicy.tools`, solo en dos pasos). |
| 31-oct | **Gemini como modelo por defecto** (`DEFAULT_MODEL`, hoy `gemini-3.6-flash`) por el benchmark del 10–12 oct. El `.env` local apunta al Postgres de Docker; las URLs de Supabase viven en `.env.supabase`. |
| 06-nov | **Laboratorio de transcripción** (`/admin/laboratorio`): archivos, experimentos, corridas y métricas (acuerdo entre corridas, similitud con la referencia, valores esperados, tokens, costo). |
| 06-nov | **Corrección rápida** (`/admin/correccion-rapida`): pipeline completo de producción sobre una pauta y exámenes subidos ahí, con modelo, temperatura, uno/dos pasos y herramientas forzables; pregunta extraída editable (descripción y respuesta de referencia); prompts del Grader y de la Ingesta editables con biblioteca (`prompt_templates`) y vista previa exacta; cada corrida guarda el prompt enviado. Reemplaza los scripts `.tmp` de terminal. |
| 06-nov | **Tabla de ruteo editable** por el ADMIN en `/configuracion` (crear, editar, borrar, valores de fábrica). |
| 06-nov | **Amazon Bedrock** como proveedor opcional (`/admin/modelos`, API Converse, `BEDROCK_API_KEY`): alta, prueba con un clic y uso en laboratorio, corrección rápida y tabla de ruteo. En pausa: la clave venció y se decidió seguir solo con Gemini. |
| 07-nov | **Arreglos de producción (plan al Hito 2):** reintento ante fallas pasajeras del proveedor en `runLlm` (`llmRetry.ts`: 503/529/504/red y 429 por minuto; no la cuota diaria ni la falta de saldo; 3 intentos, 120 s de presupuesto; queda anotado en el registro) y mensaje claro al profesor si igual falla; Sonnet 4.6 fuera de `PAUTA_MODELS` (cuenta sin saldo); tabla de ruteo de producción de `gemini-3.5-flash` a `gemini-3.6-flash` (mismo modelo, ahora con su nombre real); `/api/health` con Vercel Cron diario para que Supabase no se pause (requiere `CRON_SECRET` en Vercel). La otra memorista sigue como ADMIN (decisión de Martín: necesita los laboratorios). |
| 06-nov | Migraciones `transcription_lab`, `quick_grading`, `quick_grading_prompts` y `bedrock_models` aplicadas en Supabase (con respaldo previo). App renombrada a **Mateo** (los identificadores internos siguen como `examai`). |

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

### P1.5 — Mejoras del motor (comentarios al documento del Hito 1 PT2, 27-sep)

- [x] (hecho 27-sep; probado con pauta real el 03-oct) **El Agente de pauta debe usar también el título, el curso y la descripción para clasificar la asignatura.** Hoy el prompt (`buildUserPrompt` en `src/lib/pautaStructure.ts`) solo recibe la pauta adjunta y la lista de asignaturas: no ve el nombre de la evaluación ni del curso. Si el título o el curso dicen el ramo ("Álgebra Lineal", "Cálculo I"), es una señal fuerte y barata. Mantener la regla de que manda el contenido de las preguntas cuando el título es ambiguo o genérico ("Prueba 1").
- [x] (hecho 27-sep, salvo el paralelismo, que sigue pendiente) **Tiempo de corrección por prueba y por curso.** El registro ya guarda el tiempo de cada ejecución (en la demo: 56,5 s por prueba de 4 páginas; Agente de pauta 21 s una vez por evaluación), pero la app no lo muestra de forma útil. Agregar: tiempo promedio por corrección y total del lote en la evaluación; tiempo total por curso; y una estimación antes de "Calificar todo" (N entregas × promedio, p. ej. 40 pruebas ≈ 38 min en serie). Evaluar correr 2–3 correcciones en paralelo para bajar el total (cuidando los límites de uso de cada proveedor). Sirve también como métrica de latencia para el benchmark y la memoria.

- [x] **Escala de notas del curso (03-oct):** la exigencia por defecto pasó de 60 % a 50 % (`DEFAULT_PASSING_PCT` en `src/lib/grading.ts`), que equivale a nota = 1 + 6 × puntaje / máximo, la escala que usa Álgebra Lineal. Cada evaluación puede fijar la suya. La vista de revisión ahora respeta el porcentaje de la evaluación.

### Primera comparación IA vs. humano (03-oct, 8 pruebas reales anonimizadas, Prueba 1 de Álgebra Lineal)

Detalle y tablas en Notion ("Primera comparación IA vs. corrección humana"). Resumen, en puntos (P1 y P2 valen 6 cada una; la planilla no trae subpreguntas):

- Sonnet 4.6: P1 sesgo +1,31 (MAE 1,31), P2 sesgo −0,54 (MAE 0,91), total MAE 0,90 sobre 12; aprobado Kappa 0,71, F1 0,80. Los errores de P1 y P2 se compensan en el total.
- Sonnet 5: P1 sesgo +1,06 (MAE 1,19), P2 sesgo +0,14 (MAE 0,41, ICC 0,95), total MAE 1,25; aprobado Kappa 0,33, F1 0,57. Mejor por pregunta, peor en la nota final; 32 s por prueba contra 69 s.
- Los dos modelos sobrepuntúan P1 en ~1 punto: hipótesis de que el corrector humano fue más exigente en P1 que la pauta escrita.
- [ ] Pedir a Raimundo / ayudantes el puntaje humano por subpregunta (sobre todo de P1).
- [ ] Usar el error por pregunta, no la nota final, como métrica para elegir modelo en el benchmark.
- [ ] Repetir con más pruebas, más modelos y más de una corrida por prueba (n = 8 no alcanza para afirmar la meta de Kappa).

### Datos nuevos con nota humana (llegaron el 06-nov-2026)

Están en `SA/Pruebas/` (fuera del repo; no moverlos dentro de `sa/`). Vienen sin anonimizar (nombre o RUT en el nombre del archivo y en la hoja); **Martín confirmó el 06-nov que hay permiso para usarlas y no hace falta anonimizarlas** para corregirlas con la app. Igual no van nombres ni RUT a la memoria, al repo ni a documentación compartida: ahí se usan códigos o datos agregados.

- **Álgebra Lineal 2026-20, Pruebas 1 y 2** (`Pruebas AL 2026-20/recorrección prueba {1,2}/<sección>/P{1,2,3}/`): 4 secciones, un PDF por alumno **y por pregunta**. Prueba 1: 233 alumnos en la planilla; Prueba 2: 225. ≈ 1.370 PDF.
  - Pautas (texto digital): `prueba1_pauta.pdf` (P1 a/b/c de 2 pts; P2 a/b de 3 pts; P3 de 6 pts en subpartes) y `prueba2_pauta.pdf` (P1 a/b/c de 2 pts; P2 de 6 pts en a–e; P3 de 6 pts). 18 puntos por prueba.
  - Notas: `Notas Pruebas AL 2026-20.xlsx`, nota por pregunta **en escala 1–7** (P1, P2, P3) y nota final, para la prueba original y la «Recorregida». La recorrección cambió la nota de 38 alumnos en la Prueba 1 (17/20/13 cambios en P1/P2/P3) y de 1 en la Prueba 2. La hoja «Ayudantes» dice qué ayudante corrigió cada pregunta de cada prueba.
- **EDO 2026-20, Prueba 1** (`P1-…/P1/`): 82 alumnos, 328 fotos JPG nombradas por RUT y página (116 con sufijo «(n)», posibles duplicados).
  - Pauta: `P1-…/prueba1_pauta (1).pdf` (P1: i 1,5 + ii 2 + iii 1,5 + b 1 = 6 pts; P2: a 4 + b 2 = 6 pts).
  - Notas: `Notas_EDO_2026-20.xlsx`, hoja «PRUEBA 1»: «NOTA P1», «NOTA P2» (escala 1–7), nota, décimas y NF.
- **Escala:** las notas por pregunta están en 1–7. Hipótesis a confirmar: nota de la pregunta = 1 + puntaje (puntaje sobre 6), igual a la escala del curso (50 %). Así se comparan con los puntajes que devuelve el Grader.

Tareas, en orden:
- [x] Pautas y planillas de notas (06-nov).
- [ ] **Tapar la nota del corrector:** viene escrita en la misma hoja (marcas, puntajes parciales y total). Si el modelo la ve, la comparación IA vs. humano queda contaminada. Como la nota ya está en la planilla, se puede tapar sin perderla. Opciones: borrar los trazos rojo/morado por color (las respuestas están en otro color, pero no siempre), tapar a mano o pedir los escaneos sin corregir. Para probar que la app corrige una sección no hace falta.
- [ ] **Juntar por alumno:** en AL cada pregunta es un archivo; unir P1+P2+P3 de cada alumno en un PDF (o corregir por pregunta, que la app hoy no hace). En EDO, armar un PDF por alumno con sus fotos y descartar los duplicados.
- [ ] **Tabla de nota humana** por alumno y pregunta, enlazada al archivo por un código: AL desde la planilla (usar la «Recorregida» como nota final y la original como segunda referencia), EDO desde la planilla.
- [x] **Piloto (06-nov), en la corrección rápida local** (sesiones «Piloto AL 2026-20 Prueba 1» y «Piloto EDO 2026-20 Prueba 1»; PDF por alumno en `SA/Pruebas/armados/`, notas en `armados/notas_humanas.csv`). AL, dos pasos: US$ 0,023 y 26 s por alumno; error de nota 0,32 (sesgo −0,22); aprobación 10/10. EDO, un paso: US$ 0,012 y 15 s; error 0,38 (sesgo +0,38); aprobación 8/10. Total gastado ≈ US$ 0,40. **No vale como validación:** la IA ve la nota del corrector (en EDO una corrección dice que «coincide con el desglose del corrector en el papel»; 7 de 20 puntajes idénticos al humano). Hallazgo: una respuesta de Gemini llegó sin ninguna letra «s» y se guardaba como nota 1,0; desde el 06-nov `grader.ts` la marca como fallida.
- [x] Sacar las marcas del corrector (borrado por color) y repetir el piloto (06-nov-2026, sesiones «Piloto limpio …»). Se borra la tinta roja/magenta/morada (tono ≥ 280° o < 25°) y se conserva la azul. **EDO:** borrado completo; nota MAE 0,50 (sesgo +0,40, la IA es más generosa), puntaje por pregunta MAE 0,63/0,39 de 6, aprobación 7/10, 5/20 preguntas idénticas al humano (antes 7/20) y ninguna corrección cita al corrector (antes 1). Esta es la línea base honesta de EDO. **AL:** borrado parcial: muchas páginas están escaneadas en escala de grises y la nota del corrector queda en negro; nota MAE 0,31, aprobación 10/10.
- [ ] AL: para las páginas en gris, tapar la zona de la nota del corrector (recuadro fijo o detección del «x/6») o pedir los escaneos en color; sin eso, AL no sirve para la validación.
- [ ] Muestra de validación (con las marcas ya borradas; quedan ≈ US$ 4,6 de Gemini): 60 de AL (15 por sección, dos pasos), 60 de EDO (un paso) y 20 con 2 repeticiones extra.
- [ ] Recorrección: las 38 notas cambiadas de AL Prueba 1 parecen revisiones a pedido del alumno (confirmarlo), no una segunda corrección independiente; sirven como ejemplo de variación humana, no como techo del Kappa. Para el techo haría falta que otra persona corrija una muestra a ciegas.

### P2 — Benchmark (OE7)

**Criterio: gasto mínimo** (decisión del 27-sep). Estimación por corrección con ~12k tokens de entrada y ~3k de salida, sin razonamiento extendido (con razonamiento la salida puede duplicarse o triplicarse): GPT-6 Luna ≈ US$0,003 · Gemini 3.8 Flash ≈ 0,02 · Haiku 4.5 ≈ 0,03 · Sonnet 5 / GPT-6 Sol ≈ 0,05 · Gemini 3.1 Pro ≈ 0,06 · Sonnet 4.6 ≈ 0,07–0,08 (medido) · Opus 5 ≈ 0,14 · GPT-6 Astra ≈ 0,27. La salida cuesta 5× la entrada: el largo del razonamiento que pide el prompt es lo que más pesa.
- [ ] **API de lotes (Batch) en el benchmark:** 50% de descuento en los tres proveedores, a cambio de esperar el resultado (hasta 24 h). No sirve para la corrección normal de la app, sí para el benchmark.
- [ ] **Benchmark por etapas:** piloto de 5 pruebas con todos los modelos, sin repeticiones; solo los 2–3 mejores por asignatura pasan a la corrida completa con 3 repeticiones. Opus 5 y GPT-6 Astra entran solo si ningún modelo más barato alcanza la meta.
- [ ] **Presupuesto antes de correr:** el script estima el costo (entregas × configuraciones × repeticiones × precio) y pide confirmación; se detiene si supera un tope.
- [ ] **Topes en cada proveedor:** límite de gasto mensual en Anthropic, OpenAI y Google (alertas de facturación), por si algo se descontrola.
- [ ] Probar un prompt con razonamiento más breve (menos tokens de salida) y ver si cambia la precisión.
- [ ] Desarrollo y pruebas de integración con modelos baratos (GPT-6 Luna, Gemini 3.8 Flash) y PDFs sintéticos; los exámenes reales, solo en el benchmark.
- [ ] Si el benchmark muestra que un modelo más barato rinde igual, cambiar el modelo por defecto (Sonnet 5 cuesta un tercio menos que Sonnet 4.6).

12. [ ] Script de benchmark por línea de comandos (entregas × configuraciones × repeticiones), usando el servicio del punto 4. Incluir Sonnet 5 (más nuevo y más barato que Sonnet 4.6: $2/$10 vs $3/$15 por millón de tokens), los GPT-6 y los Gemini, y probar cada modelo con y sin razonamiento extendido (en Gemini 3 y GPT-6 Astra no se puede apagar: comparar niveles de esfuerzo).
    - [ ] **Cargar saldo en la cuenta de OpenAI:** en la prueba del 27-sep una llamada a GPT-6 Sol respondió 429 "no credits remaining".
    - [ ] **Activar la facturación en el proyecto de Gemini** antes de enviar exámenes reales: la API gratuita puede usar lo enviado para mejorar productos de Google.
    - [ ] Verificar con una corrección real que el resumen del razonamiento de OpenAI y Gemini llega al registro (en la prueba con un PDF trivial vino vacío, porque casi no razonaron).
13. [ ] Exportar a CSV e importar notas de ayudantes por pregunta.
14. [ ] Métricas en `pipeline.py`: QWK, error medio en puntos de nota, sesgo y desviación entre repeticiones; separación calibración (30%) / evaluación (70%).
15. [ ] Calibración con ejemplos corregidos (few-shot) por política.

### P3 — Deuda y documentación

16. [x] Contraseña por defecto `demo1234` para cuentas nuevas — resuelto el 11-oct: acceso solo por invitación (las cuentas se crean con la contraseña que elige la persona) y los alumnos matriculados se crean sin contraseña usable. Solo queda el admin del seed: cambiarla.
17. [x] `.env.example` versionado (excepción `!.env.example` en `.gitignore`), sin secretos, con las claves de los tres proveedores. (27-sep)
18. [x] README, `PROJECT_STRUCTURE.md`, `sa/CLAUDE.md` y el `CLAUDE.md` de la raíz actualizados al estado del 27-sep (sesión firmada, permisos, S3, registro de ejecuciones, Router por asignatura, tres proveedores).
19. [ ] Probar "Re-calificar con IA" sobre una entrega auditada (requiere una llamada real a la API).
20. [x] Migraciones versionadas de Prisma en vez de `db push` (11-oct; ver `docs/deploy-vercel.md`).
21. [ ] Al actualizar `@anthropic-ai/sdk` (hoy 0.105): pasar el respaldo de Opus 5 a `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), que Anthropic recomienda porque elige el respaldo según el motivo del rechazo. Hoy va fijo a Opus 4.8 porque el SDK no tipa la forma nueva.
22. [x] Comentario por pregunta editable en la consola de revisión (13-dic-2026): `GradingDetail.finalFeedback` (migración `20261213200000_question_feedback`, aditiva), editable por pregunta en la consola, archivado en `GradingVersionDetail.auditedScore/auditedFeedback` al volver a corregir, y usado en el Excel, el panel y el modal de la evaluación (`questionFeedback.ts`). Hay que aplicar la migración en Supabase (`npm run db:deploy:prod`) antes de subir el código.

### P4 — Despliegue en la nube — hecho el 10 y 11-oct-2026

App en https://proyecto-de-titulo-wheat.vercel.app: Vercel (funciones en São Paulo) + Supabase (Postgres, São Paulo) + el bucket S3 privado. Guía en `docs/deploy-vercel.md`.

22. [x] Respaldo de la base: `npm run db:backup` (Supabase Free no hace respaldos). Correrlo antes de cada migración.
23. [x] Migraciones versionadas de Prisma; línea base `0_init` verificada contra Supabase; el CI las aplica desde cero.
24. [x] Base administrada: Supabase `sa-east-1` (en vez de RDS: gratis y en la misma región que las funciones de Vercel). Data API desactivada.
25. [x] App en Vercel con las variables como secretos y sin `STAGE`. Subida directa a S3 con URL firmada (límite de 4,5 MB de Vercel). Ramas `devel`/`main`, CI y Dependabot.
26. [x] Contraseña por defecto resuelta con el acceso por invitación (punto 16). Límite de intentos de login.
27. [ ] En la memoria: declarar dónde quedan los datos (base en São Paulo, archivos en Ohio, proveedores de IA en EE.UU.) y el cambio de alcance del portal del alumno (los alumnos no tienen acceso desde el 11-oct).
28. [x] (verificado el 11-oct: `0_init`, `login_attempts` e `invitations` figuran aplicadas) Aplicar las migraciones en Supabase una vez: `npx prisma migrate resolve --applied 0_init` y `npm run db:deploy`.
29. [ ] Cambiar la contraseña del admin del seed e invitar a los profesores desde `/admin/usuarios`.

### Agente de pauta: respaldo entre modelos y aviso cuando falla (11-oct-2026)

El 11-oct el Agente de pauta falló en producción porque la cuenta de Anthropic no tenía saldo: la evaluación quedó con la pauta subida, sin preguntas y con puntaje máximo 100, y la app dejaba corregir igual. Lo mismo había pasado el 10-oct en el benchmark.

- [x] El Agente de pauta prueba una lista de modelos en orden (Sonnet 4.6, Gemini 3.5 Flash, Gemini 3.8 Flash; `PAUTA_MODEL` la reemplaza) y avisa con cuál leyó la pauta.
- [x] Sin preguntas no se corrige: el servidor responde 400 y la evaluación muestra un aviso permanente, con "Calificar todo" deshabilitado y un botón para volver a leer la pauta sin subirla de nuevo.
- [x] Errores del proveedor en lenguaje claro (sin saldo, cuota, saturación).
- [x] Tests (`pautaStructure.test.ts`) y prueba real: Gemini 3.5 Flash devuelve la misma estructura que Sonnet 4.6 con la pauta de Álgebra Lineal.
- [ ] Definir `PAUTA_MODEL` en Vercel si se quiere otro orden, y activar la facturación de Gemini: en el nivel gratuito Google puede usar lo enviado y el tope es de 20 peticiones por día por modelo.
- [ ] Revisar el aviso en el navegador con una evaluación sin preguntas (no se probó en pantalla).
- [ ] Catálogo: seis modelos Gemini más (3 Flash preview, 3.1 Flash Lite, 3.5 Flash, 3.5 Flash Lite, 3.6 Flash, 3.7 Flash), agregados para el benchmark del 10-oct.

### Benchmark y calibración (10 al 12-oct-2026)

Todas las mediciones (tablas, CSV, transcripciones, crudos y scripts) están en `SA/Memoria/Datos validacion 2026-10/` (fuera del repo) y en Notion ("Datos y medidas del benchmark (consolidado, 12-oct-2026)"). Son datos de calibración: 8 pruebas, un corrector.

- Gemini 3.5 Flash es el modelo más cercano al corrector en la configuración base (error por pregunta 0,49 de 6 puntos); Sonnet 5, 0,86; Sonnet 4.6, 1,08; Haiku 4.5, 3,02.
- El modelo discrepa consigo mismo casi tanto como con el corrector (el total cambia 1,2 puntos entre corridas). El Kappa de aprobado no discrimina con 8 pruebas.
- Guía de corrección ajustada y PDF en resolución alta: sin mejora. Corrección en dos pasos (transcribir y puntuar) más herramientas de cálculo exacto: menor error del total (0,47 contra 0,78) y sin sesgo, en una sola corrida.
- Modelos de Amazon Bedrock (Nova, Llama 4, Gemma 3): no sirven ni como puntuadores ni como transcriptores.
- Código nuevo de esa fecha: `mathTools.ts`, `gradingTools.ts`, `toolLoop.ts`, `toolLoopGemini.ts`, `toolLoopBedrock.ts`; `llmJson.ts` (lectura tolerante del JSON). Desde el 18-oct las herramientas están conectadas al flujo (`RoutingPolicy.tools`, en dos pasos) y desde el 06-nov `toolLoopBedrock.ts` es el adaptador de Bedrock de la app.
- [ ] **Privacidad:** la última página del examen A2 (rotada) quedó con el nombre y RUT del alumno sin tapar y se envió así a los proveedores. Corregido en el archivo local, las transcripciones y la base local; falta reemplazar o borrar las 14 copias subidas al almacenamiento.
- [ ] Agregar a la anonimización una búsqueda automática de nombres y RUT en lo que devuelve la IA.
- [ ] Repetir la corrida de dos pasos con herramientas (medir su variación) y decidir si entra a la app.
- [x] Revisar `OPENAI_BASE_URL` en el `.env`: ya no está definida (verificado el 06-nov).

## Decisiones pendientes

- ~~**"Confianza IA":**~~ Resuelto el 27-sep: se quitó de la interfaz; se sigue guardando para analizar en el benchmark si se relaciona con los errores.
- **Corridas del benchmark:** ¿tabla aparte (`BenchmarkRun`, recomendado) o como versiones de la corrección?
- **`RubricTemplate` (biblioteca de rúbricas):** ¿se sigue usando ahora que la pauta se estructura sola?
- ~~**AWS:** cuenta y región para el bucket S3.~~ Resuelto el 26-sep: bucket privado en `us-east-2` (Ohio). Los exámenes quedan almacenados en EE.UU. (igual que al enviarlos a la API de Anthropic); mencionarlo en la memoria.
- ~~**Registro de ejecuciones al borrar una evaluación.**~~ Resuelto el 27-sep: se conserva (ver "Hecho").

## Fuera del código

- [x] **Pruebas corregidas por ayudantes:** llegaron AL (Pruebas 1 y 2) y EDO (Prueba 1) el 06-nov, con pautas, notas por pregunta y permiso de uso (ver "Datos nuevos"). Faltan Cálculo 1 y, si se puede, una muestra corregida a ciegas por una segunda persona (techo de acuerdo humano).
- [ ] **Informar al profesor guía** (la decisión es de Martín) el cambio de alcance: Solver redefinido como Agente de pauta, RAG a trabajo futuro, Router por asignatura en vez de por pregunta, y los alumnos sin acceso a la plataforma (11-oct).
- [ ] La entrega de prueba de la evaluación "p1" es un examen real sin anonimizar (también quedó en el bucket S3): reemplazarla por una anonimizada y borrar la original del bucket.

# Estado de la app ExamAI y to-do de desarrollo — PT2

## Plan de cambios vigente (26-sep-2026)

Sale de la revisión de arquitectura del 26-sep-2026 (ver en Notion: "Bitácora de decisiones de diseño" y "Arquitectura — del Hito 2 a la implementación"). **Esta sección manda sobre el resto del documento**, que queda como registro histórico.

### Hecho
- [x] **S1 — Eliminar OCR:** `/api/ocr` (Google Cloud Vision), dependencia `@google-cloud/vision`, variables `GOOGLE_*` de `.env.example`, columna `Submission.ocrTranscript` y el campo `textoExtraido` de `/api/records/batch`.
- [x] **S6 — Eliminar RAG:** modelo `CourseMaterial` (con `vectorIndexId`), `EvaluationTrace.ragReferencesUsed`, rutas `api/courses/[id]/materials` y la pestaña "Material RAG" del curso. RAG pasa a trabajo futuro (falta acordarlo con el profesor guía).
- [x] **S4 — Eliminar `grade-all`:** "Calificar con IA" en la consola de la evaluación llama a `/grade` una vez por entrega desde el cliente, con progreso ("Calificando 3/12...") y se detiene si se alcanza el límite de correcciones (HTTP 429). Se borró `api/evaluations/[id]/grade-all/route.ts` (~280 líneas que duplicaban `/grade`).
- [x] **S5 — `Model_studie/pipeline.py` solo con métricas:** se eliminó la copia en Python del corrector (prompts, Claude/Gemini/Ollama, `--comparar`); quedan `--generar-plantilla-humano` y `--validar-humano`.
- [x] **Login:** se sacó el recuadro "Cuentas de demostración" (rellenaba cuentas que ya no existen y mostraba la contraseña).
- [x] **P0.2 — Cookie de sesión firmada** (27-sep-2026): HMAC-SHA256 con `SESSION_SECRET` (Web Crypto, sirve también en `proxy.ts`), con vencimiento del lado del servidor y flag `secure` en producción. Las cookies antiguas sin firma se rechazan.
- [x] **P0.3 — `STAGE=dev` ignorado en producción** (`src/lib/stage.ts`).
- [x] **Nota = suma de los puntajes por pregunta, como define la pauta** (27-sep-2026): si la IA puntuó todas las preguntas, el total es la suma; si falta alguna, se usa el total holístico. `GradingVersion` guarda además `holisticTotalScore` y `totalSource` para medir la diferencia.
- Requiere correr `npx prisma db push` (borra la tabla `course_materials` y las columnas `ocr_transcript` y `rag_references_used`).

### Por sacar
- [ ] **S2 — Clasificación por keywords** (`detectExamType`, `detectExamTypeFromCriteria`, guías math/humanities/general, selector `aiExamType`) — se reemplaza por asignatura + tabla de ruteo.
- [ ] **S3 — Trazas por criterio** (`EvaluationTrace.gradingDetailId`, `GradingDetail.traces`, `GradingVersionDetail.chainOfThought`) — se eliminan como parte de P0.4.

### P0 — Seguridad, almacenamiento y trazabilidad
1. [ ] **Guardar las pruebas (PDF) y las pautas en un bucket S3 privado**, en vez de `public/uploads/`:
   - Bucket privado (sin acceso público), cifrado en reposo, en una región cercana.
   - Una capa de almacenamiento (`src/lib/storage.ts`) con dos implementaciones: S3 para producción y MinIO (compatible con S3, en `docker-compose.yml`) para desarrollo local.
   - Las pantallas piden el archivo a una ruta que verifica sesión y permisos, y esa ruta entrega una URL prefirmada de corta duración.
   - `studentImage.ts` lee el objeto desde el bucket para mandárselo a Claude.
   - Migrar los archivos que hoy están en `public/uploads/`.
2. [x] Firmar la cookie de sesión (ver "Hecho").
3. [x] Impedir que `STAGE=dev` quede activo en producción (ver "Hecho").
4. [ ] **Extender `EvaluationTrace` para que guarde cada ejecución** (decidido 26-sep-2026: tabla propia en Postgres, no Langfuse — los datos no salen del servidor y los resultados se consultan con SQL). Una fila por llamada a un LLM, **incluidas las que fallan**:
   - Campos nuevos: `status` (ok / error / json_invalido / timeout), `errorMessage`, `temperature`, `maxTokens`, `extendedThinking`, `routingPolicyId`, `systemPrompt` y `userPrompt` enviados (o referencia a la `GradingVersion`), `rawResponse`, `thinking`, `costUsd`, `assessmentId` y `submissionId` (para poder registrar fallas antes de que exista un `Grading`).
   - `gradingId` pasa a ser opcional de verdad y se agrega relación a `Submission`; se eliminan `gradingDetailId` y `GradingDetail.traces` (reemplaza S3 — trazas por criterio).
   - Registrar también la llamada del Agente de pauta (`pautaStructure.ts`), que hoy no deja traza.
   - Envolver cada llamada al LLM en un helper (`src/lib/llmRun.ts`) que escriba la fila en `finally`, para no depender de que cada ruta se acuerde.

5b. [x] **Re-ingresar una prueba a un alumno ya corregido** (27-sep-2026):
   - `/api/records/batch` ya no reemplaza en silencio: exige `replaceExisting` (error `EXISTING_SUBMISSION`). "Ingresar exámenes" avisa por fila y pide confirmación; "Nuevo escaneo" pregunta y reintenta.
   - Al reemplazar, la corrección vuelve a PENDING (sin nota visible) y la auditoría humana se archiva en la última `GradingVersion` (`audited*`); si la nota era manual sin IA, se crea una versión "humano".
   - Al recalificar con IA, se archiva la auditoría y se borra la nota final anterior, para que no tape el resultado nuevo.
   - Cada `GradingVersion` guarda `submissionFileUrlUsed`.
   - `/api/upload` y la subida de pauta usan nombres únicos: antes dos archivos con el mismo nombre se sobrescribían.
6b. [ ] Contraseñas por defecto `demo1234` para cuentas nuevas (matrícula manual, import CSV, admin): postergado a pedido.

### P1 — Router por asignatura
5. [ ] Schema: `RoutingPolicy`, `Assessment.subjectCategory` (+ quién la fijó); seed con Álgebra Lineal, Cálculo, EDO y General.
6. [ ] Agente de pauta clasifica la asignatura en la misma llamada.
7. [ ] Reescribir el Router para consultar `RoutingPolicy`.
8. [ ] Grader: guía desde la política y soporte de razonamiento extendido (ojo: `response.content[0]` deja de ser siempre texto).
9. [ ] Guías de corrección por asignatura.
10. [ ] Servicio único de corrección (`src/lib/gradingService.ts`) para la interfaz y el benchmark.
11. [ ] Centralizar modelos y precios en `src/lib/models.ts` y actualizarlos a los vigentes.
12. [ ] Interfaz: selector de asignatura y ruta elegida visible en la consola de auditoría.

### P2 — Benchmark (OE7)
13. [ ] Script de benchmark (entregas × configuraciones × repeticiones), guardando en una tabla aparte (`BenchmarkRun`, por confirmar).
14. [ ] Exportar a CSV e importar notas de ayudantes por pregunta.
15. [ ] Métricas: QWK, error medio, sesgo, desviación entre repeticiones; separación calibración/evaluación.
16. [ ] Calibración con ejemplos corregidos (few-shot) por política.

### P3 — Deuda
17. [ ] Opcional: migraciones versionadas de Prisma en vez de `db push`.

---

Revisión inicial hecha el 21-ago-2026 contra el código real en `SA/sa` (no contra README.md/PROJECT_STRUCTURE.md, que están desactualizados como ya advierte el CLAUDE.md del repo). Re-verificada el 21-sep-2026: varios ítems de deuda técnica listados abajo ya se resolvieron desde entonces — ver nota al pie de cada uno.

**Corrección 21-sep-2026 (segunda pasada, tras revisión más a fondo):** la revisión de arriba subestimó el Router — ya existe como módulo separado (`src/lib/router.ts`) desde el mismo commit `672ad56` del 21-ago, llamado explícitamente desde `grade/route.ts` y `grade-all/route.ts` antes de `gradeSubmission()`, y trazado como agente independiente (`EvaluationTrace` con `agentRole: "Router"`, separado del trace `"Grader"`). Ver el punto 2 corregido más abajo.

## Dónde estamos respecto a la Carta Gantt

Hoy (21-ago) la Carta Gantt dice que deberíamos estar terminando **Agente Grader** (04–25 ago) y arrancando **Agente Router** (18 ago–08 sep). El Grader está sólido y funcionando. El Router, tal como está diseñado en Hito 2 (selección dinámica de modelo LLM por agente/pregunta), **existe y está en ventana**: decide examType/modelo/temperature por evaluación completa, desacoplado del Grader y trazado aparte. Lo que no tiene es enrutamiento por pregunta individual dentro de un mismo examen — se evaluó esa extensión (21-sep-2026) y se descartó a propósito por ahora: routear por pregunta exigiría partir la corrección holística (una sola llamada a la API con pauta+examen completos) en N llamadas por pregunta, perdiendo el contexto compartido entre preguntas que hoy tiene el Grader al corregir. Se deja documentado como decisión de alcance, no como pendiente.

Ni Solver ni RAG (fases de agosto–septiembre) tienen ni siquiera un esqueleto en el código, así que en la práctica el desarrollo va concentrado casi enteramente en Ingesta/OCR + Grader, y todo lo posterior en la carta Gantt viene comprimido.

## Qué está hecho y funciona de verdad

- **Autenticación y roles** (STUDENT/PROFESSOR/ADMIN) con cookie de sesión y páginas protegidas por rol en el frontend.
- **Agente de Ingesta/OCR real**: `src/app/api/ocr/route.ts` llama a Google Cloud Vision (`documentTextDetection`) y aplica un post-proceso propio para separar respuestas manuscritas del resto del texto (metadatos, enunciados, ruido OCR) antes de mandarlo al grader. Esto es más que un OCR crudo — hay lógica pensada.
- **Agente Grader** (`src/lib/grader.ts`): detecta tipo de examen (math/humanities/general) por keywords, arma system prompt especializado, llama a Anthropic (Sonnet/Opus/Haiku seleccionables por evaluación), pide JSON estructurado por criterio con chain-of-thought, puntaje y feedback, clampa puntajes y convierte a nota chilena 1.0–7.0 con % de aprobación configurable.
- **Corrección individual y masiva** (`/grade` y `/grade-all`), esta última recorre todas las entregas pendientes de una evaluación secuencialmente.
- **Consola de auditoría HITL** (`dashboard/evaluaciones/[evaluationId]`): el profesor ve la corrección de la IA, puede editar puntajes por criterio, y cambiar el estado a `HUMAN_AUDITED` o `PUBLISHED`. El estudiante solo ve su resultado (`student/evaluacion/[id]`) cuando el estado es `PUBLISHED` — el gate está bien implementado.
- **Versionado de correcciones** (`GradingVersion`/`GradingVersionDetail`): cada corrección con IA queda guardada como snapshot inmutable (modelo, prompt, temperatura, tokens, tiempo), y hay endpoint (`/submissions/[id]/versions`) y UI para ver el historial — permite recorregir con otro modelo sin perder la corrida anterior.
- **Trazabilidad parcial**: `EvaluationTrace` **sí se está escribiendo** desde `grade/route.ts` y `grade-all/route.ts` — un trace por corrección con `agentRole: "Router"` (reasoning de la decisión de examType/modelo/temperature) y otro con `agentRole: "Grader"` (chain-of-thought, modelo, tokens y tiempo). Esto resuelve la duda que tenía la memoria y corrige la subestimación de la revisión anterior de este mismo documento. Sigue faltando el trace de `agentRole: "Solver"` (ese agente no existe todavía) y el campo `ragReferencesUsed` nunca se llena (RAG no existe).
- **Rúbricas y plantillas**: CRUD de `RubricCriteria` por evaluación y biblioteca de `RubricTemplate` reutilizables entre evaluaciones.
- **Límites de uso de IA por profesor** (`correctionLimit.ts`): tope de correcciones y de tokens por corrección, configurable desde el panel de admin.
- **Dashboard de administración**: gestión de usuarios/profesores, y un dashboard de consumo (`ConsumptionCharts.tsx`) que grafica tokens y costo estimado en USD por profesor/curso a partir de `GradingVersion`.
- **Carga masiva de entregas** (`/api/records/batch`): permite subir varias entregas con texto ya extraído y auto-crea el alumno si no existe.
- **Modelo de datos completo**: el schema de Prisma ya refleja las 5 capas del diseño de Hito 2 (académico, evaluación/RAG, ingesta/corrección, biblioteca de rúbricas, trazabilidad), aunque dos de esos módulos (RAG y trazabilidad multi-agente) están vacíos de lógica real.

## To-do por objetivo específico

### OE4 — Agentes (Ingesta/OCR ✅, Solver ❌, Grader ✅, Router ✅ a nivel de examen)

1. **Diseñar e implementar el Agente Solver** — hoy el Grader compara directo contra `referenceAnswer` cargado a mano en la rúbrica; no hay un paso separado que genere una pauta de solución. Definir si el Solver corre antes del Grader por evaluación (una vez) o por submission, y qué modelo usa. `Model_studie/pipeline.py` es un buen punto de partida para prototipar esto fuera de la app antes de integrarlo.
2. ~~**Implementar el Agente Router real**~~ — **RESUELTO, corregido 21-sep-2026 (revisión anterior lo subestimó):** `src/lib/router.ts` es un módulo separado desde el 21-ago, llamado explícitamente por `grade/route.ts` y `grade-all/route.ts` antes de `gradeSubmission()`. Decide `examType`/modelo/temperature por evaluación completa (auto-detección o override explícito del profesor) y devuelve un `reasoning` propio. **Decisión de alcance tomada (21-sep-2026):** se descarta el enrutamiento por pregunta individual (una llamada por pregunta) — exigiría partir la corrección holística en N llamadas, perdiendo el contexto compartido entre preguntas. En su lugar (21-sep-2026, implementado) se mejoró la calidad de la decisión sin tocar la arquitectura de una sola llamada: `detectExamTypeFromCriteria()` en `router.ts` clasifica cada pregunta de la pauta ya extraída (`RubricCriteria`, vía `pautaStructure.ts`) por separado y agrega el resultado — mucho más preciso que adivinar por el título del curso — y detecta exámenes "mixtos" (proporción significativa de preguntas de más de un tipo, umbral 25%). Cuando el examen es mixto, `gradeSubmission()` en `grader.ts` combina las guías de math y humanities en el mismo system prompt (sigue siendo una sola llamada a la API), en vez de forzar un solo modo de corrección para todo el examen. Si la evaluación todavía no tiene `RubricCriteria` extraídos, el Router cae de vuelta al detector por título/descripción/curso de siempre (comportamiento sin cambios). El Router queda formalmente a nivel de examen completo; esto es lo que se documenta en la memoria como el diseño final.
3. ~~Una vez exista Router, extender `EvaluationTrace` para que registre `agentRole: "Solver"` y `agentRole: "Router"`, no solo `"Grader"`~~ — **`agentRole: "Router"` ya se registra** (ver `grade/route.ts` y `grade-all/route.ts`, un `EvaluationTrace` por corrección con el `reasoning` del Router). Solo falta el trace de `"Solver"` una vez ese agente exista (punto 1).

### OE5 — RAG y base de datos vectorial (❌ no iniciado)

4. **Punto crítico de coherencia memoria/código, con impacto de cara al usuario**: la pestaña "Materiales" del curso (`dashboard/cursos/[courseId]`) ya dice textualmente *"Los materiales RAG permiten a la IA acceder a apuntes y bibliografía del curso al calificar"* — pero el archivo subido solo se guarda (`CourseMaterial.fileUrl`) y **nunca se lee ni se pasa al Grader** (`GradingContext` no incluye materiales de curso en absoluto). Hoy esa promesa en la UI es falsa. Corregirla (quitar la mención a RAG del copy) o implementarla es urgente antes de mostrarle esto a nadie fuera del equipo.
5. Elegir stack de embeddings + base vectorial (pgvector sobre el mismo Postgres es probablemente lo más simple dado que ya usan Docker Compose + Prisma, vs. sumar un servicio externo tipo Pinecone/Weaviate).
6. Pipeline de ingesta de `CourseMaterial`: extracción de texto (reusar lógica de OCR si el material es imagen/PDF escaneado, o parseo directo si es texto), chunking, embedding, y llenado real de `vectorIndexId`.
7. Integrar la recuperación semántica al prompt del Grader (y del futuro Solver) y empezar a llenar `EvaluationTrace.ragReferencesUsed` con las referencias efectivamente usadas — hoy ese campo existe en el schema pero nunca se escribe.

### OE6 — Frontend / consola de auditoría (🟡 parcial)

8. La consola HITL de aceptar/editar/rechazar/publicar ya funciona bien. Lo que falta para llamarlo "completo" según el diseño de Hito 2 es sobre todo lo que depende de OE4/OE5 (ver el historial de traces por agente cuando existan Solver/Router, y las referencias RAG usadas en el feedback).
9. Revisar UX de corrección masiva: `/grade-all` corre las evaluaciones **secuencialmente dentro de una sola request HTTP** — con un curso grande esto puede acercarse a timeouts de servidor/proxy. Vale la pena decidir si conviene una cola de trabajos real (mencionada en la arquitectura de Hito 2 como parte de la capa Backend) antes de probarlo con un curso completo.

### OE7 — Validación con Kappa de Cohen y F1-Score (❌ no iniciado)

10. No hay ningún cálculo de Kappa de Cohen ni F1-Score en el código ni en `pipeline.py` todavía — es trabajo completamente nuevo, previsto recién para la ventana 01–20 oct del Gantt, así que no está atrasado, pero conviene dejarlo anotado: se va a necesitar un dataset de notas humanas vs. IA sobre las mismas entregas para calcularlo, que es exactamente para lo que sirven los datos de `SA/pruebas/` (o el set anonimizado que va a mandar Raimundo) — ver la nota de privacidad, no se puede avanzar en esto con los 8 escaneos originales sin anonimizar.
11. ~~Cuando llegue esa fase, construir el harness de comparación~~ — **Harness dejado listo, 21-sep-2026 (sigue bloqueado en el dataset real):** se agregó a `Model_studie/pipeline.py` el modo `--validar-humano <ruta.csv>` (calcula Kappa de Cohen y F1-Score, ambos implementados a mano sin agregar scikit-learn como dependencia) más `--generar-plantilla-humano` (genera un CSV de ejemplo con las columnas exactas esperadas — `submission_id, curso, criterio_id, puntaje_humano, puntaje_ia, puntaje_maximo` — para poder mandárselo a Raimundo sin tener que explicarle el formato a mano). El cálculo se hace tanto a nivel de entrega completa (filas `criterio_id = "TOTAL"`) como por criterio individual, por separado. Las notas continuas se binarizan a aprobado/reprobado (umbral configurable, default 60%) porque Kappa/F1 clásicos están definidos sobre clases discretas. Probado con la plantilla de ejemplo (`python pipeline.py --validar-humano dataset_humano/plantilla_notas_humano_vs_ia.csv` → corre y da métricas correctas) y con una ruta inexistente (da un mensaje claro en vez de un stacktrace). Sigue sin poder calcularse ninguna métrica *real* — falta el dataset anonimizado de Raimundo. **Actualización 21-sep-2026 (mismo día, más tarde):** `Model_studie/` se movió de carpeta hermana sin versionar a `sa/Model_studie/`, dentro de este repo — así `pipeline.py` y el harness quedan bajo control de versiones. `dataset_humano/` se agregó a `.gitignore` (todo el contenido salvo la plantilla de ejemplo), para que aunque el dataset real que mande Raimundo sea "anonimizado", nunca termine subido a GitHub por accidente.

## Deuda técnica y riesgos que conviene resolver pronto (no estaban en la memoria pero importan)

12. ~~**Seguridad — falta de autenticación en rutas core de la API**~~ — **RESUELTO (verificado 21-sep-2026):** `getSession()` ya se llama en `/api/evaluations/[id]/grade`, `/api/evaluations/[id]/grade-all`, `/api/evaluations/[id]/rubric`, `/api/courses` y el resto de rutas listadas acá; todas bloquean sin sesión o con rol STUDENT donde corresponde. No hay evidencia en el código actual de rutas core sin chequeo — este ítem quedó desactualizado, se deja tachado como registro histórico.
13. ~~**Password en texto plano**~~ — **RESUELTO (21-sep-2026):** nuevo `src/lib/password.ts` con hashing scrypt (módulo nativo `crypto` de Node, sin dependencia nueva — se evitó a propósito bcrypt/bcryptjs para no arriesgar otro problema de instalación como el de hoy). Formato de almacenamiento: `"scrypt:<saltHex>:<hashHex>"`. Se actualizaron los 4 puntos donde se creaba/actualizaba `User.password`: alta de usuario y cambio de contraseña desde el panel admin (`api/admin/users/route.ts`, `api/admin/users/[id]/route.ts`), alta de alumno por inscripción manual y por CSV masivo (`api/courses/[id]/enrollments/route.ts`, `.../import/route.ts`), y el seed (`prisma/seed.mjs`). El `@default("demo1234")` en texto plano se sacó del schema — `password` quedó obligatorio para que TypeScript avise si algún `user.create` nuevo se olvida de hashear. Las cuentas creadas antes de este cambio (incluida la del ADMIN real) siguen con su contraseña vieja en texto plano en la base de datos — `api/auth/login/route.ts` detecta el formato y, si el login es exitoso, la migra a hash en ese mismo momento (lazy migration): no hizo falta tocar la base de datos a mano ni conocer la contraseña de nadie. Verificado con `npm run build` (exit 0) y `npm run lint` (0 errores, 0 warnings) tras `prisma db push`.
14. **`openclaw.ts` eliminado (09-sep-2026)**: era código muerto (no lo importaba ningún endpoint; `grader.ts` era el único camino real). Se decidió sacarlo del repo — también se limpiaron las referencias en README.md, `docs/grading-conventions-skill/SKILL.md` y las variables `OPENCLAW_*` de `.env`/`.env.example`. El capítulo de Metodología puede describir "el" agente Grader sin ambigüedad.
15. ~~**README.md y PROJECT_STRUCTURE.md desactualizados**~~ — **RESUELTO (21-sep-2026):** ambos reescritos contra el código real (no contra la versión anterior de estos mismos archivos). README.md ahora describe auth+roles, Router, Grader holístico, auditoría/versionado, panel de admin y el estado real del roadmap (Solver/RAG pendientes, Kappa/F1 en construcción, cookie de sesión sin firmar como deuda técnica), en vez del scaffold inicial pre-auth que describía antes. PROJECT_STRUCTURE.md refleja el árbol real de `src/app`/`src/lib`/`prisma` (rutas de dashboard/admin/student, todas las rutas API, y qué hace cada archivo de `lib/`, con referencia a CLAUDE.md para el detalle técnico) en vez de la estructura vieja pre-refactor.
16. ~~**Copy falso de "RAG" en Materiales**~~ — **RESUELTO:** la pestaña Materiales (`dashboard/cursos/[courseId]/page.tsx`) ya dice honestamente "RAG: pendiente de implementar — todavía no se usa en la corrección con IA", en vez de prometer algo que no hace.
17. **`package.json` sin `@anthropic-ai/sdk` ni `recharts` como dependencias (encontrado y corregido 21-sep-2026)**: ambos paquetes seguían importados en `grader.ts` y en los gráficos de Analítica/Admin, pero habían quedado fuera de `dependencies` (probablemente al sacar `pdf-parse`/código muerto). No se notaba porque `node_modules` ya los tenía instalados de antes — un `npm install` limpio o un clone nuevo del repo habría roto el build. Ya restaurados y verificados con `npm run build` completo (exit 0).
18. **`npm run lint` con 5 errores reales (corregidos 21-sep-2026)**: dos `setState` síncronos dentro de un `useEffect` en `admin/usuarios/page.tsx` y `auditar/[submissionId]/page.tsx` (regla `react-hooks/set-state-in-effect` — se difirió la invocación a un microtask, patrón estándar de React para fetch-on-mount, sin cambiar comportamiento observable), una función `loadCourses` referenciada antes de su declaración en `cursos/page.tsx` (se reordenó), y dos comillas sin escapar en JSX de `auditar/[submissionId]/page.tsx` (`&quot;`). `npm run lint` queda en 0 errores, solo 9 warnings de estilo preexistentes (variables sin usar, `<img>` en vez de `<Image />`).
19. **Sin commits desde el 21-ago-2026 (`672ad56`)**: todo el trabajo de agosto-septiembre (sacar OCR, Router/Grader, pauta→rúbrica automática, desglose por pregunta, prompt caching, `STAGE=dev`, ADMIN actuando como profesor/alumno, base de datos limpia, `studentIdentity.ts`/RUT real, y los fixes de este mismo ítem) vivía sin commitear — riesgo real de pérdida. Commiteado el 21-sep-2026.

## Sugerencia de orden de ataque (dado tus ~4-5 h/semana)

Actualizado 21-sep-2026 (cuarta pasada) — con los ítems 2, 11, 12, 13, 15 y 16 ya resueltos, lo único que queda sin ni un esqueleto en el código son **Solver y RAG (OE4/OE5)** — ahí conviene concentrar las próximas semanas. El harness de Kappa/F1 (OE7, ítem 11) ya está listo del lado del código (`pipeline.py --validar-humano` / `--generar-plantilla-humano`) pero sigue 100% bloqueado en que llegue el dataset anonimizado de Raimundo — no hay más trabajo de desarrollo posible ahí hasta entonces, solo esperar/hacer seguimiento del dataset. README.md/PROJECT_STRUCTURE.md (ítem 15) ya quedaron al día.

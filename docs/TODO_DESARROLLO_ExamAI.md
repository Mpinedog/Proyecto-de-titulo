# Estado de la app ExamAI y to-do de desarrollo — PT2

Revisión inicial hecha el 21-ago-2026 contra el código real en `SA/sa` (no contra README.md/PROJECT_STRUCTURE.md, que están desactualizados como ya advierte el CLAUDE.md del repo). Re-verificada el 21-sep-2026: varios ítems de deuda técnica listados abajo ya se resolvieron desde entonces — ver nota al pie de cada uno.

## Dónde estamos respecto a la Carta Gantt

Hoy (21-ago) la Carta Gantt dice que deberíamos estar terminando **Agente Grader** (04–25 ago) y arrancando **Agente Router** (18 ago–08 sep). El Grader está sólido y funcionando. El Router, tal como está diseñado en Hito 2 (selección dinámica de modelo LLM por agente/pregunta), **no existe todavía** — sigue sin haber nada que arrancar esta semana salvo empezar el diseño. Si el objetivo es no atrasarse más, el Router es lo primero que hay que abrir.

Ni Solver ni RAG (fases de agosto–septiembre) tienen ni siquiera un esqueleto en el código, así que en la práctica el desarrollo va concentrado casi enteramente en Ingesta/OCR + Grader, y todo lo posterior en la carta Gantt viene comprimido.

## Qué está hecho y funciona de verdad

- **Autenticación y roles** (STUDENT/PROFESSOR/ADMIN) con cookie de sesión y páginas protegidas por rol en el frontend.
- **Agente de Ingesta/OCR real**: `src/app/api/ocr/route.ts` llama a Google Cloud Vision (`documentTextDetection`) y aplica un post-proceso propio para separar respuestas manuscritas del resto del texto (metadatos, enunciados, ruido OCR) antes de mandarlo al grader. Esto es más que un OCR crudo — hay lógica pensada.
- **Agente Grader** (`src/lib/grader.ts`): detecta tipo de examen (math/humanities/general) por keywords, arma system prompt especializado, llama a Anthropic (Sonnet/Opus/Haiku seleccionables por evaluación), pide JSON estructurado por criterio con chain-of-thought, puntaje y feedback, clampa puntajes y convierte a nota chilena 1.0–7.0 con % de aprobación configurable.
- **Corrección individual y masiva** (`/grade` y `/grade-all`), esta última recorre todas las entregas pendientes de una evaluación secuencialmente.
- **Consola de auditoría HITL** (`dashboard/evaluaciones/[evaluationId]`): el profesor ve la corrección de la IA, puede editar puntajes por criterio, y cambiar el estado a `HUMAN_AUDITED` o `PUBLISHED`. El estudiante solo ve su resultado (`student/evaluacion/[id]`) cuando el estado es `PUBLISHED` — el gate está bien implementado.
- **Versionado de correcciones** (`GradingVersion`/`GradingVersionDetail`): cada corrección con IA queda guardada como snapshot inmutable (modelo, prompt, temperatura, tokens, tiempo), y hay endpoint (`/submissions/[id]/versions`) y UI para ver el historial — permite recorregir con otro modelo sin perder la corrida anterior.
- **Trazabilidad parcial**: `EvaluationTrace` **sí se está escribiendo** desde `grade/route.ts` y `grade-all/route.ts` (uno por criterio, `agentRole: "Grader"`, con chain-of-thought, modelo, tokens y tiempo). Esto resuelve la duda que tenía la memoria — pero el único agente que traza es el Grader; no hay traces de Ingesta, Solver ni Router porque esos agentes no existen, y el campo `ragReferencesUsed` nunca se llena.
- **Rúbricas y plantillas**: CRUD de `RubricCriteria` por evaluación y biblioteca de `RubricTemplate` reutilizables entre evaluaciones.
- **Límites de uso de IA por profesor** (`correctionLimit.ts`): tope de correcciones y de tokens por corrección, configurable desde el panel de admin.
- **Dashboard de administración**: gestión de usuarios/profesores, y un dashboard de consumo (`ConsumptionCharts.tsx`) que grafica tokens y costo estimado en USD por profesor/curso a partir de `GradingVersion`.
- **Carga masiva de entregas** (`/api/records/batch`): permite subir varias entregas con texto ya extraído y auto-crea el alumno si no existe.
- **Modelo de datos completo**: el schema de Prisma ya refleja las 5 capas del diseño de Hito 2 (académico, evaluación/RAG, ingesta/corrección, biblioteca de rúbricas, trazabilidad), aunque dos de esos módulos (RAG y trazabilidad multi-agente) están vacíos de lógica real.

## To-do por objetivo específico

### OE4 — Agentes (Ingesta/OCR ✅, Solver ❌, Grader ✅, Router ❌)

1. **Diseñar e implementar el Agente Solver** — hoy el Grader compara directo contra `referenceAnswer` cargado a mano en la rúbrica; no hay un paso separado que genere una pauta de solución. Definir si el Solver corre antes del Grader por evaluación (una vez) o por submission, y qué modelo usa. `Model_studie/pipeline.py` es un buen punto de partida para prototipar esto fuera de la app antes de integrarlo.
2. **Implementar el Agente Router real** — hoy "Router" es solo `detectExamType()` (match de keywords sobre el examen completo) dentro del propio Grader, no un agente separado ni con enrutamiento por pregunta individual. Decidir el alcance real para la memoria: ¿enrutar por tipo de pregunta a distintos modelos (p. ej. Haiku para preguntas triviales, Opus para las complejas), o mantener el enrutamiento a nivel de examen completo pero como componente explícito y desacoplado del Grader? Cualquiera de las dos es defendible, pero hay que decidirlo pronto porque el Gantt ya lo tiene en ventana (18 ago–08 sep).
3. Una vez exista Router, extender `EvaluationTrace` para que registre `agentRole: "Solver"` y `agentRole: "Router"`, no solo `"Grader"` — si no, OE7/trazabilidad queda coja en la memoria.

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
11. Cuando llegue esa fase, construir el harness de comparación (posiblemente extendiendo `Model_studie/pipeline.py`, que ya tiene modo `--comparar`) para correr IA vs. profesor humano sobre el mismo set y sacar ambas métricas.

## Deuda técnica y riesgos que conviene resolver pronto (no estaban en la memoria pero importan)

12. ~~**Seguridad — falta de autenticación en rutas core de la API**~~ — **RESUELTO (verificado 21-sep-2026):** `getSession()` ya se llama en `/api/evaluations/[id]/grade`, `/api/evaluations/[id]/grade-all`, `/api/evaluations/[id]/rubric`, `/api/courses` y el resto de rutas listadas acá; todas bloquean sin sesión o con rol STUDENT donde corresponde. No hay evidencia en el código actual de rutas core sin chequeo — este ítem quedó desactualizado, se deja tachado como registro histórico.
13. **Password en texto plano**: `User.password` se compara directo (`user.password !== password`) sin hashing, con default `"demo1234"`. Ya estaba anotado en la memoria — sigue pendiente (21-sep-2026: confirmado, sin cambios).
14. **`openclaw.ts` eliminado (09-sep-2026)**: era código muerto (no lo importaba ningún endpoint; `grader.ts` era el único camino real). Se decidió sacarlo del repo — también se limpiaron las referencias en README.md, `docs/grading-conventions-skill/SKILL.md` y las variables `OPENCLAW_*` de `.env`/`.env.example`. El capítulo de Metodología puede describir "el" agente Grader sin ambigüedad.
15. **README.md y PROJECT_STRUCTURE.md desactualizados**: siguen marcando cosas como pendientes que ya están hechas (auth). Se sacó del README la sección de OpenCLAW (09-sep-2026); queda pendiente el resto de la actualización antes de que alguien nuevo (¿Raimundo?) los use como referencia.
16. ~~**Copy falso de "RAG" en Materiales**~~ — **RESUELTO:** la pestaña Materiales (`dashboard/cursos/[courseId]/page.tsx`) ya dice honestamente "RAG: pendiente de implementar — todavía no se usa en la corrección con IA", en vez de prometer algo que no hace.
17. **`package.json` sin `@anthropic-ai/sdk` ni `recharts` como dependencias (encontrado y corregido 21-sep-2026)**: ambos paquetes seguían importados en `grader.ts` y en los gráficos de Analítica/Admin, pero habían quedado fuera de `dependencies` (probablemente al sacar `pdf-parse`/código muerto). No se notaba porque `node_modules` ya los tenía instalados de antes — un `npm install` limpio o un clone nuevo del repo habría roto el build. Ya restaurados y verificados con `npm run build` completo (exit 0).
18. **`npm run lint` con 5 errores reales (corregidos 21-sep-2026)**: dos `setState` síncronos dentro de un `useEffect` en `admin/usuarios/page.tsx` y `auditar/[submissionId]/page.tsx` (regla `react-hooks/set-state-in-effect` — se difirió la invocación a un microtask, patrón estándar de React para fetch-on-mount, sin cambiar comportamiento observable), una función `loadCourses` referenciada antes de su declaración en `cursos/page.tsx` (se reordenó), y dos comillas sin escapar en JSX de `auditar/[submissionId]/page.tsx` (`&quot;`). `npm run lint` queda en 0 errores, solo 9 warnings de estilo preexistentes (variables sin usar, `<img>` en vez de `<Image />`).
19. **Sin commits desde el 21-ago-2026 (`672ad56`)**: todo el trabajo de agosto-septiembre (sacar OCR, Router/Grader, pauta→rúbrica automática, desglose por pregunta, prompt caching, `STAGE=dev`, ADMIN actuando como profesor/alumno, base de datos limpia, `studentIdentity.ts`/RUT real, y los fixes de este mismo ítem) vivía sin commitear — riesgo real de pérdida. Commiteado el 21-sep-2026.

## Sugerencia de orden de ataque (dado tus ~4-5 h/semana)

Actualizado 21-sep-2026 — los ítems 12 y 16 de la sección anterior ya se resolvieron desde la revisión de agosto, así que el orden con mejor retorno inmediato ahora es: (1) diseñar el Router como agente desacoplado (aunque sea la versión simple, por tipo de examen completo) — el Gantt ya lo tiene vencido desde el 08-sep; (2) password con hashing real antes de cualquier demo con datos reales de alumnos (ítem 13, sigue pendiente); (3) Solver y RAG completos, que tienen más margen en la carta Gantt; (4) empezar a preparar el harness de Kappa/F1 (OE7) en paralelo, dado que su ventana (01–20 oct) ya está cerca.

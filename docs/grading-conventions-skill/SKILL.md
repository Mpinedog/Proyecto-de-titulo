---
name: grading-conventions
description: Contrato exacto de prompts y JSON que usa el motor de calificación IA de ExamAI (router.ts, grader.ts, pautaStructure.ts, models.ts). Usar esta convención al implementar o modificar cualquier agente que hable con un LLM (Agente de pauta, Router, Grader) para que el sistema completo se mantenga consistente y comparable en el benchmark.
---

# Convenciones de grading — Mateo (antes ExamAI)

Esta skill documenta el contrato que sigue hoy el flujo de corrección: `src/lib/gradingService.ts` (servicio único: preparar → enrutar → corregir → guardar), `src/lib/router.ts` (Agente Router), `src/lib/grader.ts` (Agente Grader), `src/lib/pautaStructure.ts` (Agente de pauta) y `src/lib/models.ts` (catálogo de modelos). Cualquier agente nuevo que hable con un LLM debería respetar este mismo contrato salvo razón explícita para divergir — y si diverge, esta skill debe actualizarse.

## 1. Router por asignatura (27-sep-2026)

El "multimodelo" del proyecto: cada **asignatura** tiene su agente corrector (modelo + razonamiento extendido + esfuerzo + temperatura + guía de corrección), definido en la tabla de ruteo `RoutingPolicy` (una fila por asignatura). `routeAssessment()` (`src/lib/router.ts`) es código, sin LLM:

1. Toma la política de `Assessment.subjectCategory`; si no hay asignatura o no está en la tabla, usa la política `"general"`.
2. `Assessment.aiModel` y `Assessment.aiTemperature` (Config IA), si no son null, ganan sobre la política. null = "según la asignatura".
3. Devuelve la decisión (`RoutingDecision`) con un `reasoning` en español que se guarda en el registro (`EvaluationTrace` con `agentRole: "Router"`, enlazado a la `GradingVersion`).

Enruta por **evaluación**, no por pregunta (la corrección es una sola llamada con la pauta y el examen completos).

**De dónde sale la asignatura:** la propone el Agente de pauta al leer la pauta (§11, `subjectCategorySource: "ia"`, con su justificación en `subjectCategoryReason`) y el profesor la puede fijar en Config IA (`"profesor"`); una fijada por el profesor no se sobrescribe al volver a subir la pauta.

**Tabla de ruteo:** las políticas por defecto (`algebra_lineal`, `calculo`, `edo`, `general`) están en `src/lib/routingPolicies.ts` y se crean solas en la base la primera vez que se consultan (`getRoutingPolicies()`), sin sobrescribir nunca una fila existente. Todas parten con `claude-sonnet-4-6`, sin razonamiento extendido, temperatura 0.1 (0.2 en General) — el mismo punto de partida que las correcciones anteriores. El benchmark contra notas de ayudantes (P2) las ajusta (`source: "benchmark"`).

Reemplaza la clasificación anterior por keywords (`detectExamType`, `"math" | "humanities" | "general"`, eliminada el 27-sep-2026). Las versiones anteriores conservan su tipo en `GradingVersion.examType`.

## 2. System prompt

Base compartida: *"Eres un corrector de pruebas universitarias experto..."* (escala chilena 1.0–7.0) + la **guía de corrección de la asignatura** (`RoutingPolicy.guidance`). Todas las guías comparten las reglas comunes de `COMMON_RULES` (seguir la distribución de puntaje de la pauta, arrastre de error, error conceptual vs. de cálculo, procedimientos alternativos válidos, en blanco/ilegible = 0) y agregan reglas propias del ramo (p. ej. Álgebra Lineal: dimensiones y orden de productos, casos de sistemas con parámetros; EDO: método según tipo de ecuación, resonancia, condiciones iniciales).

Si el profesor define `Assessment.aiSystemPrompt`, **reemplaza** el system prompt completo, incluida la guía.

## 3. User prompt — estructura fija (holística desde 30-ago-2026)

```
EVALUACIÓN: <título>
CURSO: <curso>
ASIGNATURA: <etiqueta de la política, p. ej. "Álgebra Lineal">
DESCRIPCIÓN: <descripción>
PUNTAJE MÁXIMO TOTAL: <maxTotalScore de la evaluación>

=== PAUTA DE CORRECCIÓN ===
<nota: no va texto acá — la pauta viene adjunta al mensaje como imagen o PDF, ver §10>

=== RESPUESTA DEL ESTUDIANTE ===
<nota: tampoco va texto acá — ver §10, la respuesta llega adjunta al mensaje>

=== INSTRUCCIONES ===
<instrucciones fijas de análisis + formato de salida>

[=== INSTRUCCIONES ADICIONALES ===]
<aiConfig.extraContext, solo si está configurado>
```

**Ya no hay una lista de criterios tipeada en el prompt como fuente de corrección** (el `RubricItem[]`/"CRITERIO 1: ID: ... Nombre: ..." de antes del 30-ago-2026 se eliminó). La pauta de corrección — con las preguntas, respuestas esperadas y puntajes — vive únicamente en el archivo adjunto (`Assessment.rubricFileUrl`); Claude la lee directo, igual que lee la respuesta del estudiante. Si necesitas construir un agente nuevo que replique este contrato, no reintroduzcas una lista de criterios en el texto del prompt para decidir CÓMO corregir — adjunta la pauta como bloque `image`/`document` en su lugar.

**09-sep-2026 — desglose por pregunta (opcional, no cambia lo anterior):** si `GradingContext.criteria` viene con datos (lista canónica de `{id, name, maxScore}`, generada al subir la pauta — ver §11), el prompt agrega dos secciones más: un bloque `=== PREGUNTAS DE LA PAUTA ===` con esos códigos + puntaje máximo (para que la IA use exactamente esos nombres, no otros), y una instrucción extra pidiendo el puntaje obtenido en cada una. Si `criteria` viene vacío (evaluación sin estructura extraída, o extracción fallida), el prompt es idéntico al de antes — sin estas dos secciones.

## 4. Contrato de respuesta (JSON obligatorio) — un solo puntaje

El modelo debe responder **únicamente** con este JSON (puede venir envuelto en \`\`\`json ... \`\`\`):

```json
{
  "puntaje_total": 0,
  "razonamiento": "<análisis pregunta por pregunta, paso a paso, contra la pauta>",
  "retroalimentacion_general": "<comentario global>",
  "confianza": 0.0
}
```

Reglas de mapeo:
- `puntaje_total` se clampa siempre a `[0, maxTotalScore de la evaluación]` — nunca confiar en que el modelo respetó el máximo. Desde el 27-sep-2026 solo es la fuente de la nota cuando no hay desglose completo por pregunta (ver §10, "la nota es la suma por pregunta"); siempre se guarda en `GradingVersion.holisticTotalScore`.
- `razonamiento` es el chain-of-thought de **toda la corrección** (ya no uno por criterio) — mapea a `GradingResult.chainOfThought` y se guarda en `EvaluationTrace.chainOfThought` de la ejecución del Grader (registro de ejecuciones, `src/lib/llmRun.ts`, enlazado a la `Grading` y a la `GradingVersion`).
- Si la ruta usó razonamiento extendido, el resumen que devuelve el modelo (bloques `thinking`) se guarda aparte en `EvaluationTrace.thinking`; no forma parte del JSON.
- `confianza` se clampa a `[0, 1]`; default `0.8` si el modelo no la entrega. Es autodeclarada por el modelo (no calibrada): desde el 27-sep-2026 no se muestra en la interfaz, solo se guarda (`Grading.confidenceScore`) para analizar en el benchmark si se relaciona con los errores.

**09-sep-2026 — `puntajes_por_pregunta` (solo si `GradingContext.criteria` no venía vacío, ver §3):**
```json
{
  "puntaje_total": 0,
  "razonamiento": "...",
  "retroalimentacion_general": "...",
  "confianza": 0.0,
  "puntajes_por_pregunta": [
    { "nombre": "<código exacto, igual al que se le pasó en el prompt>", "puntaje": 0, "comentario": "<feedback breve de esa pregunta>" }
  ]
}
```
`gradeSubmission()` mapea cada `nombre` contra `ctx.criteria` por texto exacto (case-insensitive, trim) para obtener el `criteriaId` real — si un nombre no calza con ningún criterio conocido, esa entrada se descarta en silencio (no rompe la corrección; no debería pasar porque se le pide a la IA que use los códigos tal cual, pero un LLM puede desviarse). El resultado queda en `GradingResult.questionScores: Array<{criteriaId, score, comment}>`, informativo — es un desglose adicional que hoy alimenta `GradingDetail`/`GradingVersionDetail` (para la tabla de resultados y Excel), no reemplaza `puntaje_total` como fuente de la nota. Si no hay `criteria`, `questionScores` viene vacío y no se pide este campo en el prompt.

**Contrato anterior (por criterio, hasta el 29-ago-2026)** — ya no lo genera `gradeSubmission()`, pero sigue siendo el que hay guardado en `GradingDetail`/`GradingVersionDetail` para entregas calificadas antes del cambio; la UI (consola de auditoría, modal "Ver", historial de versiones) sigue sabiendo mostrarlo cuando existe:
```json
{ "criterios": [{ "id": "<ID>", "razonamiento": "...", "puntaje": 0, "feedback": "..." }], "retroalimentacion_general": "...", "confianza": 0.0 }
```

## 5. Parseo de la respuesta

Extraer el bloque JSON con fallback en cascada: primero \`\`\`json ... \`\`\`, luego \`\`\` ... \`\`\` genérico, si no hay ninguno usar el texto crudo completo. Envolver `JSON.parse` en try/catch y, si falla, lanzar un error que incluya un fragmento del texto crudo recibido (no fallar en silencio ni devolver un resultado vacío).

**04-dic-2026 — lectura pura y un reintento.** La lectura vive en `readGraderResponse()` (`grader.ts`, función pura con tests): falla como `json_invalido` si no es JSON o no es un objeto, y como `sin_resultado` si la pauta tiene preguntas y la IA no puntuó ninguna; el mensaje distingue si faltó la clave `puntajes_por_pregunta` o si ningún nombre calzó. En los dos casos `gradeSubmission()` reintenta **una vez** (`GRADER_MAX_ATTEMPTS = 2`) con el mismo mensaje más un recordatorio al final (`GRADER_RETRY_NOTE`, después del cierre, para no tocar el prefijo cacheado). Cada intento es una fila de `EvaluationTrace`; la del intento reintentado lleva el prefijo `Reintentada: ` (`RETRIED_TRACE_PREFIX` en `gradingHealth.ts`) y el monitor la informa sin contarla como falla. Los tokens de la `GradingVersion` suman los intentos. Origen: en el examen de Organización Industrial (03-dic-2026) Gemini 3.6 Flash devolvió el total y el desglose solo como texto en `razonamiento`, y el alumno quedó sin nota en el lote.

**04-dic-2026 — orden de las preguntas.** `RubricCriteria` no guarda la posición en la pauta y Postgres no garantiza orden: la lista «PREGUNTAS DE LA PAUTA» del prompt llegaba revuelta. `gradingService.ts` y las rutas que devuelven las preguntas las ordenan con `sortCriteria()` (`criteriaOrder.ts`): números como números (Pregunta 2 antes que 10) y prefijos romanos por su valor (Parte I, II.A, III.B).

## 6. Nota final

`totalScore / maxScore * 100` → `percentageToGrade(porcentaje, passingPercentage)` (`src/lib/grading.ts`, **escala chilena de notas: 1.0 a 7.0**, con 4.0 como aprobación mínima al umbral configurado — default de aprobación 50% desde el 03-oct-2026, `DEFAULT_PASSING_PCT`: escala del curso, nota = 1 + 6 × puntaje / máximo; antes 60%). Esto no cambió con la corrección holística: `maxScore` ahora es directo `Assessment.maxTotalScore` en vez de la suma de `maxScore` por criterio, pero la fórmula es la misma. **No reimplementar esta fórmula en un agente nuevo** — importarla. Si algo vive en Python (como `Model_studie/pipeline.py`, que desde el 26-sep-2026 solo calcula métricas), replicar la fórmula manteniéndola matemáticamente idéntica y avisar si alguna vez diverge.

## 7. Modelos y parámetros (catálogo único, 27-sep-2026)

`src/lib/models.ts` es el único lugar con los ids, precios y capacidades de cada modelo; nada más en la app escribe un id de modelo a mano (salvo `DEFAULT_MODEL`/`PAUTA_MODEL`, ahí mismo). Catálogo actual: generación actual `claude-sonnet-5` ($2/$10 por millón de tokens), `claude-opus-5` ($5/$25), `claude-haiku-4-5` ($1/$5; el snapshot `claude-haiku-4-5-20251001` es alias); generación anterior `claude-sonnet-4-6` ($3/$15, default de la app hasta que el benchmark diga otra cosa) y `claude-opus-4-8` ($5/$25). Caché: escritura 1,25× la entrada, lectura 0,1×.

**No todos los modelos aceptan los mismos parámetros.** `resolveGenerationParams()` traduce lo que pide la ruta (razonamiento, esfuerzo, temperatura) a lo que acepta cada modelo, y lo que no acepta se omite y queda anotado en `EvaluationTrace.notes` (en vez de un error 400):
- `temperature`: la rechazan Sonnet 5, Opus 5 y Opus 4.8; con razonamiento extendido no se envía en ningún modelo.
- Razonamiento extendido: `thinking: {type: "adaptive"}` (con `display: "summarized"` en los que lo ocultan por defecto); en Haiku 4.5, `{type: "enabled", budget_tokens}` (la mitad de `max_tokens`, mínimo 1024). Sonnet 5 y Opus 5 razonan por defecto: con la ruta "sin razonamiento" se envía `{type: "disabled"}` (Opus 5 solo lo permite con esfuerzo ≤ high).
- Esfuerzo (`output_config.effort`): solo si el modelo lo acepta (Haiku 4.5 no; Sonnet 4.6 no acepta `xhigh`).
- `max_tokens`: 16000 por defecto (`DEFAULT_MAX_TOKENS`); el límite por profesor solo puede bajarlo.
- Opus 5 lleva respaldo ante rechazos (`fallbacks: [{model: "claude-opus-4-8"}]`, beta `server-side-fallback-2026-06-01`); si respondió el respaldo (entrada `fallback_message` en `usage.iterations`), el registro y la versión guardan el modelo que respondió, con una nota. Si toda la cadena rechaza (`stop_reason: "refusal"`), queda registrado con `status: "rechazado"`. Anthropic recomienda `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`, elige el respaldo según el motivo del rechazo), pero el SDK instalado (0.105) no lo tipa: migrar al actualizar el SDK.

El panel de admin calcula costos con `estimateCostUsd()` (incluye tokens de caché). Si se agrega un modelo, agregarlo a `MODELS` y considerarlo en el benchmark.

**27-sep-2026 — tres proveedores.** El catálogo incluye también OpenAI (`gpt-6-astra` $10/$50, `gpt-6-sol` $2/$10, `gpt-6-luna` $0,10/$0,50; API Responses) y Google (`gemini-3.1-pro-preview` $2/$12, `gemini-3.8-flash` $0,75/$3,75 promocional hasta el 31-dic-2026). Las claves van en `.env` (`OPENAI_API_KEY`, `GEMINI_API_KEY`). El contrato de §3–§5 **no cambia**: el Grader arma el mensaje con bloques de Anthropic y `runLlm()` los traduce (PDF → `input_file` en OpenAI / `inlineData` en Gemini; imagen → `input_image` / `inlineData`) y normaliza la respuesta (texto, resumen del razonamiento, tokens, rechazo, corte por máximo). Diferencias que importan al comparar:
- **Razonamiento:** OpenAI usa `reasoning.effort` (Sol y Luna aceptan `none` = sin razonamiento; Astra no, se usa `low`). Gemini 3 usa `thinkingLevel` y no se puede apagar: "sin razonamiento" = nivel `LOW` (Gemini 3.8 Flash rechaza `MINIMAL`). En esos casos el registro guarda `thinkingMode: "adaptive"` y lo anota.
- **Temperatura:** los GPT no la aceptan; en Gemini 3 Google recomienda no cambiarla (1.0). Se omite y se anota.
- **Tokens:** `promptTokens` es siempre la entrada sin caché y `completionTokens` incluye el razonamiento, en los tres proveedores. OpenAI y Gemini cachean solos (sin `cache_control`).
- **Privacidad:** OpenAI se llama con `store: false`. La API gratuita de Gemini puede usar lo enviado para mejorar productos de Google: con exámenes reales usar una clave con facturación activada.

## 8. Ejemplo real para probar el contrato

`SA/pruebas/Pruebas algebra lineal/prueba1_pauta (3).pdf` es una pauta oficial real con texto extraíble: cada sub-pregunta (P1.a.i, P1.a.ii, ...) trae su enunciado, solución completa y puntaje. Desde el 30-ago-2026 esta pauta se sube tal cual (como `Assessment.rubricFileUrl`) y se adjunta directo al mensaje de corrección — ya no se convierte en una lista de `RubricItem`. Los 8 `CamScanner *.pdf` en esa misma carpeta son exámenes reales de alumnos (escaneados, sin texto embebido, con nombre/RUT a mano) para probar el contrato completo contra letra manuscrita real (Claude la lee nativa, sin OCR) — **pero no hay autorización para usar esos nombres**: anonimizarlos antes de usarlos, o esperar el set ya anonimizado que llega por Slack. Usar este caso como referencia antes de inventar ejemplos sintéticos nuevos.

## 10. Entrada multimodal — sin OCR, corrección holística (28-ago-2026, PDF y holística 30-ago-2026)

Se sacó el OCR de **todos** los flujos de corrección (Ingresar Exámenes, Nuevo Escaneo, "Calificar con IA" individual y "Calificar todos"). `gradeSubmission()` ya no recibe `studentAnswer: string` ni `rubric: RubricItem[]` — recibe `studentInput: StudentInput` y `pautaInput: PautaInput` (`src/lib/grader.ts`, ambos con la misma forma: `{ kind: "image"; mediaType; data } | { kind: "document"; data }`), y arma un mensaje multimodal a Claude con tres bloques en este orden: la pauta (`{ type: "image"|"document", source: {...} }`), el examen del estudiante (mismo tipo de bloque) y por último el texto de instrucciones (`{ type: "text", text: <prompt de §3> }`), todo en el mismo mensaje `role: "user"`. Claude lee ambos archivos directamente — no hay transcripción de texto intermedia ni para el examen ni para la pauta.

`src/lib/studentImage.ts` resuelve cualquier `fileUrl` guardado (el de una `Submission`, o `Assessment.rubricFileUrl` para la pauta — misma función, `loadStudentInput()`, sirve para ambos) al archivo real en `public/uploads/...` y lo codifica en base64. Formatos soportados hoy: JPG, JPEG, PNG, WEBP, GIF (bloque `image`) y **PDF** (bloque `document` — Claude lo procesa nativo página por página, funciona incluso con PDFs escaneados sin texto embebido, no requiere OCR previo). `isGradableFileUrl()` es el chequeo de "¿se puede calificar?" en el backend; el frontend tiene sus propios chequeos equivalentes (`isGradableFile` en `page.tsx` e `ingresar/page.tsx`) que deben mantenerse en sync con esta lista. **Word no está soportado todavía** para calificación directa — una entrega o pauta en ese formato se omite (`grade-all`) o devuelve un error legible (`grade`) en vez de fallar en silencio.

**09-sep-2026 — `cache_control` en el bloque de la pauta:** el `pautaBlock` que arma `gradeSubmission()` lleva `cache_control: { type: "ephemeral" }` (soportado nativo por `@anthropic-ai/sdk`). El mismo archivo de pauta se reenvía sin cambios en cada corrección de una evaluación (particularmente al calificar todo el lote, que llama a `/grade` una entrega tras otra — desde el 26-sep-2026 ya no existe `grade-all`) — con el breakpoint de cache, Anthropic cobra a precio reducido las veces que ese prefijo se reenvía dentro de la ventana de cache. No cambia qué lee el modelo ni la precisión de la corrección, solo el costo. El `examBlock` (la entrega del alumno) NO se cachea — cambia en cada llamada, cachearlo no ahorraría nada.

**27-sep-2026 — la nota es la suma por pregunta:** cuando la evaluación tiene `RubricCriteria`, `gradeSubmission()` pide el puntaje de cada pregunta siguiendo la distribución de la pauta (incluidos los parciales por paso) y calcula `totalScore` como la **suma** de esos puntajes, porque así define la nota la pauta. Solo si la IA no devolvió todas las preguntas se usa el `puntaje_total` holístico (`totalSource: "total_ia"`). El `puntaje_total` que declaró la IA se guarda siempre en `GradingVersion.holisticTotalScore`.

26-sep-2026: se eliminó todo lo relacionado con OCR — la ruta `/api/ocr` (Google Cloud Vision), la dependencia `@google-cloud/vision` y la columna `Submission.ocrTranscript`. La única vía de ingesta es la lectura multimodal nativa descrita arriba.

**Gate de "¿se puede calificar esta evaluación?"**: sigue siendo `!!Assessment.rubricFileUrl` (`grade/route.ts` y `hasRubric` en `page.tsx`) — **no** depende de si hay `RubricCriteria` (eso solo habilita el desglose, ver §11, no es requisito para calificar). La pauta se sube o reemplaza solo desde la pestaña "Rúbrica" de la evaluación (`POST /api/evaluations/[id]/rubric/extract`) y aplica a **toda la evaluación**. 27-sep-2026: la consola de auditoría de una entrega ya no permite cambiarla (la muestra en solo lectura y enlaza a la evaluación), para no modificar todas las entregas desde la revisión de un alumno.

## 11. Estructura de preguntas de la pauta (RubricCriteria) — reactivada 09-sep-2026, con otro propósito

`POST /api/evaluations/[id]/rubric/extract` (mismo endpoint de siempre) hace dos cosas al subir/reemplazar la pauta: (1) guarda el archivo como `rubricFileUrl` (igual que desde el 30-ago-2026), y (2) llama a `extractRubricStructureFromPauta()` (`src/lib/pautaStructure.ts`) — lee la pauta adjunta (imagen o PDF, escaneada o no, mismo mecanismo sin OCR de §10) y le pide a Claude la lista de preguntas con su puntaje máximo, y reemplaza los `RubricCriteria` de la evaluación con lo que devuelve. **Esto NO es el extractor viejo** (`pautaExtractor.ts`, eliminado el 09-sep-2026): aquel trabajaba sobre texto ya extraído con `pdf-parse` (solo servía con pautas de texto nativo) y su resultado se usaba como fuente de la corrección por criterio (contrato viejo, ver §4). El de ahora lee el archivo directo (sirve con pautas escaneadas) y su resultado **no cambia cómo se corrige** — solo fija los códigos/máximos que `grader.ts` reutiliza para pedir el desglose por pregunta (§3/§4). El profesor revisa/edita esta lista en la pestaña "Rúbrica" (`PUT /api/evaluations/[id]/rubric`, mismo endpoint de guardado manual de siempre) antes de que se use.

**27-sep-2026 — clasificación de asignatura en la misma llamada:** el prompt del Agente de pauta incluye la lista de asignaturas de la tabla de ruteo (`clave: etiqueta`) y pide dos campos más en el JSON: `"asignatura"` (una de las claves, `"general"` si ninguna calza). Desde el 27-sep-2026 el prompt incluye el curso, el título y la descripción de la evaluación como pista: si nombran el ramo es una señal fuerte, que se confirma con el contenido de las preguntas; si son genéricos, manda el contenido y `"justificacion_asignatura"` (una frase). Una clave fuera de la lista se descarta. Si el profesor no fijó la asignatura, se guarda en `Assessment.subjectCategory` con `subjectCategorySource: "ia"` (ver §1).

Si la extracción falla (pauta ambigua, la IA no encuentra preguntas con puntaje, o ningún proveedor responde), la subida de la pauta **no se bloquea** — queda `rubricFileUrl` guardado — pero **desde el 11-oct-2026 la evaluación no se puede corregir sin preguntas**: `prepareGrading` (`gradingService.ts`) responde 400. Antes se corregía igual, sobre el puntaje máximo por defecto (100), y la nota no significaba nada. La respuesta del endpoint trae `structureWarning` con el motivo; la pantalla de la evaluación muestra un aviso mientras falten las preguntas, deshabilita "Calificar todo" y ofrece "Volver a leer la pauta con IA" (este mismo endpoint con `{ fileUrl }` de la pauta ya guardada) o definirlas a mano.

**31-oct-2026 — orden del mensaje y modelo.** El Grader envía los bloques en este orden: pauta, instrucciones (`cache_control` de Anthropic al final de este bloque), examen o transcripción, y un cierre fijo que pide responder solo con el JSON. Reemplaza al orden de 2026-09: lo que se repite entre alumnos queda como prefijo cacheable. Google atiende `gemini-3.5-flash` con `gemini-3.6-flash`; el catálogo usa este último por defecto y `runLlm()` anota en `notes` la versión que respondió y los tokens de razonamiento. `PAUTA_MODELS` queda en Gemini 3.6 Flash, Gemini 3.8 Flash y Sonnet 4.6.

**11-oct-2026 — respaldo entre modelos:** el Agente de pauta ya no usa un modelo fijo. `pautaModelChain()` toma `PAUTA_MODEL` (ids del catálogo separados por coma) o, si no está, `PAUTA_MODELS` de `models.ts` (Sonnet 4.6, Gemini 3.5 Flash, Gemini 3.8 Flash), descarta los ids desconocidos y los de proveedores sin clave, y `extractRubricStructureFromPauta` los prueba en orden. Pasa al siguiente si el proveedor falla (saldo, cuota, clave, saturación) o si la respuesta no es JSON; **no** reintenta si la pauta se leyó pero no trae preguntas (`sin_resultado`). Cada intento queda en `EvaluationTrace`. El resultado trae `modelUsed` y `fallbackNote`; el endpoint los devuelve como `pautaModel` y `structureNotice`. Verificado el 11-oct con la pauta real de Álgebra Lineal: Gemini 3.5 Flash devuelve las mismas 8 preguntas y 12 puntos que Sonnet 4.6, con la asignatura correcta, en 20 s.

**Prompt editable + trazabilidad del prompt usado**: `Assessment.aiSystemPrompt`/`aiExtraContext` (ya existían) se editan solo en la pestaña "Config IA" de la evaluación (27-sep-2026: se quitaron de la consola de auditoría, donde era fácil cambiarlos para toda la evaluación sin querer) — se guardan a nivel de evaluación (`PUT /api/evaluations/[id]`) y aplican a todas las correcciones futuras hasta que se cambien de nuevo. Cada corrección deja un snapshot inmutable en `GradingVersion` con el prompt **realmente usado** (no solo el override crudo): `systemPrompt` (texto resuelto: el override, o el prompt integrado por defecto si no había override), `renderedUserPrompt` (el prompt de usuario completo, con instrucciones adicionales incluidas si las había) y `pautaFileUrlUsed` (qué pauta se usó en esa corrección puntual, por si se reemplaza después) — todo esto se muestra en la consola de auditoría bajo "Ver el prompt usado en la última corrección".

## 12. Corrección en dos pasos — Agente de Ingesta (18-oct-2026)

Propuesta de Joaquín, probada en el benchmark del 11 y 12-oct (`Memoria/Datos validacion 2026-10/RESULTADOS.md` §5). Un primer modelo **transcribe** el examen escaneado sin corregir y el Grader **puntúa sobre esa transcripción**; la pauta sigue adjunta como archivo. Separa la lectura de la letra manuscrita de la evaluación académica.

- **Se activa por asignatura:** `RoutingPolicy.twoStep` (apagado por defecto). El Router lo copia a `RoutingDecision.twoStep` y lo dice en su `reasoning`. La tabla se cambia en la base (Prisma Studio), no desde la app; Config IA muestra "Lectura del examen: en uno/dos pasos".
- **Transcriptor:** `transcribeExam()` (`src/lib/transcriber.ts`), `agentRole: "Ingesta"` en `EvaluationTrace`, temperatura 0, `TRANSCRIBE_MODEL` de `models.ts` (Gemini 3.6 Flash, con razonamiento mínimo desde el 31-oct-2026; la variable de entorno `TRANSCRIBE_MODEL` lo reemplaza). Prompt = el validado en el benchmark (`transcribe.tmp.test.ts`) más una regla que pide omitir nombre y RUT del encabezado; además `redactPersonalData()` borra los RUT y las líneas "Nombre:"/"RUT:" que se cuelen (incidente del examen A2).
- **Sin respaldo entre transcriptores:** si el transcriptor falla, se corta (`truncado`) o devuelve menos de 40 caracteres, la corrección sigue **en un paso** con el archivo, y el motivo se agrega al `chainOfThought` de la fila del Router. No se usa otro transcriptor porque los demás del benchmark copiaron 2 de 7 resultados verificados o menos.
- **Se paga una vez:** la transcripción se guarda en `Submission.transcription` con `transcriptionFileUrl`, `transcriptionModel` y `transcribedAt`, y se reutiliza al volver a corregir mientras `transcriptionFileUrl === fileUrl` (subir otro archivo la invalida sola).
- **Grader:** `GradingContext.transcription`. Con transcripción, el mensaje lleva la pauta, un bloque de texto `=== TRANSCRIPCIÓN DEL EXAMEN ===` y el prompt de §3, cuya sección "RESPUESTA DEL ESTUDIANTE" explica `[tachado]`, `[ilegible]`, `[dudoso]` y `RESULTADO FINAL:` y pide bajar la `confianza` si una parte decisiva es dudosa. Sin transcripción, todo sigue como en §10. El contrato JSON de §4 no cambia.
- **Trazabilidad:** `GradingVersion.transcriptionUsed` guarda el texto sobre el que se corrigió (null = un paso) y `transcriptionEdited` si ese texto lo había corregido el profesor. La ejecución del Agente de Ingesta se enlaza a la corrección en que se hizo.
- **Resolución alta (18-oct-2026):** el transcriptor pide `mediaResolution: "high"` a `runLlm()` (`MEDIA_RESOLUTION_HIGH` en Gemini; los otros proveedores lo ignoran) y el registro lo anota ("Adjuntos leídos en resolución alta."). En la medición del 18-oct encontró 17 de 21 resultados verificados a mano contra 13 de 21 en la resolución por defecto (`Memoria/Datos validacion 2026-10/VARIACION_TRANSCRIPCION.md`).
- **Revisión en la consola (18-oct-2026):** la misma medición mostró que una transcripción puede leer mal números que deciden el puntaje sin marcarlos `[dudoso]` (solo 2–4 % de las lecturas que cambian entre corridas tenían una marca). Por eso la consola de revisión muestra la transcripción al lado del PDF (`TranscriptionPanel.tsx`) y deja **transcribir ahora**, **volver a transcribir** y **corregirla** antes de calificar, vía `/api/submissions/[id]/transcription` (GET / POST / PUT). Corregirla guarda `Submission.transcriptionEditedAt` y `transcriptionEditedById` y pasa por el mismo `redactPersonalData()`; volver a transcribir borra esas marcas. Ninguna de las dos recalifica: el profesor usa "Re-calificar", y la consola avisa si la corrección vigente no usó la transcripción actual. POST usa el mismo límite de correcciones que `/grade`.

- **Herramientas de cálculo (18-oct-2026):** `RoutingPolicy.tools` (apagado por defecto) deja que el Grader llame `comparar_matrices`, `verificar_producto` y `aplicar_operaciones_fila` (`gradingTools.ts`) antes de puntuar. El Router solo las activa con dos pasos (necesitan los números como texto) y con un modelo de Gemini, que es el adaptador que existe (`toolLoopGemini.ts`); si no, lo dice en su `reasoning`. El prompt agrega la sección `=== HERRAMIENTAS DE CÁLCULO ===`; el contrato JSON no cambia. El ciclo completo (`runToolLoop`, tope de 8 turnos con herramientas) es **una** ejecución de `runLlm()` (`input.tools`): tokens sumados de todos los turnos, cada llamada con sus argumentos y su resultado en `EvaluationTrace.toolCalls`, y un resumen en `notes`.

Lo que dicen los datos (8 pruebas, Gemini 3.5 Flash): dos pasos **solos** no bajan el error por pregunta (0,49 en ambos) ni el del total (0,78 → 0,82); bajan la variación entre corridas (1,18 → 0,78 pts) y suben el Kappa de aprobado (0,33 → 0,61). La baja del error del total (0,47) aparece con dos pasos **más herramientas** de cálculo exacto (`toolLoop.ts`, `gradingTools.ts`), en una sola corrida. Con el código de la app y 3 corridas sobre la misma transcripción (18-oct, `Memoria/Datos validacion 2026-10/HERRAMIENTAS_APP.md`), las herramientas bajan el error por pregunta de 0,73 a 0,61 y el sesgo del total de −0,38 a −0,03, sin mejorar el Kappa ni la estabilidad entre corridas, y duplican el costo (US$ 0,036 → 0,074 por corrección).

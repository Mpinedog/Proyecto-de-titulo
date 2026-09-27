---
name: grading-conventions
description: Contrato exacto de prompts y JSON que usa el motor de calificación IA de ExamAI (grader.ts, pautaStructure.ts). Usar esta convención al implementar o modificar cualquier agente que hable con un LLM (Grader, Solver, Router) para que el sistema completo se mantenga consistente y comparable en Model_studie/pipeline.py.
---

# Convenciones de grading — ExamAI

Esta skill documenta el contrato que sigue hoy `src/lib/grader.ts` (y su espejo en `Model_studie/pipeline.py`). Cualquier agente nuevo que hable con un LLM para calificar, resolver (Solver) o enrutar (Router) debería respetar este mismo contrato salvo razón explícita para divergir — y si diverge, esta skill debe actualizarse.

## 1. Detección de tipo de examen

`detectExamType(title, description, courseName)` clasifica en `"math" | "humanities" | "general"` contando coincidencias de dos listas de keywords (`MATH_KEYWORDS`, `HUMANITIES_KEYWORDS`) sobre el texto en minúsculas. Empate → `"general"`. Este es hoy el único mecanismo de "enrutamiento" que existe — se aplica a la evaluación completa, no por pregunta. Reutilizar esta función en vez de reimplementar la lista de keywords en otro lado.

## 2. System prompt

Base compartida: *"Eres un corrector de pruebas universitarias experto..."* + un bloque `MODO:` específico por tipo:

- **math**: pide verificar el procedimiento paso a paso, dar puntaje parcial si el método es correcto aunque el resultado final falle, distinguir error aritmético (penaliza menos) de error conceptual (penaliza más).
- **humanities**: pide evaluar profundidad conceptual, calidad argumentativa (tesis, argumentos, evidencia), uso de vocabulario/autores relevantes.
- **general**: evalúa contenido y forma, da puntaje parcial por comprensión parcial.

Temperature por defecto según tipo: `math: 0.1`, `humanities: 0.3`, `general: 0.2` (más determinismo para matemáticas, más margen para humanidades). Un `aiConfig.temperature` explícito en la evaluación siempre gana sobre el default.

## 3. User prompt — estructura fija (holística desde 30-ago-2026)

```
EVALUACIÓN: <título>
CURSO: <curso>
TIPO DE PRUEBA: <math|humanities|general, en español>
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
- `puntaje_total` se clampa siempre a `[0, maxTotalScore de la evaluación]` — nunca confiar en que el modelo respetó el máximo. Sigue siendo la ÚNICA fuente de la nota (`Grading.aiTotalScore`/`aiGrade`), incluso cuando hay desglose (ver abajo).
- `razonamiento` es el chain-of-thought de **toda la corrección** (ya no uno por criterio) — mapea a `GradingResult.chainOfThought` y se persiste en `EvaluationTrace.chainOfThought` colgando directo de `Grading` (`agentRole: "Grader"`, `gradingId` seteado, `gradingDetailId` null — ver el comentario en `schema.prisma` sobre esa relación opcional).
- `confianza` se clampa a `[0, 1]`; default `0.8` si el modelo no la entrega.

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

## 6. Nota final

`totalScore / maxScore * 100` → `percentageToGrade(porcentaje, passingPercentage)` (`src/lib/grading.ts`, **escala chilena de notas: 1.0 a 7.0**, con 4.0 como aprobación mínima al umbral configurado — default de aprobación 60%). Esto no cambió con la corrección holística: `maxScore` ahora es directo `Assessment.maxTotalScore` en vez de la suma de `maxScore` por criterio, pero la fórmula es la misma. **No reimplementar esta fórmula en un agente nuevo** — importarla. Si el agente vive en Python (como `Model_studie/pipeline.py`), replicar la fórmula manteniéndola matemáticamente idéntica y avisar si alguna vez diverge. `Model_studie/pipeline.py` **todavía no replica** el contrato holístico (sigue con el contrato por criterio) — pendiente de actualizar si se usa para comparar corridas recientes.

## 7. Selección de modelo

Modelos disponibles hoy (`AVAILABLE_MODELS` en `grader.ts`): `claude-sonnet-4-6` (default), `claude-opus-4-8`, `claude-haiku-4-5-20251001`. El Agente Router, cuando se implemente, debería elegir entre estos (o los que se agreguen deliberadamente) — si se agrega un modelo nuevo a esta lista, reflejarlo también en `Model_studie/pipeline.py` (`COMPARISON_MODELS` y `COST_PER_1K`) para que las comparaciones de costo/desempeño sigan siendo representativas de lo que corre en producción.

## 8. Ejemplo real para probar el contrato

`SA/pruebas/Pruebas algebra lineal/prueba1_pauta (3).pdf` es una pauta oficial real con texto extraíble: cada sub-pregunta (P1.a.i, P1.a.ii, ...) trae su enunciado, solución completa y puntaje. Desde el 30-ago-2026 esta pauta se sube tal cual (como `Assessment.rubricFileUrl`) y se adjunta directo al mensaje de corrección — ya no se convierte en una lista de `RubricItem`. Los 8 `CamScanner *.pdf` en esa misma carpeta son exámenes reales de alumnos (escaneados, sin texto embebido, con nombre/RUT a mano) para probar el contrato completo contra letra manuscrita real (Claude la lee nativa, sin OCR) — **pero no hay autorización para usar esos nombres**: anonimizarlos antes de usarlos, o esperar el set ya anonimizado que llega por Slack. Usar este caso como referencia antes de inventar ejemplos sintéticos nuevos.

## 10. Entrada multimodal — sin OCR, corrección holística (28-ago-2026, PDF y holística 30-ago-2026)

Se sacó el OCR de **todos** los flujos de corrección (Ingresar Exámenes, Nuevo Escaneo, "Calificar con IA" individual y "Calificar todos"). `gradeSubmission()` ya no recibe `studentAnswer: string` ni `rubric: RubricItem[]` — recibe `studentInput: StudentInput` y `pautaInput: PautaInput` (`src/lib/grader.ts`, ambos con la misma forma: `{ kind: "image"; mediaType; data } | { kind: "document"; data }`), y arma un mensaje multimodal a Claude con tres bloques en este orden: la pauta (`{ type: "image"|"document", source: {...} }`), el examen del estudiante (mismo tipo de bloque) y por último el texto de instrucciones (`{ type: "text", text: <prompt de §3> }`), todo en el mismo mensaje `role: "user"`. Claude lee ambos archivos directamente — no hay transcripción de texto intermedia ni para el examen ni para la pauta.

`src/lib/studentImage.ts` resuelve cualquier `fileUrl` guardado (el de una `Submission`, o `Assessment.rubricFileUrl` para la pauta — misma función, `loadStudentInput()`, sirve para ambos) al archivo real en `public/uploads/...` y lo codifica en base64. Formatos soportados hoy: JPG, JPEG, PNG, WEBP, GIF (bloque `image`) y **PDF** (bloque `document` — Claude lo procesa nativo página por página, funciona incluso con PDFs escaneados sin texto embebido, no requiere OCR previo). `isGradableFileUrl()` es el chequeo de "¿se puede calificar?" en el backend; el frontend tiene sus propios chequeos equivalentes (`isGradableFile` en `page.tsx` e `ingresar/page.tsx`) que deben mantenerse en sync con esta lista. **Word no está soportado todavía** para calificación directa — una entrega o pauta en ese formato se omite (`grade-all`) o devuelve un error legible (`grade`) en vez de fallar en silencio.

**09-sep-2026 — `cache_control` en el bloque de la pauta:** el `pautaBlock` que arma `gradeSubmission()` lleva `cache_control: { type: "ephemeral" }` (soportado nativo por `@anthropic-ai/sdk`). El mismo archivo de pauta se reenvía sin cambios en cada corrección de una evaluación (particularmente al calificar todo el lote, que llama a `/grade` una entrega tras otra — desde el 26-sep-2026 ya no existe `grade-all`) — con el breakpoint de cache, Anthropic cobra a precio reducido las veces que ese prefijo se reenvía dentro de la ventana de cache. No cambia qué lee el modelo ni la precisión de la corrección, solo el costo. El `examBlock` (la entrega del alumno) NO se cachea — cambia en cada llamada, cachearlo no ahorraría nada.

**27-sep-2026 — la nota es la suma por pregunta:** cuando la evaluación tiene `RubricCriteria`, `gradeSubmission()` pide el puntaje de cada pregunta siguiendo la distribución de la pauta (incluidos los parciales por paso) y calcula `totalScore` como la **suma** de esos puntajes, porque así define la nota la pauta. Solo si la IA no devolvió todas las preguntas se usa el `puntaje_total` holístico (`totalSource: "total_ia"`). El `puntaje_total` que declaró la IA se guarda siempre en `GradingVersion.holisticTotalScore`.

26-sep-2026: se eliminó todo lo relacionado con OCR — la ruta `/api/ocr` (Google Cloud Vision), la dependencia `@google-cloud/vision` y la columna `Submission.ocrTranscript`. La única vía de ingesta es la lectura multimodal nativa descrita arriba.

**Gate de "¿se puede calificar esta evaluación?"**: sigue siendo `!!Assessment.rubricFileUrl` (`grade/route.ts` y `hasRubric` en `page.tsx`) — **no** depende de si hay `RubricCriteria` (eso solo habilita el desglose, ver §11, no es requisito para calificar). La pestaña "Rúbrica" de la evaluación, y también la consola de auditoría de una entrega puntual (`auditar/[submissionId]/page.tsx`), tienen un botón para subir/reemplazar la pauta — ambos pegan al mismo endpoint (`POST /api/evaluations/[id]/rubric/extract`) y la pauta aplica a **toda la evaluación**, no solo a la entrega desde la que se subió.

## 11. Estructura de preguntas de la pauta (RubricCriteria) — reactivada 09-sep-2026, con otro propósito

`POST /api/evaluations/[id]/rubric/extract` (mismo endpoint de siempre) hace dos cosas al subir/reemplazar la pauta: (1) guarda el archivo como `rubricFileUrl` (igual que desde el 30-ago-2026), y (2) llama a `extractRubricStructureFromPauta()` (`src/lib/pautaStructure.ts`) — lee la pauta adjunta (imagen o PDF, escaneada o no, mismo mecanismo sin OCR de §10) y le pide a Claude la lista de preguntas con su puntaje máximo, y reemplaza los `RubricCriteria` de la evaluación con lo que devuelve. **Esto NO es el extractor viejo** (`pautaExtractor.ts`, eliminado el 09-sep-2026): aquel trabajaba sobre texto ya extraído con `pdf-parse` (solo servía con pautas de texto nativo) y su resultado se usaba como fuente de la corrección por criterio (contrato viejo, ver §4). El de ahora lee el archivo directo (sirve con pautas escaneadas) y su resultado **no cambia cómo se corrige** — solo fija los códigos/máximos que `grader.ts` reutiliza para pedir el desglose por pregunta (§3/§4). El profesor revisa/edita esta lista en la pestaña "Rúbrica" (`PUT /api/evaluations/[id]/rubric`, mismo endpoint de guardado manual de siempre) antes de que se use.

Si la extracción falla (pauta ambigua, o la IA no encuentra preguntas con puntaje), la subida de la pauta **no se bloquea** — queda `rubricFileUrl` guardado y la evaluación se puede calificar igual (la corrección no depende de que exista esta lista), solo sin desglose por pregunta hasta que el profesor defina los criterios a mano.

**Prompt editable + trazabilidad del prompt usado**: `Assessment.aiSystemPrompt`/`aiExtraContext` (ya existían) se pueden editar tanto desde la pestaña "Config IA" de la evaluación como desde la consola de auditoría de una entrega puntual — se guardan a nivel de evaluación (`PUT /api/evaluations/[id]`) y aplican a todas las correcciones futuras hasta que se cambien de nuevo. Cada corrección deja un snapshot inmutable en `GradingVersion` con el prompt **realmente usado** (no solo el override crudo): `systemPrompt` (texto resuelto: el override, o el prompt integrado por defecto si no había override), `renderedUserPrompt` (el prompt de usuario completo, con instrucciones adicionales incluidas si las había) y `pautaFileUrlUsed` (qué pauta se usó en esa corrección puntual, por si se reemplaza después) — todo esto se muestra en la consola de auditoría bajo "Ver el prompt usado en la última corrección".

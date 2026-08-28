# sa/ — ExamAI (Next.js) — CLAUDE.md técnico

> Este archivo es específico del repo de código. Para el contexto completo del Proyecto de Título (memoria, hitos, Carta Gantt, objetivos) ver `../CLAUDE.md` (en la raíz de `SA/`). Para el contrato exacto de prompts/JSON del motor de calificación ver `.claude/skills/grading-conventions/SKILL.md` (en este mismo repo) — Claude Code la carga sola al trabajar acá.

## Stack y comandos
Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4 + Prisma 6 + PostgreSQL + Google Cloud Vision API + `@anthropic-ai/sdk` + recharts + xlsx.

```bash
npm run dev            # servidor de desarrollo
npm run db:up          # Postgres local vía Docker Compose
npm run db:prepare     # prisma generate + db push + seed
npm run prisma:studio  # explorar la BD
npm run lint / lint:fix
```

## `src/lib/` — responsabilidad de cada archivo
- `auth.ts` — `getSession()`: lee la cookie `examai_session` y trae el user desde Prisma.
- `session.ts` — parse/build de la cookie, formato `id:role:name` **sin firma ni hash** (ver "Seguridad" abajo).
- `prisma.ts` — cliente Prisma singleton.
- `types.ts` — tipos de dominio `AppXxx` (`AppUser`, `AppCourse`, `AppSubmission`, etc.) para las vistas, **separados a mano** de los modelos de `schema.prisma` — no hay generación automática, así que si agregás un campo al schema hay que reflejarlo acá también.
- `grading.ts` — `percentageToGrade`: escala chilena 1.0–7.0, lineal por tramos alrededor del % de aprobación (default 60%). Único lugar donde debe vivir esta fórmula en TypeScript.
- `grader.ts` — el grader vigente (Anthropic SDK directo). **Contrato completo en `.claude/skills/grading-conventions/SKILL.md`.**
- `openclaw.ts` — camino alternativo/legacy que llama a un agente externo "OpenCLAW". El `README.md` todavía lo documenta como si fuera el vigente, pero `grader.ts` es el que corre hoy. **No uses este contrato en código nuevo sin confirmar antes con Martín cuál es el camino oficial.**
- `correctionLimit.ts` — límites de uso de IA por profesor (`correctionLimit`, `maxTokensPerCorrection` en `User`).
- `dashboard-data.ts` — parsers/formatters puros para las vistas de dashboard (`parseScore`, `parsePercentage`, `parseAnswers`, etc.) — sin lógica de negocio, solo mapeo de datos ya calculados.
- `excelExport.ts` — exportación de resultados a `.xlsx`.

## Convenciones observadas (mantenerlas al agregar código)
- Texto de UI, prompts a la IA y mensajes de error de negocio: **español**. Nombres de variables/funciones/tipos: **inglés**.
- Los campos `Decimal` de Prisma (`maxScore`, `aiTotalScore`, `finalGrade`, etc.) se convierten con `Number(...)` antes de cualquier operación aritmética — nunca operar directo sobre un `Decimal` de Prisma.
- Columnas en Postgres: `snake_case` vía `@map(...)`. Modelos/campos de Prisma y tipos `AppXxx` en TS: `camelCase`. No mezclar al agregar campos.
- Cualquier respuesta de un LLM que deba ser JSON se parsea tolerando que venga envuelta en ```` ```json ... ``` ```` (ver patrón en `grader.ts` / skill de grading) — nunca hacer `JSON.parse` directo sobre la respuesta cruda sin ese fallback.

## Seguridad — deuda técnica a marcar en la memoria si corresponde
`auth.ts`/`session.ts` usan una cookie sin firmar y el modelo `User` tiene password default `"demo1234"`. Sirve para desarrollo/demo; si en la memoria se describe la plataforma como lista para uso real, esto debería quedar explícito como trabajo pendiente (o resolverse antes de esa afirmación).

## Qué falta implementar (resumen — detalle y justificación en la memoria del proyecto de título)
- Agente Solver independiente (hoy el grader compara directo contra `referenceAnswer` de la rúbrica).
- Agente Router real con selección dinámica de modelo por pregunta (hoy solo hay detección de tipo de examen completo por keywords).
- RAG / base de datos vectorial (`CourseMaterial.vectorIndexId` existe en el schema, sin pipeline).
- Confirmar si `EvaluationTrace` ya se está escribiendo desde el código o sigue siendo solo diseño.

## Al construir el Solver o el Router
Seguí el mismo contrato de prompts/JSON que ya usa `grader.ts` (documentado en `.claude/skills/grading-conventions/SKILL.md`) salvo que haya una razón explícita para divergir — y si divergís, actualizá esa skill para que quede documentado el nuevo contrato.

## Cómo probar el flujo end-to-end con datos reales

`../pruebas/Pruebas algebra lineal/` (un nivel arriba de este repo, en `SA/pruebas/`) tiene un caso real listo para usar:

- `Prueba1.pdf` — enunciado escaneado (imagen).
- `prueba1_pauta (3).pdf` — pauta oficial **con texto extraíble**: de acá sale el `name`/`description`/`referenceAnswer`/`maxScore` de cada `RubricCriteria` para armar un `Assessment` de prueba (curso: Álgebra Lineal → `detectExamType` debería clasificarlo como `"math"`).
- 8 `CamScanner *.pdf` — un examen completo por alumno (imagen, sin texto embebido → hay que pasarlos por el flujo real de OCR, no por un atajo de texto plano). Cada uno trae nombre y RUT del alumno a mano en el encabezado — **⚠️ no hay autorización para usar estos nombres (confirmado en reunión 21-ago-2026). No usar estos 8 archivos tal cual: anonimizarlos primero (tapar el encabezado) o esperar el set anonimizado que Raimundo va a mandar por Slack (dos cursos distintos). No subir a repos públicos ni pegar en documentación compartida.**

Flujo sugerido para la primera prueba end-to-end (Ingesta/OCR → Grader):
1. Crear un `Course`/`Assessment` de prueba con la rúbrica extraída de la pauta (a mano o con un script de seed a partir del texto del PDF).
2. Subir uno de los 8 `CamScanner *.pdf` por `/dashboard/nuevo-escaneo` (o directo contra `/api/ocr` y luego `/api/evaluations/[id]/grade`) para validar que Google Vision transcribe razonablemente la letra manuscrita antes de que el resultado llegue al Grader.
3. Repetir con los 8 exámenes para tener una primera muestra con la que comparar nota IA vs. nota que pondría un profesor — insumo directo para el capítulo de Validación (OE7, Kappa de Cohen / F1-Score) más adelante.

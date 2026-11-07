# sa/ — Mateo, antes ExamAI (Next.js) — CLAUDE.md técnico

> 06-nov-2026: la app se llama **Mateo** (en Chile, la persona muy estudiosa). El nombre visible está en `layout.tsx`, el encabezado, el login, la invitación y el correo de invitación. Los identificadores internos siguen como `examai` a propósito: la cookie `examai_session` (cambiarla cierra todas las sesiones), la base `examai` de Docker y los dominios de correo de alumnos `@alumnos.examai.cl` y `.examai.invalid`, que ya están guardados en la base.

> Este archivo es específico del repo de código. Para el contexto completo del Proyecto de Título (memoria, hitos, Carta Gantt, objetivos) ver `../CLAUDE.md` (en la raíz de `SA/`). Para el contrato exacto de prompts/JSON del motor de calificación ver `docs/grading-conventions-skill/SKILL.md` (en este mismo repo).

## Stack y comandos
Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4 + Prisma 6 + PostgreSQL + `@anthropic-ai/sdk` + `openai` + `@google/genai` + recharts + xlsx.

```bash
npm run dev            # servidor de desarrollo
npm run db:up          # Postgres local vía Docker Compose
npm run db:prepare     # prisma generate + migraciones + seed
npm run db:migration -- <nombre>   # nueva migración (ver "Ramas y deploy")
npm run db:deploy      # aplica migraciones pendientes
npm run db:backup      # respaldo .sql en backups/
npm run prisma:studio  # explorar la BD
npm run lint / lint:fix
npm test               # Vitest
```

## Ramas y deploy (desde 11-oct-2026)
- **`devel`** es la rama de trabajo: todo commit nuevo va acá (directo o vía PR desde una rama de feature). Cada push genera un **preview** en Vercel.
- **`main`** es **producción** (https://proyecto-de-titulo-wheat.vercel.app). Solo se actualiza con un PR `devel → main`; nunca commitear directo en `main`.
- GitHub Actions (`.github/workflows/ci.yml`) corre `prisma validate`, migraciones desde cero en un Postgres desechable, chequeo schema ↔ migraciones, lint, `tsc` y `npm test` en cada push y PR a `devel` y `main`. No mergear a `main` con el CI en rojo. Dependabot abre PRs semanales hacia `devel`.
- **devel (previews) y producción comparten la misma base de Supabase**: lo que se prueba en el preview de devel queda en los datos reales. Desde el 31-oct-2026 el `.env` local apunta al Postgres de Docker y las URLs de Supabase viven en `.env.supabase`, que solo cargan `npm run db:backup`, `db:migration`, `db:deploy:prod` y `db:migrations:status:prod` (vía `scripts/supabase.mjs`).
- **Cambios al schema = migraciones** (desde 11-oct-2026): editar `schema.prisma` → `npm run db:migration -- <nombre>` (crea el SQL comparando la base, solo lectura) → revisar → `npm run db:deploy` (local) y `npm run db:deploy:prod` (Supabase) antes de pushear el código que lo usa. Commitear schema y migración juntos. Solo cambios aditivos (tablas/columnas nuevas, opcionales o con default); borrar o renombrar rompe `main` hasta el merge — hacerlo en dos pasos. **Nunca `prisma migrate dev`, `migrate reset` ni `db push`** contra Supabase (los dos primeros ofrecen borrar la base). Detalle en `docs/deploy-vercel.md`.
- Tests con Vitest en `src/lib/*.test.ts` (solo lógica pura: sin base ni IA). Al tocar `grading.ts`, `storage.ts`, `router.ts`, `password.ts`, `loginRateLimit.ts` o `invitations.ts`, actualizar o agregar el test.
- Respaldo de la base: `npm run db:backup` (el plan Free de Supabase no hace respaldos). Correrlo antes de aplicar una migración.

## `src/lib/` — responsabilidad de cada archivo
- `auth.ts` — `getSession()`: lee la cookie `examai_session` y trae el user desde Prisma.
- `session.ts` — parse/build de la cookie, firmada con HMAC (`SESSION_SECRET`) desde el 26-sep-2026.
- `invitations.ts` — acceso solo por invitación (11-oct-2026): token del link (solo su hash SHA-256 va a la base), estado (pendiente/aceptada/anulada/vencida), 7 días de vigencia, solo roles `PROFESSOR`/`ADMIN`. Las cuentas con acceso se crean **únicamente** al aceptar una invitación (`/api/invitations/[token]`); no agregar otro camino que cree usuarios con contraseña. Los alumnos (`STUDENT`) no tienen acceso: se crean con `unusablePassword()` y el login los rechaza.
- `studentIdentity.ts` / `studentPlaceholder.ts` — identidad de los alumnos (correo y RUT normalizados) y, desde el 04-nov-2026, el alumno como texto libre en "Ingresar exámenes": `resolveTypedStudent()` decide si lo escrito es un matriculado (por nombre o correo), ambiguo o nuevo, con la misma regla en la pantalla y en `/api/records/batch`. Un alumno nuevo se crea y se matricula junto con su entrega (`createPlaceholderStudent`), con un correo interno de dominio `.invalid` que las vistas muestran como "Sin correo"; al matricularlo después con su correo real (a mano o por CSV) se completa ese mismo registro (`findPlaceholderInCourse`). Nunca se crea un alumno a partir del nombre del archivo: solo con un nombre que el profesor escribió y confirmó.
- `loginRateLimit.ts` — límite de intentos de login fallidos (5 por correo / 20 por IP en 15 min, tabla `login_attempts`). Fail-open: si la base falla, deja pasar.
- `storage.ts` — almacenamiento privado (S3 o local), URLs lógicas `/uploads/<carpeta>/<archivo>`, URLs firmadas para subida directa (`createDirectUpload`) y `uploadExists`.
- `uploadClient.ts` — (navegador) sube pruebas y pautas directo a S3 con `/api/upload/presign`; si no se puede, por el servidor. Toda subida nueva desde el cliente debe pasar por acá (en Vercel el cuerpo de una request no puede pasar de 4,5 MB).
- `prisma.ts` — cliente Prisma singleton.
- `types.ts` — tipos de dominio `AppXxx` (`AppUser`, `AppCourse`, `AppSubmission`, etc.) para las vistas, **separados a mano** de los modelos de `schema.prisma` — no hay generación automática, así que si agregás un campo al schema hay que reflejarlo acá también.
- `grading.ts` — `percentageToGrade`: escala chilena 1.0–7.0, lineal por tramos alrededor del % de aprobación (default 50% desde el 03-oct-2026, `DEFAULT_PASSING_PCT`: es la escala del curso, nota = 1 + 6 × puntaje / máximo; antes 60%). Único lugar donde debe vivir esta fórmula en TypeScript.
- `gradingService.ts` — servicio único de corrección (preparar → Router → Grader → guardar); lo usan `/api/evaluations/[id]/grade` y el benchmark (P2).
- `router.ts` — Agente Router: elige el agente corrector según la asignatura de la evaluación y la tabla de ruteo (`RoutingPolicy`). Código, sin LLM.
- `routingPolicies.ts` — políticas por defecto de la tabla de ruteo (Álgebra Lineal, Cálculo, EDO, General) y sus guías de corrección; se crean solas en la base.
- `routingPolicyEdit.ts` + `POST /api/routing-policies`, `PATCH/DELETE /api/routing-policies/[id]` (06-nov-2026, solo ADMIN, UI en `/configuracion` → Tabla de ruteo): crear, editar y borrar rutas. Editar marca la fila con `source = "manual"`; la clave (`subject`) no cambia; las asignaturas por defecto no se borran (se pueden restablecer a fábrica). Cambia producción desde la próxima corrección.
- `models.ts` — catálogo único de modelos de Anthropic, OpenAI y Google (ids, precios, parámetros que acepta cada uno) y `resolveGenerationParams()`. Ningún otro archivo escribe ids de modelo a mano.
- `grader.ts` — Agente Grader (Anthropic SDK directo). **Contrato completo en `docs/grading-conventions-skill/SKILL.md`.**
- `transcriber.ts` — Agente de Ingesta (18-oct-2026): corrección en dos pasos. Transcribe el examen con Gemini 3.6 Flash (`TRANSCRIBE_MODEL`; desde el 31-oct-2026 con razonamiento mínimo), borra RUT y nombres del texto, y `gradingService.ts` guarda la transcripción en la entrega y la reutiliza mientras el archivo no cambie. Se activa por asignatura con `RoutingPolicy.twoStep` (apagado por defecto); si falla, se corrige en un paso. Lee el PDF en resolución alta. En la consola de revisión el profesor ve la transcripción junto al PDF y puede volver a transcribirla o corregirla antes de calificar (`/api/submissions/[id]/transcription`). Contrato en la skill de grading §12.
- `pautaStructure.ts` — Agente de pauta: lee la pauta, propone las preguntas con su puntaje y clasifica la asignatura. Desde el 11-oct-2026 prueba una lista de modelos en orden (`PAUTA_MODELS` en `models.ts`: Gemini 3.6 Flash y Gemini 3.8 Flash; Sonnet 4.6 salió el 07-nov-2026 porque la cuenta de Anthropic no tiene saldo; la variable de entorno `PAUTA_MODEL` la reemplaza) y usa el primero que responda, así una cuenta sin saldo no deja la evaluación sin preguntas. Si ninguno responde, la evaluación avisa y **no se puede corregir** hasta volver a leer la pauta o definir las preguntas a mano. `pautaModelChain()` arma la lista (descarta ids fuera del catálogo y proveedores sin clave) y `describeProviderError()` traduce el error del proveedor a una frase para el profesor.
- `llmRetry.ts` — (07-nov-2026) reintento ante fallas pasajeras del proveedor, igual para todos: reintenta saturación (500/502/503/529), plazo vencido (504), red y el 429 por minuto (respetando la espera que pide el proveedor); **no** reintenta falta de saldo, cuota diaria, clave rechazada ni errores 400. 3 intentos, espera exponencial con variación, presupuesto de 120 s por llamada. `runLlm` lo aplica (opción `retry`, `false` lo apaga) y a los SDK de Anthropic y OpenAI se les apagan sus reintentos propios (`maxRetries: 0`). Una sola fila en el registro por llamada; los reintentos quedan en la nota. `classifyProviderError()` también alimenta `describeProviderError()`.
- `/api/health` + `vercel.json` (07-nov-2026) — Vercel Cron diario con `CRON_SECRET` que hace `SELECT 1` para que Supabase (plan Free) no se pause por inactividad.
- `llmRun.ts` — toda llamada a un LLM pasa por acá y queda en el registro de ejecuciones (`EvaluationTrace`), también si falla. Despacha al proveedor del modelo (Anthropic, OpenAI con la API Responses, Google Gemini) y normaliza la respuesta. Con `input.tools` (18-oct-2026) corre el ciclo de herramientas (`toolLoop.ts` + `toolLoopGemini.ts`, solo Gemini) como una sola ejecución y guarda cada llamada en `EvaluationTrace.toolCalls`.
- `gradingTools.ts` / `mathTools.ts` — herramientas de cálculo exacto del Grader (comparar matrices, verificar productos, operaciones entre filas, con fracciones exactas). Se activan por asignatura con `RoutingPolicy.tools`, solo en dos pasos y con Gemini.
- `transcriptionLab.ts` / `transcriptionLabServer.ts` — laboratorio de transcripción (06-nov-2026, solo ADMIN, `/admin/laboratorio` y `/admin/laboratorio/resultados`): archivos propios (subidos o importados de entregas), experimentos guardados con sus corridas (`TranscriptionLab*` en el schema) y las métricas (acuerdo entre corridas, similitud con la referencia, valores esperados, tokens, costo).
- `quickGrading.ts` / `quickGradingServer.ts` / `quickGradingUpload.ts` — corrección rápida (06-nov-2026, solo ADMIN, `/admin/correccion-rapida`): el pipeline completo (Agente de pauta → Router → Ingesta → Grader, mismas funciones de producción) sobre una pauta y exámenes subidos ahí, sin curso ni evaluación; reemplaza los scripts `.tmp` de terminal. Guarda sesiones, exámenes y cada corrección con tokens y costo por agente (`QuickGrading*` en el schema). Permite forzar modelo, temperatura, uno/dos pasos y herramientas sobre la ruta de la tabla, y usar prompts propios del Grader y de la Ingesta (y otro modelo transcriptor) por sesión; cada corrida guarda el prompt exacto enviado.
- `grader.ts` (06-nov-2026): los prompts del Grader son plantillas con variables `{{…}}` (`GRADER_SYSTEM_TEMPLATE`, `GRADER_INSTRUCTIONS_TEMPLATE`, `GRADER_VARIABLES`, `buildGraderPrompts`). Las por defecto dan el mismo texto exacto que antes (lo verifica `grader.test.ts`): si cambias el prompt de producción, actualiza también la copia de ese test.
- `bedrockCatalog.ts` / `bedrockModelEdit.ts` / `bedrockProbe.ts` / `toolLoopBedrock.ts` — Amazon Bedrock (06-nov-2026, solo ADMIN, UI en `/admin/modelos`): los modelos de Bedrock **no** están en `models.ts`, se agregan desde la app (tabla `bedrock_models`) y quedan en el catálogo como `bedrock:<clave>` vía `setDynamicModels`/`ensureModelCatalog()` (caché de 30 s; llamarlo antes de `getModel` en el servidor). Se llaman con la API Converse y `BEDROCK_API_KEY` (región por modelo o `BEDROCK_REGION`). `documentMode` (`no` | `texto` | `visual`) dice si el modelo ve un PDF escaneado: con `texto`, `scannedExamError` impide corregir o transcribir un escaneo en un paso. Razonamiento y esfuerzo no se controlan. «Probar» hace hasta 3 llamadas cortas (texto, imagen, PDF) que quedan en Ejecuciones como "Laboratorio". `supportsToolLoop()` decide quién usa las herramientas de cálculo (Gemini o Bedrock con `supportsTools`).
- `promptTemplates.ts` + `/api/admin/prompt-templates` — biblioteca de prompts guardados (tabla `prompt_templates`, kind `correccion` | `transcripcion`), solo ADMIN.
- `correctionLimit.ts` — límites de uso de IA por profesor (`correctionLimit`, `maxTokensPerCorrection` en `User`).
- `dashboard-data.ts` — parsers/formatters puros para las vistas de dashboard (`parseScore`, `parsePercentage`, `parseAnswers`, etc.) — sin lógica de negocio, solo mapeo de datos ya calculados.
- `excelExport.ts` — exportación de resultados a `.xlsx`.

## Convenciones observadas (mantenerlas al agregar código)
- Texto de UI, prompts a la IA y mensajes de error de negocio: **español**. Nombres de variables/funciones/tipos: **inglés**.
- Los campos `Decimal` de Prisma (`maxScore`, `aiTotalScore`, `finalGrade`, etc.) se convierten con `Number(...)` antes de cualquier operación aritmética — nunca operar directo sobre un `Decimal` de Prisma.
- Columnas en Postgres: `snake_case` vía `@map(...)`. Modelos/campos de Prisma y tipos `AppXxx` en TS: `camelCase`. No mezclar al agregar campos.
- Cualquier respuesta de un LLM que deba ser JSON se parsea tolerando que venga envuelta en ```` ```json ... ``` ```` (ver patrón en `grader.ts` / skill de grading) — nunca hacer `JSON.parse` directo sobre la respuesta cruda sin ese fallback.

## Seguridad — deuda técnica a marcar en la memoria si corresponde
Ya resuelto: cookie de sesión firmada (26-sep-2026), contraseñas con `scrypt` (21-sep-2026), límite de intentos de login y acceso solo por invitación sin contraseñas por defecto (11-oct-2026). Pendiente: el admin del seed se crea con `"demo1234"` (no se obliga a cambiarla), no hay recuperación de contraseña por correo, y `npm audit` reporta `xlsx` (sin parche; solo se usa para exportar) y el CLI de `prisma` (se resuelve con Prisma 7). Si la memoria describe la plataforma como lista para uso real, dejar esto explícito.

## Qué falta implementar (resumen — detalle y justificación en la memoria del proyecto de título)
- Benchmark (P2): correr los modelos contra notas de ayudantes por asignatura y llenar la tabla de ruteo con el que mejor rinde (en producción, desde el 07-nov-2026, las cuatro asignaturas usan `gemini-3.6-flash` (antes `gemini-3.5-flash`, que Google ya redirigía a 3.6) con `source: "benchmark"`, por el benchmark del 10–12 oct; solo Álgebra Lineal va en dos pasos. Detalle en la tabla de `../CLAUDE.md` §4. La tabla vive en la base: leerla en Supabase o en `/configuracion`, no deducirla de `routingPolicies.ts`). El Router por asignatura ya está (27-sep-2026) y enruta por evaluación, no por pregunta.
- Solver: redefinido como Agente de pauta (`pautaStructure.ts`); RAG, como trabajo futuro — ambos cambios de alcance pendientes de acordar con el profesor guía.
- `EvaluationTrace` sí se escribe desde el 26-sep-2026 (registro de ejecuciones, `llmRun.ts`).

## Al construir un agente nuevo
Seguí el mismo contrato de prompts/JSON que ya usa `grader.ts` (documentado en `docs/grading-conventions-skill/SKILL.md`) y pasá toda llamada al LLM por `runLlm()` (`llmRun.ts`) con un modelo del catálogo (`models.ts`), salvo que haya una razón explícita para divergir — y si divergís, actualizá esa skill para que quede documentado el nuevo contrato.

## Cómo probar el flujo end-to-end con datos reales

`../pruebas/Pruebas algebra lineal/` (un nivel arriba de este repo, en `SA/pruebas/`) tiene un caso real listo para usar:

- `Prueba1.pdf` — enunciado escaneado (imagen).
- `prueba1_pauta (3).pdf` — pauta oficial **con texto extraíble**: de acá sale el `name`/`description`/`referenceAnswer`/`maxScore` de cada `RubricCriteria` para armar un `Assessment` de prueba (al subir la pauta, el Agente de pauta debería clasificar la asignatura como `algebra_lineal`).
- 8 `CamScanner *.pdf` — un examen completo por alumno (imagen, sin texto embebido — Claude los lee nativo como PDF; no hay OCR). Cada uno trae nombre y RUT del alumno a mano en el encabezado — **⚠️ no hay autorización para usar estos nombres (confirmado en reunión 21-ago-2026). No usar estos 8 archivos tal cual: anonimizarlos primero (tapar el encabezado) o esperar el set anonimizado que Raimundo va a mandar por Slack (dos cursos distintos). No subir a repos públicos ni pegar en documentación compartida.**

Flujo sugerido para la primera prueba end-to-end (Ingesta → Router → Grader):
1. Crear un `Course`/`Assessment` de prueba con la rúbrica extraída de la pauta (a mano o con un script de seed a partir del texto del PDF).
2. Subir uno de los 8 `CamScanner *.pdf` desde la evaluación → "Ingresar exámenes" (o directo contra `/api/upload` + `/api/records/batch` y luego `/api/evaluations/[id]/grade`) para validar que Claude lee razonablemente la letra manuscrita del PDF escaneado.
3. Repetir con los 8 exámenes para tener una primera muestra con la que comparar nota IA vs. nota que pondría un profesor — insumo directo para el capítulo de Validación (OE7, Kappa de Cohen / F1-Score) más adelante.

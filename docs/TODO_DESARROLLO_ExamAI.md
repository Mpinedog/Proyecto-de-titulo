# TODO de desarrollo ExamAI — PT2

Plan vigente desde la revisión de arquitectura del 26-sep-2026. Las decisiones de diseño y su justificación están en Notion ("Bitácora de decisiones de diseño" y "Arquitectura — del Hito 2 a la implementación"). El TODO anterior (21-ago al 21-sep) quedó archivado en [`docs/historial/TODO_ago-sep-2026.md`](historial/TODO_ago-sep-2026.md) y describe un estado que ya no existe.

## Estado actual (26-sep-2026, actualizado tras el P0)

El flujo Ingesta → Router → Grader → consola de auditoría funciona de punta a punta. La ingesta es lectura multimodal nativa (Claude lee el PDF, sin OCR), el Grader corrige de forma holística y la nota es la suma de los puntajes por pregunta, como define la pauta. El Router todavía decide solo el prompt y la temperatura por keywords: la versión definitiva, **Router por asignatura con tabla de ruteo**, no está empezada y es el camino crítico para el benchmark (OE7). Solver y RAG quedaron fuera de alcance, pendiente de acordarlo con el profesor guía. El P0 de seguridad y trazabilidad quedó hecho: cada profesor opera solo sobre sus cursos, cada llamada a un LLM queda registrada (también las fallidas) y las pruebas y pautas están en un bucket S3 privado.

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

## Pendiente

### P0 — Seguridad y trazabilidad ✅ Listo (27-sep-2026)

Todo el P0 está hecho y probado en la app:
- [x] Permisos por recurso (18 operaciones sobre un curso ajeno → 403).
- [x] Registro de ejecuciones: una corrección real y una re-corrección del 27-sep quedaron registradas y enlazadas a su corrección, versión, entrega y profesor; una corrección fallida queda como "error"; el registro se conserva al borrar la evaluación.
- [x] Almacenamiento privado en un bucket S3 (subir, leer, borrar; descarga directa → 403).
- [x] Prompt caching verificado: la segunda corrección leyó la pauta desde caché (8.787 tokens).

Hallazgo de la prueba del 27-sep: en las dos correcciones la IA declaró un total 2–2,5 puntos más alto que la suma de su propio desglose (8,4 vs 5,9 y 7,6 vs 5,6). Con el total declarado ambos exámenes habrían aprobado; con la suma (la nota que se usa) reprueban. Confirma que la nota debe calcularse con la suma por pregunta y es un resultado para la memoria.

### P1 — Router por asignatura (núcleo de OE4)

4. [ ] **Servicio único de corrección** (`src/lib/gradingService.ts`), usado por `/grade` y por el script del benchmark.
5. [ ] **Modelos y precios en un solo archivo** (`src/lib/models.ts`), actualizados a los vigentes. Los precios del panel de admin están desactualizados y no consideran los tokens de caché (que ya se registran). Hoy están escritos a mano en `grader.ts`, `router.ts`, `pautaStructure.ts`, la tabla de precios del admin y el selector de la evaluación.
6. [ ] **Schema:** `RoutingPolicy` (asignatura, modelo, razonamiento extendido, temperatura, guía, origen) y `Assessment.subjectCategory` (+ quién la fijó). Seed con Álgebra Lineal, Cálculo, EDO y General.
7. [ ] **Agente de pauta** clasifica la asignatura en la misma llamada.
8. [ ] **Reescribir el Router** para consultar `RoutingPolicy`; elimina la clasificación por keywords (`detectExamType`, `detectExamTypeFromCriteria`, guías math/humanities/general, selector `aiExamType`).
9. [ ] **Grader:** guía desde la política y soporte de razonamiento extendido (`response.content[0]` deja de ser siempre texto).
10. [ ] **Guías de corrección** de Álgebra Lineal, Cálculo y EDO, idealmente basadas en cómo corrigen los ayudantes.
11. [ ] **Interfaz:** selector de asignatura y ruta elegida visible en la consola de auditoría.

### P2 — Benchmark (OE7)

12. [ ] Script de benchmark por línea de comandos (entregas × configuraciones × repeticiones), usando el servicio del punto 4.
13. [ ] Exportar a CSV e importar notas de ayudantes por pregunta.
14. [ ] Métricas en `pipeline.py`: QWK, error medio en puntos de nota, sesgo y desviación entre repeticiones; separación calibración (30%) / evaluación (70%).
15. [ ] Calibración con ejemplos corregidos (few-shot) por política.

### P3 — Deuda y documentación

16. [ ] Contraseña por defecto `demo1234` para cuentas nuevas (matrícula manual, import CSV, admin) — postergado a pedido.
17. [ ] Versionar `.env.example`: el `.gitignore` lo ignora con `.env*` y ahora documenta `SESSION_SECRET`.
18. [ ] Actualizar README, `PROJECT_STRUCTURE.md` y los `CLAUDE.md`: `session.ts` firmado, `stage.ts`, `gradingReset.ts`, `authz.ts`, `storage.ts`, `llmRun.ts`, `/api/files`, `SESSION_SECRET`, `STORAGE_DRIVER`/`STORAGE_DIR`/`S3_BUCKET`/`AWS_*` y campos nuevos de `GradingVersion` y `EvaluationTrace`.
19. [ ] Probar "Re-calificar con IA" sobre una entrega auditada (requiere una llamada real a la API).
20. [ ] Opcional: migraciones versionadas de Prisma en vez de `db push`.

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

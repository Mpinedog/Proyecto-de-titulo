# 🗂️ Estructura del Proyecto — ExamAI (`sa/`)

> Actualizado 21-sep-2026 para reflejar el estado real del código (la versión anterior de este archivo describía el scaffold inicial del proyecto, de antes de que existieran auth, Router/Grader, panel de admin, etc.). Para las convenciones técnicas de cada archivo de `src/lib/` ver [CLAUDE.md](./CLAUDE.md); para el estado funcional y lo pendiente ver [README.md](./README.md) y `docs/TODO_DESARROLLO_ExamAI.md`.

```
sa/
├── src/
│   ├── app/
│   │   ├── page.tsx                          # Landing page
│   │   ├── layout.tsx                        # Root layout
│   │   ├── globals.css
│   │   ├── proxy.ts
│   │   │
│   │   ├── login/
│   │   │   └── page.tsx                      # Login (única puerta de entrada; sin registro público)
│   │   │
│   │   ├── student/                          # Vistas de alumno (rol STUDENT)
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx                      # Lista de evaluaciones publicadas del alumno
│   │   │   └── evaluacion/[submissionId]/page.tsx   # Detalle de una corrección publicada
│   │   │
│   │   ├── dashboard/                        # Vistas de profesor/admin (rutas protegidas)
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx                      # Dashboard principal
│   │   │   ├── cursos/
│   │   │   │   ├── page.tsx                  # Lista de cursos del profesor
│   │   │   │   └── [courseId]/
│   │   │   │       ├── page.tsx              # Detalle de curso (alumnos, evaluaciones)
│   │   │   │       └── evaluaciones/nueva/    # Crear evaluación (subir pauta, definir rúbrica)
│   │   │   ├── evaluaciones/[evaluationId]/
│   │   │   │   ├── page.tsx                  # Detalle de evaluación + lista de entregas
│   │   │   │   ├── AnalyticsTab.tsx           # Estadísticas de la evaluación
│   │   │   │   ├── ingresar/                  # Ingresar/subir entregas de alumnos
│   │   │   │   └── auditar/[submissionId]/    # Consola de auditoría: corrección IA vs. ajuste del profesor
│   │   │   ├── nuevo-escaneo/                # Subida de exámenes escaneados
│   │   │   ├── mis-examenes/                 # Historial de exámenes del profesor
│   │   │   ├── resultados/
│   │   │   │   ├── page.tsx                  # Resultados generales
│   │   │   │   └── [id]/page.tsx             # Resultado detallado de una entrega
│   │   │   ├── admin/                        # Solo rol ADMIN
│   │   │   │   ├── page.tsx                  # Panel de administración
│   │   │   │   ├── ConsumptionCharts.tsx      # Gráficos de consumo de IA por profesor
│   │   │   │   ├── ProfessorLimitEditor.tsx   # Editar correctionLimit / maxTokensPerCorrection
│   │   │   │   └── usuarios/page.tsx          # Gestión de usuarios (crear/editar/eliminar)
│   │   │   └── configuracion/page.tsx        # Configuración de cuenta
│   │   │
│   │   └── api/                              # Rutas API (Next.js Route Handlers)
│   │       ├── auth/
│   │       │   ├── login/route.ts             # Verifica credenciales (hash scrypt), setea cookie de sesión
│   │       │   ├── logout/route.ts
│   │       │   └── me/route.ts                # Devuelve el usuario de la sesión actual
│   │       ├── admin/
│   │       │   ├── users/route.ts             # CRUD de usuarios (ADMIN)
│   │       │   ├── users/[id]/route.ts
│   │       │   └── professors/[id]/route.ts   # Límites de uso de IA por profesor
│   │       ├── courses/
│   │       │   ├── route.ts                   # Listar/crear cursos
│   │       │   └── [id]/
│   │       │       ├── route.ts
│   │       │       ├── enrollments/route.ts        # Matricular alumnos
│   │       │       ├── enrollments/import/route.ts # Import masivo de alumnos
│   │       │       ├── grades/route.ts             # Notas del curso
│   │       │       └── materials/[materialId]      # Material de curso (insumo futuro de RAG)
│   │       ├── evaluations/
│   │       │   ├── route.ts                   # Listar/crear evaluaciones
│   │       │   └── [id]/
│   │       │       ├── route.ts
│   │       │       ├── grade/route.ts              # Corregir UNA entrega (Router → Grader)
│   │       │       ├── grade-all/route.ts          # Corregir TODAS las entregas pendientes
│   │       │       ├── rubric/route.ts             # Rúbrica de la evaluación
│   │       │       ├── rubric/extract/route.ts     # Extraer criterios desde la pauta (PDF)
│   │       │       └── submissions/[submissionId]  # Entregas de una evaluación
│   │       ├── submissions/[id]/
│   │       │   ├── route.ts
│   │       │   └── versions/route.ts          # Historial de versiones de corrección (GradingVersion)
│   │       ├── rubric-templates/              # Biblioteca de rúbricas reutilizables
│   │       │   ├── route.ts
│   │       │   └── [id]/route.ts
│   │       ├── records/                       # Registro/notas (route.ts + batch/route.ts)
│   │       ├── ocr/route.ts                   # (legacy — la corrección actual no depende de OCR separado)
│   │       └── upload/route.ts                # Subida de archivos (pauta, exámenes)
│   │
│   ├── components/
│   │   ├── layout/index.tsx                   # Header, Sidebar, Footer
│   │   └── common/index.tsx                   # Button, Card, Modal
│   │
│   └── lib/                                   # Ver CLAUDE.md para el detalle de cada archivo
│       ├── auth.ts                            # getSession(): lee cookie examai_session
│       ├── session.ts                         # parse/build de la cookie (sin firma — deuda técnica)
│       ├── prisma.ts                          # Cliente Prisma singleton
│       ├── types.ts                           # Tipos de dominio AppXxx (a mano, no autogenerados)
│       ├── password.ts                        # hashPassword/verifyHashedPassword (scrypt)
│       ├── router.ts                          # Agente Router: examType/modelo/temperatura por entrega
│       ├── grader.ts                          # Agente Grader: corrección holística (Anthropic SDK)
│       ├── pautaStructure.ts                  # Extrae RubricCriteria estructurados desde la pauta
│       ├── grading.ts                         # percentageToGrade: escala chilena 1.0–7.0
│       ├── correctionLimit.ts                 # Límites de uso de IA por profesor
│       ├── dashboard-data.ts                  # Parsers/formatters puros para vistas de dashboard
│       ├── excelExport.ts                     # Exportación de resultados a .xlsx
│       ├── studentIdentity.ts                 # Manejo de RUT/email real del alumno
│       └── studentImage.ts                    # Utilidades de imagen de entregas
│
├── prisma/
│   ├── schema.prisma                          # Esquema (User/Course/Assessment/Submission/Grading/...)
│   └── seed.mjs                                # Seed inicial (admin demo con password hasheada)
│
├── docs/
│   └── TODO_DESARROLLO_ExamAI.md              # Lista priorizada de qué falta / qué se resolvió, con fechas
│
├── Model_studie/                              # Script Python de pruebas (fuera del build de la app)
│   ├── pipeline.py                            # Multi-proveedor (Anthropic/Gemini/Ollama) + harness Kappa/F1 (OE7)
│   └── dataset_humano/                        # Dataset humano-vs-IA para OE7 — ignorado por git salvo la plantilla
│
├── public/
├── .claude/skills/grading-conventions/         # Contrato de prompts/JSON del Grader (cargado por Claude Code)
├── CLAUDE.md                                   # Convenciones técnicas para trabajar en este repo
├── DESIGN_GUIDE.md                             # Guía de diseño y componentes
├── PROJECT_STRUCTURE.md                        # Este archivo
├── README.md
├── docker-compose.yml                          # PostgreSQL local
├── package.json
├── next.config.ts
├── tsconfig.json
└── SA.drawio                                   # Diagrama de arquitectura
```

## Modelo de datos (resumen)

Ver `prisma/schema.prisma` para el detalle completo. Módulos:

1. **Gestión académica** — `User` (roles `STUDENT`/`PROFESSOR`/`ADMIN`), `Course`, `Enrollment`.
2. **Configuración de evaluación y RAG** — `Assessment` (config de IA: `aiExamType`, `aiTemperature`, `aiModel`, etc.), `RubricCriteria`, `CourseMaterial` (`vectorIndexId` reservado para RAG, sin pipeline todavía).
3. **Ingesta y corrección** — `Submission`, `Grading` (nota IA vs. nota final del profesor), `GradingDetail` (por criterio), `GradingVersion`/`GradingVersionDetail` (historial versionado de cada corrección, con el prompt exacto usado).
4. **Biblioteca de rúbricas** — `RubricTemplate`, `RubricTemplateCriteria` (rúbricas reutilizables entre evaluaciones).
5. **Trazabilidad IA** — `EvaluationTrace` (registro de qué agente, qué modelo, cuántos tokens, cuánto tiempo, por cada `Grading`/`GradingDetail`).

## Fuera de `sa/` (raíz de `SA/`)

```
SA/
├── sa/                       # Este repo (la app — incluye Model_studie/, ver arriba)
├── Pruebas/                  # Casos de prueba reales (pauta + exámenes escaneados) — ver CLAUDE.md, uso restringido
└── CLAUDE.md                 # Memoria del Proyecto de Título completo
```

> `Model_studie/` vivía acá como carpeta hermana hasta el 21-sep-2026, sin control de versiones — se movió dentro de `sa/` (ver árbol de arriba) justamente para que quedara versionado.

## 🚀 Cómo ejecutar

Ver la sección "Inicio Rápido" de [README.md](./README.md).

## 🎯 Flujo principal

Ver la sección "Flujo Principal" de [README.md](./README.md).

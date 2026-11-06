# 🗂️ Estructura del Proyecto — Mateo, antes ExamAI (`sa/`)

> Actualizado 11-oct-2026 (deploy en Vercel, migraciones de Prisma, tests, CI y subida directa a S3). El 27-sep-2026 el panel dejó de estar bajo `/dashboard`; las URLs viejas redirigen, ver `next.config.ts`. Para lo que hace cada archivo de `src/lib/` ver [CLAUDE.md](./CLAUDE.md); para el estado funcional ver [README.md](./README.md) y `docs/TODO_DESARROLLO_ExamAI.md`.

```
sa/
├── src/
│   ├── proxy.ts                              # Protección de rutas por sesión/rol
│   ├── app/
│   │   ├── page.tsx · layout.tsx · globals.css
│   │   ├── login/page.tsx                    # Única puerta de entrada (sin registro público)
│   │   ├── invitacion/[token]/page.tsx       # Aceptar una invitación: nombre + contraseña → cuenta creada
│   │   │
│   │   ├── student/                          # Portal del alumno — cerrado desde el 11-oct-2026 (proxy redirige al login)
│   │   │   └── evaluacion/[submissionId]/page.tsx
│   │   │
│   │   ├── (panel)/                          # Profesor / admin. Grupo de rutas: "(panel)" no aparece en la URL
│   │   │   ├── layout.tsx                    # Header + barra lateral
│   │   │   ├── inicio/                       # /inicio: resumen del profesor
│   │   │   ├── cursos/[courseId]/            # Curso: alumnos, evaluaciones, nueva evaluación
│   │   │   ├── evaluaciones/[evaluationId]/
│   │   │   │   ├── page.tsx                  # Resultados, Rúbrica, Config IA (asignatura, modelo, ruta), Analítica
│   │   │   │   ├── AnalyticsTab.tsx
│   │   │   │   ├── ingresar/                 # Ingresar exámenes: alumno como texto libre (agrega al curso los nuevos), confirmación de re-ingreso
│   │   │   │   └── revisar/[submissionId]/   # Consola de revisión HITL (ruta usada, razonamiento, prompt)
│   │   │   ├── entregas/                     # Todas las entregas con filtros e indicadores; [id] = detalle
│   │   │   ├── configuracion/                # Perfil y cambio de contraseña (/api/account)
│   │   │   └── admin/                        # Solo ADMIN: consumo y costo, registro de ejecuciones, límites
│   │   │       └── usuarios/page.tsx
│   │   │
│   │   └── api/
│   │       ├── auth/{login,logout,me}
│   │       ├── account/ · account/password/  # Perfil y contraseña del usuario de la sesión
│   │       ├── admin/{users,users/[id],professors/[id]}   # users: listar/editar/eliminar (sin alta directa)
│   │       ├── admin/invitations/ · admin/invitations/[id]/  # Crear, listar, regenerar link y anular invitaciones
│   │       ├── invitations/[token]/          # Pública: ver y aceptar una invitación (crea la cuenta)
│   │       ├── courses/ · courses/[id]/{enrollments,enrollments/import,grades}
│   │       ├── evaluations/ · evaluations/[id]/
│   │       │   ├── route.ts                  # GET/PUT (Config IA, asignatura)/DELETE
│   │       │   ├── grade/route.ts            # Corrige UNA entrega (permisos + límite → gradingService)
│   │       │   ├── rubric/route.ts           # Preguntas de la pauta (edición manual)
│   │       │   ├── rubric/extract/route.ts   # Sube la pauta → Agente de pauta (preguntas y asignatura)
│   │       │   └── submissions/[submissionId]/scores/route.ts
│   │       ├── submissions/[id]/ · submissions/[id]/versions/   # Entrega y su historial de versiones
│   │       ├── routing-policies/route.ts     # Tabla de ruteo del Router (lectura) y proveedores con clave
│   │       ├── files/[...path]/route.ts      # Sirve archivos del almacenamiento privado tras verificar permisos
│   │       ├── records/ · records/batch/     # Registro de entregas
│   │       ├── rubric-templates/             # Biblioteca de rúbricas
│   │       ├── upload/route.ts               # Subida a través del servidor (almacenamiento local)
│   │       └── upload/presign/route.ts       # URL firmada para subir directo a S3 (límite de 4,5 MB de Vercel)
│   │
│   ├── components/{layout,common}/
│   │
│   └── lib/                                  # Detalle en CLAUDE.md
│       ├── auth.ts · session.ts · password.ts · authz.ts · stage.ts   # Sesión firmada, permisos, modo dev
│       ├── invitations.ts                    # Acceso solo por invitación: token, hash, estado y vencimiento
│       ├── loginRateLimit.ts                 # Límite de intentos fallidos de login (tabla login_attempts)
│       ├── storage.ts                        # Almacenamiento privado (S3 o local) y URLs firmadas
│       ├── uploadClient.ts                   # (navegador) sube pruebas y pautas: directo a S3 o vía servidor
│       ├── gradingService.ts                 # Servicio único de corrección: preparar → Router → Grader → guardar
│       ├── router.ts · routingPolicies.ts    # Agente Router y tabla de ruteo por asignatura (con guías)
│       ├── grader.ts                         # Agente Grader (corrección holística)
│       ├── pautaStructure.ts                 # Agente de pauta (preguntas, puntajes y asignatura)
│       ├── models.ts                         # Catálogo de modelos (Anthropic, OpenAI, Google): precios y parámetros
│       ├── llmRun.ts                         # Llamada a cada proveedor + registro de ejecuciones
│       ├── gradingReset.ts                   # Archiva la auditoría al re-corregir o re-ingresar
│       ├── grading.ts                        # percentageToGrade: escala chilena 1.0–7.0
│       ├── correctionLimit.ts · studentIdentity.ts · studentPlaceholder.ts · studentImage.ts
│       ├── prisma.ts · types.ts · dashboard-data.ts · excelExport.ts
│       └── *.test.ts                         # Tests de Vitest (nota, contraseñas, storage, Router, login)
│
├── prisma/
│   ├── schema.prisma
│   ├── migrations/                           # Migraciones versionadas (0_init = baseline del 11-oct-2026)
│   ├── seed.mjs                              # Admin demo
│   └── alumnos-prueba.mjs                    # 12 alumnos ficticios (npm run db:alumnos-prueba)
├── scripts/
│   ├── new-migration.mjs                     # npm run db:migration -- <nombre> (sin migrate dev)
│   ├── backup-db.mjs                         # npm run db:backup → backups/ (ignorado por git)
│   └── migrate-uploads-to-s3.mjs             # Migra archivos locales al bucket
├── .github/
│   ├── workflows/ci.yml                      # CI: schema, migraciones, lint, tsc, tests
│   └── dependabot.yml                        # PRs semanales de dependencias hacia devel
├── docs/
│   ├── deploy-vercel.md                      # Deploy (Vercel + Supabase + S3), ramas y migraciones
│   ├── TODO_DESARROLLO_ExamAI.md             # Plan vigente
│   ├── grading-conventions-skill/SKILL.md    # Contrato de prompts/JSON de los agentes
│   ├── diagramas/                            # Diagramas de arquitectura (PNG/SVG + render.mjs)
│   └── historial/                            # TODOs anteriores archivados
├── Model_studie/pipeline.py                  # Métricas Kappa/F1 IA vs. humano (OE7)
├── storage/uploads/                          # Archivos con STORAGE_DRIVER=local (ignorado por git)
├── .env.example                              # Plantilla de variables (sin secretos)
├── CLAUDE.md · README.md · DESIGN_GUIDE.md · PROJECT_STRUCTURE.md
├── docker-compose.yml                        # PostgreSQL local
├── vercel.json                               # Región de las funciones (gru1, São Paulo)
├── .nvmrc · .gitattributes                   # Node 22; migraciones siempre con LF
└── package.json · next.config.ts · tsconfig.json · vitest.config.ts
```

## Modelo de datos (resumen)

Ver `prisma/schema.prisma`. Módulos:

1. **Gestión académica** — `User` (roles y límites de uso de IA), `Course`, `Enrollment`.
2. **Evaluación** — `Assessment` (pauta, asignatura `subjectCategory` con origen y justificación, Config IA: modelo, temperatura, % de aprobación, prompts), `RubricCriteria` (preguntas y puntajes).
3. **Ruteo** — `RoutingPolicy`: una fila por asignatura con modelo, razonamiento extendido, esfuerzo, temperatura, guía y origen (`default` o `benchmark`).
4. **Corrección** — `Submission`, `Grading` (nota IA y final del profesor), `GradingDetail` (por pregunta), `GradingVersion`/`GradingVersionDetail` (historial inmutable: ruta, prompts, archivos usados, total declarado por la IA y auditoría archivada).
5. **Biblioteca de rúbricas** — `RubricTemplate`, `RubricTemplateCriteria`.
6. **Trazabilidad** — `EvaluationTrace`: una fila por llamada a un LLM (Agente de pauta, Grader) y por decisión del Router, con estado, parámetros, notas, prompts, respuesta, resumen del razonamiento, tokens (con caché) y tiempo. Sobrevive al borrado de la evaluación.
7. **Seguridad y acceso** — `LoginAttempt`: intentos de login fallidos (por correo e IP) para el límite de fuerza bruta. `Invitation`: invitaciones del ADMIN (correo, rol, hash del token, vencimiento, aceptada/anulada, quién invitó).

## Fuera de `sa/` (raíz de `SA/`)

```
SA/
├── sa/          # Este repo
├── pruebas/     # Casos reales (pauta + exámenes escaneados) — uso restringido, ver ../CLAUDE.md
├── Memoria/     # Documentos del Proyecto de Título
└── CLAUDE.md    # Contexto del Proyecto de Título completo
```

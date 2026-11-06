# 📚 Mateo — Corrección de exámenes asistida por IA

> Antes se llamaba **ExamAI** (renombrada el 06-nov-2026). En Chile, «mateo» es la persona muy estudiosa. Los identificadores internos (cookie `examai_session`, base `examai`, dominios de correo de alumnos) conservan el nombre antiguo a propósito.

Proyecto de Título: una aplicación que automatiza la corrección de pruebas universitarias (escritas a mano o digitales) con IA multimodal. El profesor sube la pauta y los exámenes escaneados; un **Agente de pauta** estructura la pauta y detecta la asignatura; un **Agente Router** elige el agente corrector de esa asignatura (modelo de Anthropic, OpenAI o Google, con su configuración y guía); un **Agente Grader** corrige de forma holística contra la pauta; y el profesor audita y ajusta el resultado antes de darlo por final (Human-in-the-Loop).

> Para el contexto completo del Proyecto de Título (memoria, objetivos específicos, Carta Gantt) ver `../CLAUDE.md`, un nivel arriba de este repo. Este README describe solo la app (`sa/`). Las decisiones de diseño y su justificación están en Notion ("Bitácora de decisiones de diseño").

## ✨ Estado actual (11-oct-2026)

- **En producción** — https://proyecto-de-titulo-wheat.vercel.app (Vercel, región São Paulo) con la base en Supabase y los archivos en S3. Ver [docs/deploy-vercel.md](./docs/deploy-vercel.md).
- **Acceso solo por invitación** (`src/lib/invitations.ts`) — no hay registro público. El ADMIN invita desde `/admin/usuarios` (correo + rol Profesor o Admin), copia el link (o lo abre en su correo) y la persona crea su cuenta con su propia contraseña en `/invitacion/[token]`. El link sirve una vez y vence a los 7 días; en la base solo se guarda su hash.
- **Cuentas y roles** — `ADMIN` y `PROFESSOR` entran a la app; los `STUDENT` los matricula el profesor (a mano, por CSV o escribiendo su nombre al ingresar un examen: si no está en el curso, se agrega sin correo y se completa al matricularlo con su correo) y **no tienen acceso**: son registros para las entregas y notas (el portal `/student` está cerrado desde el 11-oct-2026). Contraseñas hasheadas con `scrypt`; cookie de sesión firmada con HMAC (`SESSION_SECRET`); límite de intentos fallidos en el login (5 por correo / 20 por IP cada 15 min, `src/lib/loginRateLimit.ts`).
- **Permisos por recurso** (`src/lib/authz.ts`) — un profesor solo opera sobre los cursos que dicta; el ADMIN, sobre todos.
- **Almacenamiento privado** (`src/lib/storage.ts`) — pautas y exámenes en un bucket S3 privado (o en disco local), servidos solo por `/api/files` tras verificar permisos. El navegador los sube directo al bucket con una URL firmada (`/api/upload/presign`), así que no aplica el límite de 4,5 MB de Vercel.
- **Ingesta sin OCR** — la pauta y el examen (PDF o imagen, también escaneados) se envían nativos al modelo.
- **Agente de pauta** (`src/lib/pautaStructure.ts`) — al subir la pauta extrae las preguntas con su puntaje y clasifica la asignatura (Álgebra Lineal, Cálculo, EDO o General). Prueba varios modelos en orden (Sonnet 4.6, luego Gemini 3.5 Flash y 3.8 Flash; configurable con `PAUTA_MODEL`), así que funciona aunque un proveedor no tenga saldo. Si no logra leer las preguntas, la evaluación lo avisa y no se puede corregir hasta volver a leer la pauta o definirlas a mano.
- **Agente Router** (`src/lib/router.ts`) — según la asignatura, toma de la tabla de ruteo (`RoutingPolicy`) el agente corrector: modelo, razonamiento extendido, esfuerzo, temperatura y guía de corrección. Enruta por evaluación.
- **Agente Grader** (`src/lib/grader.ts`) — una llamada holística por entrega con la pauta y el examen adjuntos; la nota es la suma de los puntajes por pregunta, en escala chilena 1,0–7,0.
- **Multimodelo** (`src/lib/models.ts`, `src/lib/llmRun.ts`) — catálogo de modelos de Anthropic (Claude), OpenAI (GPT-6, API Responses) y Google (Gemini 3), con precios y los parámetros que acepta cada uno.
- **Trazabilidad** — cada llamada a un LLM queda en el registro de ejecuciones (`EvaluationTrace`), también las fallidas, con prompts, respuesta, tokens, costo y tiempo; cada corrección queda versionada (`GradingVersion`) con la ruta y el prompt exacto usados.
- **Revisión docente (HITL)** — en `/evaluaciones/[id]/revisar/[entrega]` el profesor ve el examen y la pauta lado a lado, revisa la propuesta de la IA, la ruta y el razonamiento, ajusta y guarda: "Guardar revisión" (el alumno aún no la ve) o "Guardar y publicar" (`PENDING` → `AI_GRADED` → `HUMAN_AUDITED` → `PUBLISHED`). La pauta y el prompt se editan solo en la evaluación.
- **Entregas** (`/entregas`) — todas las entregas de los cursos del profesor, con indicadores y filtros; muestra la nota del profesor si la corrección fue revisada.
- **Configuración** (`/configuracion`) — nombre y cambio de contraseña.
- **Panel de administración** (`/admin`) — pestañas Resumen (consumo y costo por período, límites por profesor), Ejecuciones (registro completo con filtros, detalle por ejecución y exportación a CSV) y Usuarios.
- **Vista de alumno** — cerrada desde el 11-oct-2026 (los alumnos no tienen acceso); el código de `src/app/student/` se conserva.
- **Exportación** — resultados a Excel.

### ⏳ Pendiente (detalle y prioridades en `docs/TODO_DESARROLLO_ExamAI.md`)

- **Benchmark (P2, OE7):** comparar los modelos contra notas de ayudantes por asignatura y llenar la tabla de ruteo con el mejor (hoy todas las asignaturas usan Claude Sonnet 4.6).
- El admin que crea el seed queda con `demo1234`: cambiarla al primer ingreso. No hay recuperación de contraseña por correo (el admin puede ponerle una nueva a un profesor desde `/admin/usuarios`).
- Fuera de alcance (por acordar con el profesor guía): Solver independiente (redefinido como Agente de pauta) y RAG (trabajo futuro).

## 🚀 Inicio Rápido

### Requisitos Previos
- Node.js 22 (ver `.nvmrc`) y npm
- Docker Desktop en ejecución (PostgreSQL local vía `docker compose`, y `npm run db:backup`)
- Al menos una clave de API de modelos: `ANTHROPIC_API_KEY` o `GEMINI_API_KEY` (el Agente de pauta usa la primera que funcione) y, opcionalmente, `OPENAI_API_KEY`

### Instalación

```bash
cd sa
npm run db:up          # PostgreSQL local con Docker
npm install
cp .env.example .env   # completar las variables (ver abajo)
npm run db:prepare     # prisma generate + migraciones + seed
npm run dev
```

La app queda en [http://localhost:3000](http://localhost:3000). El seed (`prisma/seed.mjs`) crea un usuario admin con contraseña `demo1234`. Para probar con varios alumnos: `npm run db:alumnos-prueba` (12 alumnos ficticios; `-- --borrar` los elimina).

### PostgreSQL local con Docker

[docker-compose.yml](./docker-compose.yml) levanta Postgres en `localhost:5432`, base `examai`, usuario y contraseña `postgres`.

### Cambios al schema (migraciones)

Desde el 11-oct-2026 el schema se versiona con migraciones de Prisma (`prisma/migrations/`):

1. Editar `prisma/schema.prisma`.
2. `npm run db:migration -- <nombre>` crea la migración comparando la base del `.env` (solo lectura) con el schema. Revisar el SQL.
3. `npm run db:deploy` la aplica. Commitear el schema y la migración juntos.

El CI falla si el schema tiene cambios sin migración. **No usar `prisma migrate dev`, `migrate reset` ni `db push`** si el `.env` apunta a Supabase: los dos primeros ofrecen borrar la base. Detalle y reglas para cambios destructivos en [docs/deploy-vercel.md](./docs/deploy-vercel.md).

## 🌐 Despliegue y ramas

- **`devel`** — rama de trabajo; cada push genera un preview en Vercel.
- **`main`** — producción; se actualiza solo con un PR `devel → main` y el CI en verde.
- devel y producción comparten la base de Supabase. Guía completa: [docs/deploy-vercel.md](./docs/deploy-vercel.md).

## ✅ Calidad

- **CI** (`.github/workflows/ci.yml`) en cada push y PR a `devel`/`main`: `prisma validate`, migraciones desde cero en un Postgres desechable, chequeo schema ↔ migraciones, lint, `tsc` y tests.
- **Tests** con Vitest (`src/lib/*.test.ts`): nota 1,0–7,0, contraseñas, rutas de archivos, Router, límite de login e invitaciones.
- **Dependabot** abre PRs semanales hacia `devel`.
- **Respaldos**: `npm run db:backup` (el plan Free de Supabase no los hace).

## 🎯 Flujo Principal

```
Admin invita al profesor → El profesor crea su cuenta → Crea curso y matricula alumnos
        ↓
Nueva evaluación → Sube la pauta → Agente de pauta: preguntas, puntajes y asignatura
        ↓
Ingresa los exámenes (bucket S3 privado)
        ↓
Calificar todo → Router elige el agente de la asignatura → Grader corrige
        ↓                                (se registra cada ejecución y versión)
Profesor revisa / ajusta → Publica (nota final) → Exporta a Excel
```

## 🛠️ Stack Tecnológico

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **UI:** Tailwind CSS 4, Bootstrap, Lucide React
- **Base de datos:** Prisma 6 + PostgreSQL
- **IA:** `@anthropic-ai/sdk`, `openai` (API Responses), `@google/genai`
- **Archivos:** Amazon S3 (`@aws-sdk/client-s3`)
- **Otros:** recharts (gráficos de consumo), xlsx (exportación)

## 📋 Scripts

```bash
npm run dev              # Servidor de desarrollo
npm run build / start    # Producción
npm run db:up / db:down / db:status   # Postgres local (Docker)
npm run db:prepare       # prisma generate + migraciones + seed
npm run db:migration -- <nombre>      # Nueva migración desde los cambios a schema.prisma
npm run db:deploy        # Aplica migraciones pendientes
npm run db:migrations:status
npm run db:backup        # Respaldo .sql en backups/ (datos reales: no compartir)
npm run db:alumnos-prueba
npm run prisma:studio
npm run lint / lint:fix
npm test / test:watch    # Vitest
```

## 🔐 Variables de Entorno

`.env` nunca se commitea. Nombres (ver `.env.example`):

```env
# Modelos de IA
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...        # opcional: modelos GPT
GEMINI_API_KEY=...        # opcional: modelos Gemini (usar un proyecto con facturación con exámenes reales)

# Base de datos y sesión
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/examai?schema=public
DIRECT_URL=...            # igual a DATABASE_URL en local; en Supabase, el pooler en modo sesión (5432)
SESSION_SECRET=...        # mínimo 32 caracteres
STAGE=                    # "dev" desactiva login y límites (solo fuera de producción; nunca en Vercel)

# Archivos
STORAGE_DRIVER=s3         # o "local" (STORAGE_DIR, por defecto storage/uploads/)
S3_BUCKET=...
AWS_REGION=us-east-2
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

Migrar archivos locales al bucket: `node --env-file=.env scripts/migrate-uploads-to-s3.mjs --subir`.

## 🔒 Privacidad

Los exámenes contienen datos personales. Se guardan en un bucket S3 privado en `us-east-2` y se envían al proveedor de IA del modelo elegido (Anthropic, OpenAI o Google). OpenAI se llama con `store: false`; la API gratuita de Gemini puede usar lo enviado para mejorar productos de Google, así que con exámenes reales hay que usar un proyecto con facturación. Los exámenes reales de `../pruebas/` no se usan sin anonimizar.

## 🧪 Model_studie/ — métricas de validación IA vs. humano

`Model_studie/pipeline.py` (Python, solo librería estándar) calcula Kappa de Cohen y F1-Score entre la nota de la IA y la humana a partir de un CSV (OE7): `--generar-plantilla-humano` y `--validar-humano <ruta.csv>`. El benchmark de modelos se hace con el mismo código de la app (`src/lib/gradingService.ts`), no en Python.

## 📖 Documentación

- [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md) — estructura de carpetas
- [docs/deploy-vercel.md](./docs/deploy-vercel.md) — despliegue (Vercel + Supabase + S3), ramas y migraciones
- [CLAUDE.md](./CLAUDE.md) — qué hace cada archivo de `src/lib/` y convenciones
- [docs/grading-conventions-skill/SKILL.md](./docs/grading-conventions-skill/SKILL.md) — contrato de prompts/JSON del Router, Grader y Agente de pauta
- [docs/TODO_DESARROLLO_ExamAI.md](./docs/TODO_DESARROLLO_ExamAI.md) — plan vigente y lo hecho
- [docs/diagramas/](./docs/diagramas/) — diagramas de arquitectura
- [DESIGN_GUIDE.md](./DESIGN_GUIDE.md) — guía de diseño
- `../CLAUDE.md` — contexto del Proyecto de Título completo

## 📄 Licencia

Proyecto de Título — uso académico. Propietario y confidencial.

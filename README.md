# 📚 ExamAI — Escaneo, Corrección y Evaluación Inteligente de Exámenes

Proyecto de Título: una aplicación que automatiza el proceso de corrección de pruebas universitarias (escritas a mano o digitales) usando IA multimodal. El profesor sube la pauta y los exámenes escaneados, un agente **Router** decide cómo abordar la corrección, un agente **Grader** corrige de forma holística contra la pauta, y el profesor audita/ajusta el resultado antes de publicarlo a los alumnos.

> Para el contexto completo del Proyecto de Título (memoria, objetivos específicos, Carta Gantt) ver `../CLAUDE.md`, un nivel arriba de este repo, en la raíz de `SA/`. Este README describe solo la app (`sa/`).

## ✨ Estado actual (21-sep-2026)

- **Autenticación y roles** — login con cookie de sesión (`examai_session`) y tres roles: `ADMIN`, `PROFESSOR`, `STUDENT`. Contraseñas hasheadas con `scrypt` (`src/lib/password.ts`); cuentas antiguas en texto plano se migran solas en el próximo login exitoso.
- **Ingesta** — subida de pauta y exámenes (PDF/imagen) por curso/evaluación; no hay OCR separado: la pauta y el examen se adjuntan como imagen/PDF nativo directamente al modelo de IA.
- **Router** (`src/lib/router.ts`) — antes de corregir, clasifica la evaluación completa como `math` / `humanities` / `general` (por palabras clave del título/descripción, o por clasificación pregunta a pregunta de la pauta cuando hay `RubricCriteria` cargados, con detección de examen `mixed`) y elige modelo/temperatura. Sigue siendo **una sola llamada a la IA por entrega** — el Router decide el enfoque, no reparte preguntas entre múltiples llamadas.
- **Grader** (`src/lib/grader.ts`) — corrección holística: una llamada al SDK de Anthropic por entrega, con la pauta y el examen del alumno como adjuntos nativos (imagen/PDF), devuelve nota total y feedback general, más desglose por criterio (`questionScores`) cuando la pauta trae criterios estructurados.
- **Auditoría** — el profesor revisa la corrección de la IA por alumno/criterio y puede sobrescribir notas antes de publicar (`GradingStatus`: `PENDING` → `AI_GRADED` → `HUMAN_AUDITED` → `PUBLISHED`). Cada corrección queda versionada (`GradingVersion`) con el prompt exacto usado.
- **Panel de administración** — gestión de usuarios/profesores, límites de uso de IA por profesor (`correctionLimit`, `maxTokensPerCorrection`) y gráficos de consumo.
- **Vista de alumno** — cada estudiante ve solo sus propias evaluaciones publicadas.
- **Exportación** — resultados a Excel (`src/lib/excelExport.ts`).

### ⏳ Pendiente (ver `docs/TODO_DESARROLLO_ExamAI.md` para el detalle completo y priorizado)

- Agente **Solver** independiente (hoy el Grader compara directo contra `referenceAnswer` de la rúbrica, sin resolver el problema por su cuenta).
- **RAG** sobre material de curso (`CourseMaterial.vectorIndexId` existe en el schema, sin pipeline de embeddings todavía).
- Validación con **Kappa de Cohen / F1-Score** (OE7) — harness en construcción en `Model_studie/pipeline.py` (ver más abajo), bloqueado en el dataset anonimizado que va a mandar Raimundo.
- Cookie de sesión sin firmar (`src/lib/session.ts`) — aceptable para desarrollo/demo, marcado como deuda técnica antes de cualquier uso con datos reales de alumnos.

## 🚀 Inicio Rápido

### Requisitos Previos
- Node.js 18+
- npm
- Docker Desktop en ejecución (para PostgreSQL local vía `docker compose`)
- Una API key de Anthropic (`ANTHROPIC_API_KEY`) para que el Router/Grader funcionen

### Instalación

```bash
cd sa

# Levantar PostgreSQL local con Docker
npm run db:up

# Instalar dependencias
npm install

# Configurar variables de entorno
cp .env.example .env

# Generar cliente Prisma + aplicar schema + seed inicial
npm run db:prepare

# Ejecutar en desarrollo
npm run dev
```

La aplicación queda disponible en [http://localhost:3000](http://localhost:3000). El seed (`prisma/seed.mjs`) crea un usuario admin con contraseña `demo1234` (ya hasheada al guardarse).

### PostgreSQL local con Docker

El archivo [docker-compose.yml](./docker-compose.yml) levanta Postgres con:

- Host: `localhost` · Puerto: `5432` · Usuario: `postgres` · Contraseña: `postgres` · Base de datos: `examai`

La URL en `.env` ya apunta a esa instancia.

## 📁 Estructura del Proyecto

Ver **[PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md)** para el detalle completo de carpetas, y **[CLAUDE.md](./CLAUDE.md)** para las convenciones técnicas del código (qué hace cada archivo de `src/lib/`, convenciones de nombres, deuda técnica).

```
src/
├── app/
│   ├── page.tsx                # Landing
│   ├── login/                  # Login
│   ├── dashboard/               # Vistas de profesor/admin (protegidas)
│   ├── student/                 # Vistas de alumno (protegidas)
│   └── api/                     # Rutas API (cursos, evaluaciones, grading, admin, etc.)
├── components/                  # Componentes React reutilizables
└── lib/                         # Router, Grader, auth, tipos, utilidades
```

## 🎯 Flujo Principal

```
Login → Dashboard (profesor) → Curso → Nueva evaluación → Subir pauta + exámenes
                                                                   ↓
                                          Router elige enfoque → Grader corrige (IA)
                                                                   ↓
                                          Profesor audita / ajusta notas → Publica
                                                                   ↓
                                          Alumno ve su resultado (vista /student)
```

## 🛠️ Stack Tecnológico

- **Framework:** Next.js 16 (App Router)
- **UI:** React 19 + TypeScript + Tailwind CSS 4 + Lucide React
- **Base de datos:** Prisma 6 + PostgreSQL
- **IA:** `@anthropic-ai/sdk` (Router + Grader, multimodal)
- **Otros:** recharts (gráficos de consumo), xlsx (exportación de resultados)

## 📋 Scripts Disponibles

```bash
npm run dev              # Servidor de desarrollo
npm run build            # Compilar para producción
npm run start            # Iniciar en producción

npm run db:up            # Levantar PostgreSQL local (Docker)
npm run db:down          # Detener PostgreSQL local
npm run db:status        # Ver estado del contenedor
npm run db:prepare       # prisma generate + db push + seed
npm run prisma:generate  # Generar cliente Prisma
npm run prisma:migrate   # Ejecutar migraciones
npm run prisma:studio    # Abrir Prisma Studio

npm run lint             # Verificar estilo de código
npm run lint:fix         # Corregir estilo automáticamente
```

## 🔐 Variables de Entorno

```env
# Anthropic (Router + Grader)
ANTHROPIC_API_KEY=your_api_key

# Base de datos
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/examai?schema=public

# App
NEXT_PUBLIC_API_URL=http://localhost:3000
```

Ver `.env.example` para la lista completa y actualizada.

## 🧪 Model_studie/ — pipeline de pruebas de modelos (Python, dentro de este repo)

`Model_studie/pipeline.py` es un script Python independiente para probar distintos proveedores de IA (Anthropic/Gemini/Ollama) fuera de la app Next.js — vive dentro de este repo (movido acá el 21-sep-2026, antes era una carpeta hermana sin versionar) pero no forma parte del build de la app. Hoy sirve para dos cosas:

1. **Comparar modelos entre sí** (`--comparar`) sobre casos de prueba hardcodeados — útil para elegir qué modelo usa el Router/Grader en producción.
2. **Harness de validación IA vs. humano** (Kappa de Cohen / F1-Score, OE7) — en construcción, ver el propio `pipeline.py` y `docs/TODO_DESARROLLO_ExamAI.md` (ítems 10/11) para el estado y el formato de dataset esperado. Bloqueado en el set de datos anonimizado.

Nota: la lógica de corrección de `pipeline.py` es más antigua que la de `grader.ts`/`router.ts` (por-criterio en vez de holística) — no asumir que se comporta igual que la app.

## 📖 Documentación

- [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md) — estructura de carpetas
- [CLAUDE.md](./CLAUDE.md) — convenciones técnicas del código
- [DESIGN_GUIDE.md](./DESIGN_GUIDE.md) — guía de diseño y componentes
- [docs/TODO_DESARROLLO_ExamAI.md](./docs/TODO_DESARROLLO_ExamAI.md) — lista priorizada de qué falta y qué se hizo
- `../CLAUDE.md` — memoria del Proyecto de Título completo (objetivos, Gantt, hitos)

## 📄 Licencia

Proyecto de Título — uso académico. Propietario y confidencial.

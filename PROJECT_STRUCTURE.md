# 🗂️ Estructura del Proyecto ExamAI

## Nueva Organización de Carpetas

```
sa/
├── src/
│   ├── app/
│   │   ├── page.tsx                          # Landing Page
│   │   ├── layout.tsx                        # Root Layout (actualizado)
│   │   ├── globals.css
│   │   ├── api/                              # Rutas API existentes
│   │   │   ├── courses/route.ts
│   │   │   ├── evaluations/route.ts
│   │   │   ├── ocr/route.ts
│   │   │   ├── records/route.ts
│   │   │   └── records/batch/route.ts
│   │   │
│   │   ├── dashboard/                        # Grupo de rutas protegidas
│   │   │   ├── layout.tsx                    # Dashboard Layout
│   │   │   ├── page.tsx                      # Dashboard Principal
│   │   │   ├── nuevo-escaneo/
│   │   │   │   └── page.tsx
│   │   │   ├── mis-examenes/
│   │   │   │   └── page.tsx
│   │   │   ├── resultados/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [id]/
│   │   │   │       └── page.tsx
│   │   │   └── configuracion/
│   │   │       └── page.tsx
│   │   │
│   ├── components/
│   │   ├── layout/
│   │   │   └── index.tsx                     # Header, Sidebar, Footer
│   │   │
│   │   ├── common/
│   │   │   └── index.tsx                     # Button, Card, Modal
│   │   │
│   │   ├── dashboard/                        # Por completar
│   │   │   ├── StatsCards.tsx
│   │   │   ├── RecentExams.tsx
│   │   │   └── QuickActions.tsx
│   │   │
│   │   ├── scanner/                          # Por implementar
│   │   │   ├── CameraCapture.tsx
│   │   │   ├── FileUpload.tsx
│   │   │   └── ScannerPreview.tsx
│   │   │
│   │   ├── processing/                       # Por implementar
│   │   │   ├── TranscriptionView.tsx
│   │   │   ├── ProcessingStatus.tsx
│   │   │   └── OcrEditor.tsx
│   │   │
│   │   └── evaluation/                       # Por implementar
│   │       ├── EvaluationResults.tsx
│   │       ├── AnswerReview.tsx
│   │       └── ScoreDisplay.tsx
│   │
│   └── lib/
│       ├── types.ts                          # ✅ Tipos TypeScript
│       ├── prisma.ts                         # Existente
│       └── hooks/                            # Por implementar
│           ├── useScan.ts
│           ├── useProcessing.ts
│           └── useEvaluation.ts
│
├── prisma/
│   └── schema.prisma                         # Esquema de base de datos
│
├── public/
├── DESIGN_GUIDE.md                           # ✅ Nuevo - Guía de diseño
├── PROJECT_STRUCTURE.md                      # ✅ Este archivo
├── package.json
├── next.config.ts
├── tailwind.config.js
├── tsconfig.json
└── README.md
```

## 📊 Cambios Realizados

### ✅ Completado
- [x] Documento de tipos TypeScript (`lib/types.ts`)
- [x] Landing page rediseñada (`page.tsx`)
- [x] Layout de dashboard (`dashboard/layout.tsx`)
- [x] Dashboard principal (`dashboard/page.tsx`)
- [x] Página de nuevo escaneo (`nuevo-escaneo/page.tsx`)
- [x] Página de mis exámenes (`mis-examenes/page.tsx`)
- [x] Página de resultados general (`resultados/page.tsx`)
- [x] Página de resultados detallados (`resultados/[id]/page.tsx`)
- [x] Página de configuración (`configuracion/page.tsx`)
- [x] Componentes comunes (`components/common/index.tsx`)
  - Button (4 variantes: primary, secondary, outlined, ghost)
  - Card
  - Modal
- [x] Componentes de layout (`components/layout/index.tsx`)
  - Header con navegación
  - Sidebar con menú colapsable
  - Footer
- [x] Guía de diseño (`DESIGN_GUIDE.md`)

### ⏳ Por Implementar

#### Fase 2: Integración Backend
- [ ] Conectar páginas con APIs existentes
- [ ] Crear hooks personalizados:
  - `useScan()` - Gestionar captura/subida
  - `useProcessing()` - Gestionar OCR
  - `useEvaluation()` - Gestionar evaluación IA

#### Fase 3: Componentes Avanzados
- [ ] Componente de captura de cámara `CameraCapture.tsx`
- [ ] Componente de carga de archivos `FileUpload.tsx`
- [ ] Visualizador de transcripción `TranscriptionView.tsx`
- [ ] Indicador de estado `ProcessingStatus.tsx`
- [ ] Resultados de evaluación `EvaluationResults.tsx`
- [ ] Revisión de respuestas `AnswerReview.tsx`

#### Fase 4: Autenticación y Seguridad
- [ ] Sistema de autenticación
- [ ] Protección de rutas
- [ ] Gestión de sesiones

#### Fase 5: Exportación y Analytics
- [ ] Exportación a PDF
- [ ] Exportación a Excel
- [ ] Gráficas de desempeño
- [ ] Análisis avanzados

## 🚀 Cómo Ejecutar

```bash
# Instalar dependencias
npm install

# Ejecutar en desarrollo
npm run dev

# La app estará disponible en http://localhost:3000
```

## 🎯 Flujo Principal del Usuario

1. **Landing** (`/`) - Página de presentación
2. **Dashboard** (`/dashboard`) - Panel principal con estadísticas
3. **Nuevo Escaneo** (`/dashboard/nuevo-escaneo`) - Capturar prueba
4. **Mis Exámenes** (`/dashboard/mis-examenes`) - Ver historial
5. **Resultados** (`/dashboard/resultados`) - Ver y analizar
6. **Detalle** (`/dashboard/resultados/[id]`) - Retroalimentación completa

## 📱 Características Clave

- **Escaneo Multi-método** - Cámara o archivo
- **OCR Automático** - Transcripción con Google Vision API
- **Evaluación IA** - Análisis automático de respuestas
- **Reportes Detallados** - Calificación y retroalimentación
- **Dashboard Intuitivo** - Estadísticas y gestión centralizada
- **Responsive Design** - Funciona en mobile, tablet y desktop
- **Dark Mode** - Soporte completo

## 🔧 Configuración

- Framework: Next.js 16
- Runtime: React 19
- Lenguaje: TypeScript
- Estilos: Tailwind CSS 4
- Icons: Lucide React
- BD: Prisma + PostgreSQL
- OCR: Google Cloud Vision API

## 📚 Documentación Adicional

- Consulta `DESIGN_GUIDE.md` para detalles completos del diseño
- Ver `README.md` para instrucciones de instalación y setup

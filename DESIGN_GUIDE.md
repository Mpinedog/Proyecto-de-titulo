# 📋 ExamAI - Guía de Diseño del Frontend

## Descripción General

**ExamAI** es una aplicación moderna para automatizar el proceso completo de escaneo, transcripción y evaluación de pruebas universitarias usando inteligencia artificial.

## 🏗️ Estructura de Rutas

### Rutas Públicas
- `/` - **Página de Inicio (Landing)** - Presentación de la aplicación con flujo del proceso
- `/dashboard` - Redirección a dashboard (requiere autenticación)

### Rutas del Dashboard (Grupo: `/dashboard`)

#### 1. Dashboard Principal
- **Ruta:** `/dashboard`
- **Componente:** Dashboard con estadísticas
- **Elementos:**
  - Tarjetas de estadísticas (Total exámenes, Procesados hoy, Promedio, En cola)
  - Tabla de exámenes recientes
  - Acciones rápidas
  - Links a funcionalidades principales

#### 2. Nuevo Escaneo
- **Ruta:** `/dashboard/nuevo-escaneo`
- **Flujo:**
  1. Seleccionar curso y evaluación
  2. Elegir método de captura (Cámara o Archivo)
  3. Capturar/Subir la prueba
  4. Procesar automáticamente
- **Elementos:**
  - Selectores de curso y evaluación
  - Botones de selección de método
  - Vista previa de captura
  - Botón de procesamiento

#### 3. Mis Exámenes
- **Ruta:** `/dashboard/mis-examenes`
- **Elementos:**
  - Buscador por estudiante/curso
  - Filtros por estado (Completado, Procesando, Error)
  - Grid de tarjetas con información de cada examen
  - Acciones: Ver resultados, Eliminar

#### 4. Resultados (General)
- **Ruta:** `/dashboard/resultados`
- **Elementos:**
  - Estadísticas generales (promedio, total, mejor/peor calificación)
  - Filtros por curso y rango de fechas
  - Tabla con todos los resultados
  - Gráficas de desempeño

#### 5. Resultados (Detalle)
- **Ruta:** `/dashboard/resultados/[id]`
- **Elementos:**
  - Información del estudiante y examen
  - Resumen de calificación (puntuación, porcentaje, respuestas correctas)
  - Retroalimentación general
  - Detalle pregunta por pregunta:
    - Respuesta del estudiante
    - Evaluación (Correcta/Incorrecta)
    - Puntuación
    - Comentario del sistema

#### 6. Configuración
- **Ruta:** `/dashboard/configuracion`
- **Secciones:**
  - Perfil (Nombre, Email)
  - Notificaciones (Email, Evaluación automática)
  - Seguridad (Contraseña, 2FA)
  - Preferencias (Idioma)
  - Zona de peligro (Eliminar cuenta)

## 🎨 Componentes Principales

### Componentes de Layout
- **Header** - Navegación superior con logo
- **Sidebar** - Menú lateral con opciones del dashboard
- **Footer** - Pie de página

### Componentes Comunes
- **Button** - Botón con variantes (primary, secondary, outlined, ghost)
- **Card** - Componente de tarjeta reutilizable
- **Modal** - Modal para diálogos

### Componentes Específicos (Por implementar)
- **CameraCapture** - Captura desde cámara
- **FileUpload** - Carga de archivos
- **ProcessingStatus** - Indicador de estado de procesamiento
- **TranscriptionView** - Visualización de texto extraído
- **EvaluationResults** - Presentación de evaluación
- **AnswerReview** - Revisión pregunta por pregunta

## 🎯 Flujo de Usuario

```
┌─────────────────┐
│  Página Inicio  │
│   (Landing)     │
└────────┬────────┘
         │ "Comenzar Ahora"
         ▼
┌─────────────────┐
│   Dashboard     │
│   (Estadísticas)│
└────────┬────────┘
         │
    ┌────┴────┐
    │          │
    ▼          ▼
┌──────────┐ ┌──────────┐
│ Nuevo    │ │Mis       │
│Escaneo   │ │Exámenes  │
└────┬─────┘ └─────┬────┘
     │             │
     │         ┌───▼────┐
     │         │ Ver    │
     │         │Resultado
     │         └────────┘
     │
     ▼
┌──────────────────────────┐
│ Seleccionar Curso/Eval   │
└──────────────┬───────────┘
               │
               ▼
┌──────────────────────────┐
│ Elegir Método de Captura │
│ (Cámara vs Archivo)      │
└──────────────┬───────────┘
               │
               ▼
┌──────────────────────────┐
│  Capturar/Subir Prueba   │
└──────────────┬───────────┘
               │
               ▼
┌──────────────────────────┐
│    Procesamiento         │
│ (OCR + Transcripción)    │
└──────────────┬───────────┘
               │
               ▼
┌──────────────────────────┐
│  Evaluación con IA       │
│  (Análisis de Respuestas)│
└──────────────┬───────────┘
               │
               ▼
┌──────────────────────────┐│
│  Resultados Detallados   │
│ (Retroalimentación)      │
└──────────────────────────┘
```

## 🎨 Paleta de Colores

- **Primario:** Azul (`#3b82f6` / `#1e40af`)
- **Secundario:** Índigo (`#6366f1`)
- **Éxito:** Verde (`#10b981`)
- **Advertencia:** Naranja (`#f59e0b`)
- **Error:** Rojo (`#ef4444`)
- **Info:** Azul cielo (`#0ea5e9`)

## 📱 Responsividad

- **Mobile (< 768px):** Stack vertical, sidebar colapsable
- **Tablet (768px - 1024px):** Dos columnas, sidebar expandible
- **Desktop (> 1024px):** Layout completo con sidebar fijo

## 🚀 Próximas Características por Implementar

1. **Integración con APIs**
   - Conectar rutas de API existentes (/api/courses, /api/evaluations, etc.)
   - Manejo de estados con hooks personalizados

2. **Componentes de Procesamiento**
   - Visualizador de imágenes capturadas
   - Editor de transcripción OCR
   - Vista de procesamiento en tiempo real

3. **Autenticación**
   - Sistema de login/registro
   - Protección de rutas
   - Gestión de sesiones

4. **Exportación**
   - Descarga de reportes en PDF
   - Exportación de datos en Excel
   - Compartir resultados

5. **Analytics**
   - Gráficas de desempeño
   - Análisis por curso
   - Reportes comparativos

## 📁 Estructura de Archivos

```
src/
├── app/
│   ├── page.tsx                    # Landing
│   ├── layout.tsx                  # Root layout
│   ├── globals.css
│   └── dashboard/
│       ├── layout.tsx              # Dashboard layout
│       ├── page.tsx                # Dashboard home
│       ├── nuevo-escaneo/
│       │   └── page.tsx
│       ├── mis-examenes/
│       │   └── page.tsx
│       ├── resultados/
│       │   ├── page.tsx            # General
│       │   └── [id]/
│       │       └── page.tsx        # Detalle
│       └── configuracion/
│           └── page.tsx
├── components/
│   ├── layout/
│   │   └── index.tsx               # Header, Sidebar, Footer
│   ├── common/
│   │   └── index.tsx               # Button, Card, Modal
│   ├── dashboard/
│   │   ├── StatsCards.tsx
│   │   ├── RecentExams.tsx
│   │   └── QuickActions.tsx
│   ├── scanner/                    # Por implementar
│   ├── processing/                 # Por implementar
│   └── evaluation/                 # Por implementar
└── lib/
    ├── types.ts                    # Tipos TypeScript
    ├── hooks/                      # Custom hooks (por implementar)
    └── utils.ts                    # Utilidades
```

## 🔧 Tecnologías Usadas

- **Next.js 16** - Framework React
- **React 19** - Librería UI
- **TypeScript** - Type safety
- **Tailwind CSS 4** - Estilos
- **Lucide React** - Iconos
- **Prisma** - ORM (para base de datos)
- **Google Cloud Vision** - OCR

## 💡 Notas de Diseño

1. **Consistencia Visual:** Todos los componentes siguen la misma paleta de colores y estilos
2. **Accesibilidad:** Se usa contraste adecuado y etiquetas semánticas
3. **Performance:** Componentes "use client" optimizados para renderizado
4. **Escalabilidad:** Estructura modular para fácil expansión
5. **Dark Mode:** Soporte completo con Tailwind CSS

## 📝 Próximos Pasos

1. Implementar autenticación y protección de rutas
2. Conectar componentes con las APIs backend existentes
3. Crear hooks personalizados para manejo de estado
4. Implementar carga y procesamiento de imágenes
5. Agregar validaciones de formularios
6. Crear notificaciones y sistema de alertas

---

## 🧭 Ejemplos de Uso

Guia practica de como usar tipos, componentes y patrones comunes dentro del proyecto.

### Tipos TypeScript

#### Exam
```typescript
import type { Exam, ExamStatus } from '@/lib/types';

const exam: Exam = {
  id: '1',
  courseId: '101',
  evaluationId: 'eval-1',
  studentName: 'Juan',
  studentLastName: 'Garcia',
  fileName: 'exam_001.jpg',
  status: 'completed',
  createdAt: new Date(),
  updatedAt: new Date(),
  rawImage: 'base64_encoded_image',
};
```

#### ProcessingResult
```typescript
import type { ProcessingResult } from '@/lib/types';

const result: ProcessingResult = {
  examId: '1',
  ocrText: 'Texto extraido por OCR',
  correctedText: 'Texto corregido por IA',
  processedAt: new Date(),
  confidence: 0.95,
};
```

#### EvaluationResult
```typescript
import type { EvaluationResult, AnswerEvaluation } from '@/lib/types';

const evaluation: EvaluationResult = {
  examId: '1',
  totalScore: 85,
  maxScore: 100,
  percentage: 85,
  feedback: 'Excelente trabajo. Demuestras comprension profunda.',
  answers: [
    {
      questionNumber: 1,
      studentAnswer: 'La respuesta del estudiante...',
      isCorrect: true,
      score: 10,
      maxScore: 10,
      feedback: 'Correcto y bien explicado.',
    },
  ],
  evaluatedAt: new Date(),
};
```

### Componentes Comunes

#### Button
```typescript
import { Button } from '@/components/common';
import { Plus } from 'lucide-react';

<Button onClick={() => console.log('Clicked')}>
  Guardar
</Button>

<Button variant="secondary">
  Cancelar
</Button>

<Button variant="outlined" size="lg">
  <Plus className="w-5 h-5" />
  Agregar Nuevo
</Button>

<Button variant="ghost">
  Eliminar
</Button>

<Button isLoading>
  Procesando...
</Button>

<Button disabled>
  Deshabilitado
</Button>
```

#### Card
```typescript
import { Card } from '@/components/common';

<Card className="max-w-md">
  <h2 className="text-xl font-bold mb-4">Titulo</h2>
  <p className="text-gray-600">Contenido de la tarjeta</p>
</Card>

<Card hover={false}>
  Contenido sin efecto hover
</Card>
```

#### Modal
```typescript
import { Modal } from '@/components/common';
import { useState } from 'react';

export function MyComponent() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button onClick={() => setIsOpen(true)}>Abrir Modal</button>

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Mi Modal"
        footer={
          <div className="flex gap-2">
            <button onClick={() => setIsOpen(false)}>Cancelar</button>
            <button onClick={() => setIsOpen(false)}>Guardar</button>
          </div>
        }
      >
        <p>Contenido del modal</p>
      </Modal>
    </>
  );
}
```

### Componentes de Layout

#### Header
```typescript
import { Header } from '@/components/layout';

export default function MyPage() {
  return (
    <>
      <Header />
      <main>Contenido</main>
    </>
  );
}
```

#### Sidebar
```typescript
import { Sidebar } from '@/components/layout';

export default function DashboardLayout() {
  return (
    <div className="flex">
      <Sidebar />
      <main className="flex-1">Contenido</main>
    </div>
  );
}
```

#### Footer
```typescript
import { Footer } from '@/components/layout';

export default function MyPage() {
  return (
    <>
      <main>Contenido</main>
      <Footer />
    </>
  );
}
```

### Patrones Comunes

#### Manejo de estados
```typescript
import { useState } from 'react';

export function MyComponent() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleProcess = async () => {
    try {
      setIsLoading(true);
      setError(null);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div>
      {error && <p className="text-red-600">{error}</p>}
      <button onClick={handleProcess} disabled={isLoading}>
        {isLoading ? 'Procesando...' : 'Procesar'}
      </button>
    </div>
  );
}
```

#### Formularios
```typescript
import { useState } from 'react';
import { Button } from '@/components/common';

export function CourseForm() {
  const [formData, setFormData] = useState({
    name: '',
    code: '',
    description: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    console.log('Enviando:', formData);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-semibold mb-2">Nombre</label>
        <input
          name="name"
          value={formData.name}
          onChange={handleChange}
          className="w-full px-4 py-2 border rounded-lg"
          required
        />
      </div>

      <div>
        <label className="block text-sm font-semibold mb-2">Codigo</label>
        <input
          name="code"
          value={formData.code}
          onChange={handleChange}
          className="w-full px-4 py-2 border rounded-lg"
          required
        />
      </div>

      <Button type="submit">Guardar</Button>
    </form>
  );
}
```

#### Mejores practicas
```typescript
import type { Exam, EvaluationResult } from '@/lib/types';

function processExam(exam: Exam): EvaluationResult {
  // ...
  return {
    examId: exam.id,
    totalScore: 0,
    maxScore: 100,
    percentage: 0,
    feedback: '',
    answers: [],
    evaluatedAt: new Date(),
  };
}
```

---

## 🧩 Wireframes

Representaciones visuales de las pantallas principales.

### Landing Page (/)
```
┌─────────────────────────────────────────────────────────────────┐
│ ExamAI                                        [Dashboard]        │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│                  Escanea, Transcribe y Evalua                    │
│                     tus Examenes con IA                          │
│                                                                   │
│     ExamAI automatiza el proceso completo: captura pruebas       │
│     universitarias, transcribe automaticamente con OCR y         │
│     evalua con inteligencia artificial. Todo en minutos.         │
│                                                                   │
│          [⚡ Comenzar Ahora →]    [Ver Caracteristicas]         │
│                                                                   │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │ 📸 Escaneo   │  │ 🧠 Transcr.  │  │ 📊 Evaluac.  │          │
│  │ Inteligente  │  │ IA           │  │ Automatica   │          │
│  │              │  │              │  │              │          │
│  │ Captura en   │  │ OCR avanzado │  │ Evalua y     │          │
│  │ cualquier    │  │ con Google   │  │ asigna       │          │
│  │ formato      │  │ Vision API   │  │ puntuaciones │          │
│  └──────────────┘  └──────────────┘  └──────────────┘          │
│                                                                   │
├─────────────────────────────────────────────────────────────────┤
│                  FLUJO DE PROCESO                                │
│                                                                   │
│    ◯ 1          ◯ 2          ◯ 3          ◯ 4                  │
│    Captura      Transcripcion Evaluacion  Resultados            │
│    Escanea      Extrae       Analiza      Genera               │
│    la prueba    el texto     con IA       reporte              │
│                                                                   │
│    Escanea la prueba ──→ Extrae el texto ──→ Analiza con IA    │
│                                            ──→ Genera reporte   │
│                                                                   │
├─────────────────────────────────────────────────────────────────┤
│  [BANNER] ¿Listo para automatizar?                              │
│  Unete a cientos de educadores que optimizan su tiempo          │
│  [Acceder al Dashboard →]                                       │
└─────────────────────────────────────────────────────────────────┘
```

### Dashboard (/dashboard)
```
┌────────────────────────────────────────────────────────────────────┐
│ ExamAI                        [Navegacion]  [Perfil]  [Salir]      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│ Dashboard                                    [+ Nuevo Escaneo]      │
│ Bienvenido a ExamAI. Gestiona todos tus examenes...                │
│                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐ ┌─────────┐ │
│  │ 24           │  │ 5            │  │ 7.8          │ │ 2       │ │
│  │ Examenes     │  │ Procesados   │  │ Promedio     │ │ En Cola │ │
│  │ Totales      │  │ Hoy          │  │              │ │         │ │
│  └──────────────┘  └──────────────┘  └──────────────┘ └─────────┘ │
│                                                                      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  Examenes Recientes                              [Ver todos →]     │
│  ┌────────────────────────────────────────────────────────────┐   │
│  │ Curso   │ Estudiante      │ Fecha       │ Estado          │   │
│  ├────────────────────────────────────────────────────────────┤   │
│  │ Filosofia│ Juan Garcia    │ 16/04/2026 │ ✓ Completado   │   │
│  │ Historia │ Maria Lopez    │ 16/04/2026 │ ⧖ Procesando   │   │
│  │ Literatur│ Carlos Perez   │ 15/04/2026 │ ✓ Completado   │   │
│  └────────────────────────────────────────────────────────────┘   │
│                                                                      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐             │
│  │ Funciones    │  │ Recursos     │  │ Configuracion│             │
│  │ Rapidas      │  │              │  │              │             │
│  │              │  │ Ayuda y      │  │ Personaliza  │             │
│  │ [Escanear]   │  │ documentacion│  │ tu cuenta    │             │
│  │ [Ver Exam.]  │  │ [Centro de   │  │ [Ir a Config]│             │
│  │              │  │  Ayuda]      │  │              │             │
│  └──────────────┘  └──────────────┘  └──────────────┘             │
│                                                                      │
└────────────────────────────────────────────────────────────────────┘
```

### Nuevo Escaneo (/dashboard/nuevo-escaneo)
```
┌────────────────────────────────────────────────────────────────────┐
│                                                                      │
│ Nuevo Escaneo                                                        │
│ Selecciona el metodo de captura y la informacion del examen         │
│                                                                      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│ Paso 1: Informacion del Examen                                      │
│ ┌─────────────────────────┐  ┌─────────────────────────┐           │
│ │ Curso                   │  │ Evaluacion              │           │
│ │ ┌─────────────────────┐ │  │ ┌─────────────────────┐ │           │
│ │ │ Selecciona un...  ▼ │ │  │ │ Selecciona una...  ▼ │ │           │
│ │ └─────────────────────┘ │  │ └─────────────────────┘ │           │
│ └─────────────────────────┘  └─────────────────────────┘           │
│                                                                      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│ Paso 2: Metodo de Captura                                           │
│                                                                      │
│  ┌──────────────────────┐      ┌──────────────────────┐             │
│  │                      │      │                      │             │
│  │      📷 Camara       │      │   📁 Archivo        │             │
│  │                      │      │                      │             │
│  │  Captura directamente│      │  Sube un PDF o       │             │
│  │  con tu dispositivo   │      │  imagen existente    │             │
│  │                      │      │                      │             │
│  └──────────────────────┘      └──────────────────────┘             │
│        (seleccionada)                                                │
│                                                                      │
├────────────────────────────────────────────────────────────────────┤
│                                                                      │
│ Paso 3: Captura de Camara                          [✕]             │
│                                                                      │
│  ┌────────────────────────────────────────────┐                    │
│  │                                            │                    │
│  │        🎥 Vista de camara (simulado)       │                    │
│  │    En produccion, aqui iria el acceso      │                    │
│  │              a la camara                   │                    │
│  │                                            │                    │
│  │                                            │                    │
│  │                                            │                    │
│  └────────────────────────────────────────────┘                    │
│                                                                      │
│  [📷 Capturar y Procesar]                                           │
│                                                                      │
└────────────────────────────────────────────────────────────────────┘
```

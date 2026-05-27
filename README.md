# 📚 ExamAI - Escaneo, Transcripción y Evaluación Inteligente de Exámenes

Una aplicación moderna e intuitiva que automatiza el proceso completo de procesamiento de pruebas universitarias usando inteligencia artificial y visión por computadora.

## ✨ Características

- **📸 Escaneo Inteligente** - Captura desde cámara o sube archivos (PDF, JPG, PNG)
- **🧠 Transcripción Automática** - OCR avanzado con Google Cloud Vision API
- **🤖 Evaluación con IA** - Análisis automático de respuestas y asignación de puntuaciones
- **📊 Dashboard Completo** - Estadísticas, historial y análisis de resultados
- **📱 Fully Responsive** - Funciona perfectamente en mobile, tablet y desktop
- **🌙 Dark Mode** - Interfaz moderna con soporte para modo oscuro
- **⚡ Fast & Performant** - Optimizado con Next.js 16 y React 19

## 🚀 Inicio Rápido

### Requisitos Previos
- Node.js 18+
- npm o yarn
- Docker Desktop en ejecución si vas a usar PostgreSQL local con `docker compose`
- PostgreSQL local o remoto accesible desde `DATABASE_URL`
- Cuenta de Google Cloud (para Vision API)

### Instalación

```bash
# Clonar o descargar el proyecto
cd sa

# Levantar PostgreSQL local con Docker
npm run db:up

# Instalar dependencias
npm install

# Configurar variables de entorno
cp .env.example .env.local

# Preparar base de datos y seed inicial
npm run db:prepare

# Ejecutar en desarrollo
npm run dev
```

La aplicación estará disponible en [http://localhost:3000](http://localhost:3000)

### PostgreSQL local con Docker

Si prefieres un entorno local reproducible, asegúrate de tener Docker Desktop en ejecución y usa el archivo [docker-compose.yml](./docker-compose.yml), que levanta una instancia de PostgreSQL con estas credenciales:

- Host: `localhost`
- Puerto: `5432`
- Usuario: `postgres`
- Contraseña: `postgres`
- Base de datos: `examai`

La URL ya configurada en [.env](./.env) apunta a esa instancia.

## 📁 Estructura del Proyecto

Consulta los siguientes archivos para más detalles:
- **[PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md)** - Estructura completa de carpetas
- **[DESIGN_GUIDE.md](./DESIGN_GUIDE.md)** - Guía de diseño y componentes

### Carpetas Principales
```
src/
├── app/                    # Páginas y rutas de Next.js
│   ├── page.tsx           # Landing page
│   ├── dashboard/         # Dashboard y funcionalidades
│   └── api/               # Rutas API
├── components/            # Componentes React reutilizables
├── lib/                   # Utilidades, tipos y hooks
└── ...
```

## 🎯 Flujo de Usuario

```
Landing → Dashboard → Nuevo Escaneo → Procesamiento → Resultados
                         ↓
                    Mis Exámenes
                         ↓
                    Ver Resultados
```

## 🛠️ Stack Tecnológico

- **Framework:** Next.js 16
- **UI Library:** React 19
- **Language:** TypeScript
- **Styling:** Tailwind CSS 4
- **Icons:** Lucide React
- **Database:** Prisma + PostgreSQL
- **Vision AI:** Google Cloud Vision API

## 📋 Scripts Disponibles

```bash
# Desarrollo
npm run dev              # Iniciar servidor de desarrollo

# Producción
npm run build            # Compilar para producción
npm run start            # Iniciar en producción

# Database
npm run db:up            # Levantar PostgreSQL local
npm run db:down          # Detener PostgreSQL local
npm run db:status        # Ver estado del contenedor
npm run db:prepare       # Generar Prisma, aplicar schema y seed
npm run prisma:generate  # Generar cliente Prisma
npm run prisma:migrate   # Ejecutar migraciones
npm run prisma:studio    # Abrir Prisma Studio

# Linting
npm run lint             # Verificar estilo de código
npm run lint:fix         # Corregir estilo automáticamente
```

## 🎨 Diseño y Componentes

### Componentes Disponibles
- **Button** - 4 variantes (primary, secondary, outlined, ghost)
- **Card** - Contenedor reutilizable
- **Modal** - Diálogos modales
- **Header** - Navegación superior
- **Sidebar** - Menú lateral colapsable
- **Footer** - Pie de página

### Paleta de Colores
- Primario: Azul (`#3b82f6`)
- Secundario: Índigo (`#6366f1`)
- Éxito: Verde (`#10b981`)
- Error: Rojo (`#ef4444`)

## 📖 Documentación

Para más información, consulta:
- [Guía de Diseño](./DESIGN_GUIDE.md) - UI/UX, wireframes y ejemplos de uso
- [Estructura del Proyecto](./PROJECT_STRUCTURE.md) - Organización de carpetas
- [Documentación de Next.js](https://nextjs.org/docs) - Framework docs

## 🔐 Variables de Entorno

```env
# Google Cloud Vision API
NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_ID=your_project_id
GOOGLE_CLOUD_VISION_API_KEY=your_api_key

# OpenCLAW (agente de correccion)
OPENCLAW_API_URL=https://tu-openclaw-host/api/agents/run
OPENCLAW_API_KEY=tu_api_key
OPENCLAW_AGENT_ID=grade-exam

# Base de datos
DATABASE_URL=postgresql://user:password@localhost:5432/examai?schema=public

# App
NEXT_PUBLIC_API_URL=http://localhost:3000
```

## Calificacion con OpenCLAW

Endpoint:

```bash
POST /api/evaluations/:id/grade
```

Body de ejemplo:

```json
{
     "prueba": "Respuesta del alumno...",
     "rubrica": [
          { "criterio": "Comprension conceptual", "puntajeMaximo": 4 },
          { "criterio": "Argumentacion", "puntajeMaximo": 3 },
          { "criterio": "Ortografia", "puntajeMaximo": 1 }
     ],
     "passingPercentage": 60
}
```

Respuesta esperada:

```json
{
     "success": true,
     "evaluationId": "...",
     "puntajeObtenido": 6,
     "puntajeMaximo": 8,
     "porcentaje": 75,
     "nota": 5.1,
     "passingPercentage": 60,
     "retroalimentacion": "...",
     "detalle": []
}
```

## 🚧 Roadmap

- [x] Landing page rediseñada
- [x] Dashboard principal
- [x] Páginas de nuevo escaneo
- [x] Gestión de exámenes
- [x] Sistema de resultados
- [ ] Autenticación y autorización
- [ ] Integración completa con APIs
- [ ] Exportación a PDF
- [ ] Gráficas de desempeño
- [ ] Sistema de notificaciones
- [ ] Análisis avanzados con IA

## 💡 Próximos Pasos

1. Conectar componentes con las APIs backend
2. Implementar autenticación
3. Crear hooks personalizados para manejo de estado
4. Implementar carga y procesamiento de imágenes
5. Agregar validaciones robustas

## 📞 Soporte

Para reportar bugs o sugerencias, abre un issue en el repositorio.

## 📄 Licencia

Este proyecto es propietario y confidencial.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

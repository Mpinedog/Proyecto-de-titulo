"use client";
import Link from "next/link";
import { ArrowRight, Zap, Brain, BarChart3, Upload } from "lucide-react";

export default function Home() {
  return (
    <div className="app-shell">
      <nav className="app-navbar sticky-top">
        <div className="container py-3 d-flex align-items-center justify-content-between">
          <span className="fw-bold fs-4 app-title-gradient">ExamAI</span>
          <Link href="/dashboard" className="btn btn-primary px-4">
            Ir al Dashboard
          </Link>
        </div>
      </nav>

      <main className="container py-5">
        <section className="app-hero p-4 p-md-5 mb-4 mb-md-5">
          <div className="row align-items-center g-4">
            <div className="col-lg-7">
              <h1 className="display-5 fw-bold mb-3">
                Escanea, transcribe y evalúa pruebas con IA
              </h1>
              <p className="lead text-secondary mb-4">
                Una plataforma pensada para universidades: carga exámenes, extrae texto con OCR y obtiene evaluación automática con retroalimentación clara.
              </p>
              <div className="d-flex flex-wrap gap-2">
                <Link href="/dashboard" className="btn btn-primary btn-lg d-inline-flex align-items-center gap-2">
                  <Zap size={18} />
                  Comenzar
                </Link>
                <a href="#features" className="btn btn-outline-secondary btn-lg">
                  Ver características
                </a>
              </div>
            </div>
            <div className="col-lg-5">
              <div className="card app-card border-0">
                <div className="card-body">
                  <h5 className="fw-semibold mb-3">Flujo rápido</h5>
                  <ul className="list-group list-group-flush">
                    <li className="list-group-item px-0">1. Carga de hojas o PDF</li>
                    <li className="list-group-item px-0">2. OCR y limpieza del texto</li>
                    <li className="list-group-item px-0">3. Evaluación y puntaje</li>
                    <li className="list-group-item px-0">4. Reporte por estudiante</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="mb-4 mb-md-5">
          <div className="row g-3 g-md-4">
            {[
              {
                icon: <Upload size={20} />,
                title: "Escaneo Inteligente",
                description: "Carga imágenes o PDF de exámenes con validación rápida.",
              },
              {
                icon: <Brain size={20} />,
                title: "Transcripción IA",
                description: "OCR con corrección para texto manuscrito e impreso.",
              },
              {
                icon: <BarChart3 size={20} />,
                title: "Evaluación Automática",
                description: "Puntaje y feedback por pregunta en segundos.",
              },
            ].map((feature) => (
              <div className="col-md-4" key={feature.title}>
                <div className="card app-card h-100 border-0">
                  <div className="card-body">
                    <div className="d-inline-flex p-2 rounded-3 bg-primary-subtle text-primary mb-3">
                      {feature.icon}
                    </div>
                    <h5 className="fw-semibold">{feature.title}</h5>
                    <p className="text-secondary mb-0">{feature.description}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card app-card border-0 p-4 p-md-5 mb-4 mb-md-5">
          <h2 className="app-section-title mb-3">Proceso de trabajo</h2>
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead>
                <tr>
                  <th>Paso</th>
                  <th>Etapa</th>
                  <th>Qué hace el sistema</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>1</td>
                  <td>Carga</td>
                  <td>Recibe hojas escaneadas o PDF</td>
                  <td>Documento listo para OCR</td>
                </tr>
                <tr>
                  <td>2</td>
                  <td>Transcripción</td>
                  <td>Extrae texto y estructura respuestas</td>
                  <td>Texto limpio por estudiante</td>
                </tr>
                <tr>
                  <td>3</td>
                  <td>Evaluación IA</td>
                  <td>Compara con pauta y evalúa criterio</td>
                  <td>Puntaje y feedback por pregunta</td>
                </tr>
                <tr>
                  <td>4</td>
                  <td>Reporte</td>
                  <td>Consolida resultados y métricas</td>
                  <td>Vista de curso y exportación</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="card app-card border-0 text-center p-4 p-md-5">
          <h3 className="fw-bold mb-2">Empieza hoy con ExamAI</h3>
          <p className="text-secondary mb-4">Reduce tiempos de corrección y mejora la trazabilidad académica.</p>
          <div>
            <Link href="/dashboard" className="btn btn-primary btn-lg d-inline-flex align-items-center gap-2">
              Acceder al Dashboard <ArrowRight size={18} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="py-4 border-top bg-white mt-4">
        <div className="container text-center text-secondary small">
          © 2026 ExamAI. Todos los derechos reservados.
        </div>
      </footer>
    </div>
  );
}

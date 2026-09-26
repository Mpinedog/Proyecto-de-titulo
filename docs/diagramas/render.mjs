import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const C = {
  gray: { fill: "#F1EFE8", stroke: "#888780", t1: "#2C2C2A", t2: "#5F5E5A" },
  teal: { fill: "#E1F5EE", stroke: "#0F6E56", t1: "#085041", t2: "#0F6E56" },
  coral: { fill: "#FAECE7", stroke: "#993C1D", t1: "#712B13", t2: "#993C1D" },
  purple: { fill: "#EEEDFE", stroke: "#534AB7", t1: "#3C3489", t2: "#534AB7" },
};
const FONT = "Arial, Helvetica, sans-serif";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function box({ x, y, w, h, title, sub = [], color = "gray", dashed = false }) {
  const c = C[color];
  const subs = Array.isArray(sub) ? sub : [sub];
  const lines = 1 + subs.length;
  const lh = 20;
  const top = y + h / 2 - ((lines - 1) * lh) / 2;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.2"${dashed ? ' stroke-dasharray="6 4"' : ""}/>`;
  s += `<text x="${x + w / 2}" y="${top}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="15" font-weight="bold" fill="${c.t1}">${esc(title)}</text>`;
  subs.forEach((t, i) => {
    s += `<text x="${x + w / 2}" y="${top + (i + 1) * lh}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="13" fill="${c.t2}">${esc(t)}</text>`;
  });
  return s;
}
function container({ x, y, w, h, label }) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="none" stroke="#B4B2A9" stroke-width="1" stroke-dasharray="5 4"/>` +
    `<text x="${x + 14}" y="${y + 20}" font-family="${FONT}" font-size="13" font-weight="bold" fill="#5F5E5A">${esc(label)}</text>`;
}
function arrow(d, { dashed = false, color = "#5F5E5A" } = {}) {
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.4"${dashed ? ' stroke-dasharray="5 4"' : ""} marker-end="url(#a)"/>`;
}
function legend(x, y, items) {
  let s = "";
  let cx = x;
  for (const [color, label, dashed] of items) {
    const c = C[color];
    s += `<rect x="${cx}" y="${y}" width="16" height="16" rx="3" fill="${c.fill}" stroke="${c.stroke}"${dashed ? ' stroke-dasharray="3 2"' : ""}/>`;
    s += `<text x="${cx + 24}" y="${y + 8}" dominant-baseline="central" font-family="${FONT}" font-size="13" fill="#444441">${esc(label)}</text>`;
    cx += 24 + label.length * 7.5 + 36;
  }
  return s;
}
function svg(w, h, title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
<rect width="100%" height="100%" fill="#FFFFFF"/>
<text x="30" y="34" font-family="${FONT}" font-size="18" font-weight="bold" fill="#2C2C2A">${esc(title)}</text>
${body}
</svg>`;
}

const diagrams = {};

// 1. Arquitectura Hito 2 (diseño original PT1)
{
  const W = 960; let b = "";
  const layers = [
    ["Capa 1 — Frontend (presentación)", [["Carga masiva de evaluaciones", "PDF o imágenes"], ["Estado del procesamiento", "en tiempo real"], ["Consola de auditoría HITL", "aceptar / modificar / rechazar"]], "gray"],
    ["Capa 2 — Backend (lógica de negocio)", [["Autenticación y RBAC", "roles profesor / alumno / admin"], ["Almacenamiento temporal", "documentos subidos"], ["Cola de trabajos", "hacia el microservicio de IA"]], "gray"],
    ["Capa 3 — Orquestación multi-agente", [["Ingesta / OCR", "transcribe el documento"], ["Solver", "genera la referencia"], ["Grader", "puntaje + feedback"], ["Router", "elige el modelo LLM"]], "teal"],
    ["Capa 4 — Datos, trazabilidad y observabilidad", [["BD vectorial + RAG", "feedback anclado al material"], ["Data warehouse analítico", "metadatos, trazas, dashboards"]], "purple"],
  ];
  let y = 60;
  layers.forEach(([label, items, color], i) => {
    b += container({ x: 30, y, w: 900, h: 116, label });
    const n = items.length, gap = 20, bw = (840 - gap * (n - 1)) / n;
    items.forEach(([t, s], j) => { b += box({ x: 60 + j * (bw + gap), y: y + 38, w: bw, h: 60, title: t, sub: s, color }); });
    if (i < layers.length - 1) b += arrow(`M480 ${y + 116} L480 ${y + 146}`);
    y += 150;
  });
  b += legend(30, y + 4, [["gray", "Componente de plataforma"], ["teal", "Agente de IA"], ["purple", "Capa de datos"]]);
  diagrams["01_arquitectura_hito2"] = svg(W, y + 44, "Arquitectura propuesta en Hito 2 (PT1, abril 2026)", b);
}

// 2. Flujo actual (código al 26-sep-2026)
{
  const W = 1000; let b = "";
  b += box({ x: 100, y: 60, w: 340, h: 60, title: "Pauta de corrección", sub: "PDF o imagen, 1 por evaluación" });
  b += box({ x: 560, y: 60, w: 340, h: 60, title: "Exámenes de alumnos", sub: "PDF escaneado, 1 por alumno" });
  b += arrow("M270 120 L270 168"); b += arrow("M730 120 L730 168");
  b += box({ x: 100, y: 170, w: 340, h: 60, title: "Agente de pauta (pautaStructure.ts)", sub: "Claude: lista de preguntas y puntajes", color: "teal" });
  b += box({ x: 560, y: 170, w: 340, h: 60, title: "Registro de entrega", sub: "public/uploads + match alumno por nombre" });
  b += arrow("M270 230 L270 256 L440 256 L440 283"); b += arrow("M730 230 L730 256 L560 256 L560 283");
  b += box({ x: 300, y: 285, w: 400, h: 60, title: "Router (router.ts)", sub: "Reglas por keywords: elige prompt y temperatura" });
  b += box({ x: 750, y: 285, w: 200, h: 60, title: "OCR Google Vision", sub: "existe, no conectado", dashed: true });
  b += arrow("M500 345 L500 393");
  b += box({ x: 300, y: 395, w: 400, h: 60, title: "Grader (grader.ts)", sub: "1 llamada a Claude: pauta + examen adjuntos", color: "teal" });
  b += arrow("M100 90 L60 90 L60 425 L298 425", { dashed: true });
  b += arrow("M900 90 L970 90 L970 425 L702 425", { dashed: true });
  b += arrow("M500 455 L500 503");
  b += box({ x: 300, y: 505, w: 400, h: 60, title: "Consola de auditoría (HITL)", sub: "Profesor revisa, edita y publica al alumno" });
  b += legend(60, 600, [["teal", "Llama a un LLM"], ["gray", "Código o interfaz"]]);
  b += `<line x1="400" y1="608" x2="436" y2="608" stroke="#5F5E5A" stroke-width="1.4" stroke-dasharray="5 4"/><text x="446" y="608" dominant-baseline="central" font-family="${FONT}" font-size="13" fill="#444441">Archivo PDF adjunto directo al Grader</text>`;
  diagrams["02_flujo_actual"] = svg(W, 640, "Flujo actual de corrección (código al 26-sep-2026)", b);
}

// 3. Arquitectura propuesta: Router por asignatura
{
  const W = 1100; let b = "";
  b += box({ x: 60, y: 60, w: 320, h: 60, title: "Pauta de corrección", sub: "PDF o imagen" });
  b += box({ x: 440, y: 60, w: 320, h: 60, title: "Exámenes de alumnos", sub: "PDF escaneado, anonimizado" });
  b += arrow("M220 120 L220 168"); b += arrow("M600 120 L600 168");
  b += box({ x: 60, y: 170, w: 320, h: 60, title: "Agente de pauta", sub: "Preguntas, puntajes y asignatura", color: "teal" });
  b += box({ x: 440, y: 170, w: 320, h: 60, title: "Registro de entrega", sub: "Almacenamiento privado con sesión", color: "coral" });
  b += arrow("M220 230 L220 256 L360 256 L360 283"); b += arrow("M600 230 L600 256 L460 256 L460 283");
  b += box({ x: 210, y: 285, w: 400, h: 60, title: "Agente Router", sub: "Clasifica la asignatura y consulta la tabla", color: "coral" });
  b += box({ x: 820, y: 285, w: 240, h: 60, title: "Tabla de ruteo", sub: "RoutingPolicy en la BD", color: "purple" });
  b += arrow("M818 315 L614 315");
  b += box({ x: 820, y: 405, w: 240, h: 60, title: "Benchmark offline", sub: "vs. notas de ayudantes", color: "purple", dashed: true });
  b += arrow("M940 405 L940 349", { dashed: true });
  const agents = [["Álgebra Lineal", "modelo + guía"], ["Cálculo", "modelo + guía"], ["EDO", "modelo + guía"], ["General", "modelo + guía"]];
  b += `<path d="M410 345 L410 368" fill="none" stroke="#5F5E5A" stroke-width="1.4"/><path d="M140 368 L680 368" fill="none" stroke="#5F5E5A" stroke-width="1.4"/>`;
  agents.forEach(([t, s], j) => {
    const x = 60 + j * 180;
    b += arrow(`M${x + 80} 368 L${x + 80} 403`);
    b += box({ x, y: 405, w: 160, h: 60, title: t, sub: s, color: "coral" });
    b += `<path d="M${x + 80} 465 L${x + 80} 488" fill="none" stroke="#5F5E5A" stroke-width="1.4"/>`;
  });
  b += `<path d="M140 488 L680 488" fill="none" stroke="#5F5E5A" stroke-width="1.4"/>`;
  b += arrow("M410 488 L410 523");
  b += box({ x: 210, y: 525, w: 400, h: 60, title: "Consola de auditoría (HITL)", sub: "Profesor valida antes de publicar", color: "teal" });
  b += `<text x="140" y="398" font-family="${FONT}" font-size="12" fill="#5F5E5A"></text>`;
  b += legend(60, 620, [["teal", "Ya existe"], ["coral", "Nuevo o cambia"], ["purple", "Datos que alimentan al Router"]]);
  diagrams["03_arquitectura_propuesta"] = svg(W, 660, "Arquitectura propuesta: Router por asignatura hacia agentes correctores", b);
}

// 4. Protocolo del benchmark
{
  const W = 1100; let b = "";
  const steps = [
    ["Dataset", ["Pruebas + puntaje de", "ayudantes por pregunta"], "gray"],
    ["División", ["30% calibración", "70% evaluación"], "gray"],
    ["Corridas", ["modelo × thinking", "× 3 repeticiones"], "coral"],
    ["Métricas", ["QWK, MAE, sesgo,", "F1, costo, latencia"], "coral"],
    ["Tabla de ruteo", ["mejor configuración", "por asignatura"], "purple"],
  ];
  steps.forEach(([t, s, color], i) => {
    const x = 50 + i * 205;
    b += box({ x, y: 70, w: 180, h: 80, title: t, sub: s, color });
    if (i < steps.length - 1) b += arrow(`M${x + 180} 110 L${x + 203} 110`);
  });
  b += box({ x: 665, y: 210, w: 180, h: 80, title: "Techo humano", sub: ["acuerdo entre", "dos ayudantes"], color: "gray", dashed: true });
  b += arrow("M755 210 L755 152", { dashed: true });
  b += box({ x: 255, y: 210, w: 180, h: 80, title: "Calibración", sub: ["guía, few-shot,", "ajuste lineal"], color: "teal" });
  b += arrow("M345 150 L345 208");
  b += arrow("M435 250 L500 250 L500 152");
  b += legend(50, 330, [["gray", "Datos"], ["coral", "Experimento"], ["teal", "Ajuste hacia nota humana"], ["purple", "Resultado"]]);
  diagrams["04_protocolo_benchmark"] = svg(W, 370, "Protocolo del benchmark de modelos por asignatura", b);
}

(async () => {
  const out = __dirname;
  for (const [name, s] of Object.entries(diagrams)) {
    fs.writeFileSync(path.join(out, name + ".svg"), s);
    await sharp(Buffer.from(s), { density: 144 }).png().toFile(path.join(out, name + ".png"));
    console.log("ok", name);
  }
})();

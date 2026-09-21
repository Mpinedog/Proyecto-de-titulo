# -*- coding: utf-8 -*-
"""
Pipeline de evaluación ExamAI — Test Multi-Modelo
==================================================
Prueba el pipeline de corrección con distintos modelos y proveedores,
incluidos opciones GRATUITAS (Gemini free tier, Ollama local).

Instalación:
    pip install anthropic python-dotenv                  # siempre requerido
    pip install google-generativeai                      # para Gemini (gratis)
    pip install openai                                   # para Ollama (gratis, local)

Uso:
    python pipeline.py                                   # todos los casos con claude-sonnet-4-6
    python pipeline.py --caso math                       # solo matemáticas
    python pipeline.py --modelo gemini-2.0-flash         # usa Gemini (gratis)
    python pipeline.py --modelo llama3.1:8b              # usa Ollama local (gratis)
    python pipeline.py --modelo claude-haiku-4-5-20251001  # usa Haiku (barato)
    python pipeline.py --comparar --caso math            # compara todos los modelos en un caso
    python pipeline.py --verbose                         # muestra prompts y JSON completo
    python pipeline.py --generar-plantilla-humano         # genera CSV de ejemplo (OE7)
    python pipeline.py --validar-humano <ruta.csv>        # Kappa de Cohen / F1-Score IA vs. humano (OE7)

Modelos disponibles (gratis/baratos):
    ┌─────────────────────────────────────┬───────────────────────────────────────┐
    │ Modelo                              │ Costo                                 │
    ├─────────────────────────────────────┼───────────────────────────────────────┤
    │ gemini-2.0-flash                    │ GRATIS hasta 1 500 req/día            │
    │ gemini-1.5-flash                    │ GRATIS hasta 1 500 req/día            │
    │ llama3.1:8b  (Ollama)               │ GRATIS (local, necesita Ollama)       │
    │ mistral:7b   (Ollama)               │ GRATIS (local, necesita Ollama)       │
    │ claude-haiku-4-5-20251001           │ ~$0.001/1K tokens (muy barato)        │
    │ claude-sonnet-4-6                   │ ~$0.015/1K tokens                     │
    └─────────────────────────────────────┴───────────────────────────────────────┘

Configurar claves en sa/.env:
    ANTHROPIC_API_KEY=sk-ant-...
    GEMINI_API_KEY=AIza...          # https://aistudio.google.com/apikey (gratis)
"""

import io
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from typing import Literal

from dotenv import load_dotenv

# Fuerza UTF-8 en la salida de consola (Windows cp1252 no soporta caracteres especiales)
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

# Carga claves desde sa/.env
# 21-sep-2026: Model_studie/ se movió DENTRO de sa/ (antes era carpeta hermana,
# fuera de cualquier repo git, lo que dejaba pipeline.py sin versionar) — el
# .env queda un solo nivel arriba ahora, no dos.
load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), "..", ".env"))

# ──────────────────────────────────────────────────────────────────────────────
# Tipos
# ──────────────────────────────────────────────────────────────────────────────

ExamType = Literal["math", "humanities", "general"]

@dataclass
class RubricItem:
    id: str
    name: str
    max_score: float
    description: str = ""
    reference_answer: str = ""

@dataclass
class GradingContext:
    assessment_title: str
    assessment_description: str
    course_name: str
    rubric: list[RubricItem]
    student_answer: str
    passing_percentage: float = 60.0
    system_prompt_override: str = ""
    extra_context: str = ""
    model: str = "claude-sonnet-4-6"
    temperature: float | None = None  # None = usar default por tipo

@dataclass
class CriterionResult:
    rubric_criteria_id: str
    score: float
    feedback: str
    chain_of_thought: str

@dataclass
class GradingResult:
    total_score: float
    max_score: float
    porcentaje: float
    nota: float
    general_feedback: str
    confidence_score: float
    exam_type: ExamType
    criteria: list[CriterionResult]
    model_used: str
    prompt_tokens: int
    completion_tokens: int
    execution_time_ms: int

# ──────────────────────────────────────────────────────────────────────────────
# Detección de tipo de examen
# ──────────────────────────────────────────────────────────────────────────────

MATH_KEYWORDS = [
    "cálculo", "calculo", "diferencial", "integral", "álgebra", "algebra",
    "ecuaciones", "matemática", "matematica", "trigonometría", "trigonometria",
    "derivada", "límite", "limite", "serie", "sucesión", "sucesion",
    "vectores", "matrices", "probabilidad", "estadística", "estadistica",
    "geometría", "geometria", "física", "fisica", "termodinámica", "termodinamica",
    "mecánica", "mecanica", "electromagnetismo", "química", "quimica",
]

HUMANITIES_KEYWORDS = [
    "filosofía", "filosofia", "antropología", "antropologia", "historia",
    "ética", "etica", "sociología", "sociologia", "psicología", "psicologia",
    "literatura", "arte", "cultura", "política", "politica", "economía", "economia",
    "derecho", "religión", "religion", "teología", "teologia", "pedagogía", "pedagogia",
    "comunicación", "comunicacion", "lingüística", "linguistica", "geografía", "geografia",
]

def detect_exam_type(title: str, description: str, course_name: str) -> ExamType:
    text = f"{title} {description} {course_name}".lower()
    math_score = sum(1 for kw in MATH_KEYWORDS if kw in text)
    hum_score  = sum(1 for kw in HUMANITIES_KEYWORDS if kw in text)
    if math_score > hum_score:
        return "math"
    if hum_score > math_score:
        return "humanities"
    return "general"

# ──────────────────────────────────────────────────────────────────────────────
# Escala de notas chilena 1.0 – 7.0
# ──────────────────────────────────────────────────────────────────────────────

def percentage_to_grade(percentage: float, passing_pct: float = 60.0) -> float:
    p = max(0.0, min(100.0, percentage))
    pp = max(1.0, min(99.0, passing_pct))
    if p <= pp:
        grade = 1.0 + (3.0 * p) / pp
    else:
        grade = 4.0 + (3.0 * (p - pp)) / (100.0 - pp)
    return round(max(1.0, min(7.0, grade)), 1)

# ──────────────────────────────────────────────────────────────────────────────
# Construcción de prompts
# ──────────────────────────────────────────────────────────────────────────────

DEFAULT_TEMPERATURE: dict[ExamType, float] = {
    "math": 0.1,
    "humanities": 0.3,
    "general": 0.2,
}

def build_system_prompt(exam_type: ExamType) -> str:
    shared = (
        "Eres un corrector de pruebas universitarias experto. Tu tarea es evaluar "
        "la respuesta de un estudiante según la rúbrica proporcionada. Debes ser "
        "justo, preciso y dar retroalimentación constructiva en español."
    )
    if exam_type == "math":
        return f"""{shared}

MODO: Evaluación matemática/científica
- Verifica paso a paso los procedimientos matemáticos
- El proceso importa tanto como el resultado final: asigna puntaje parcial cuando el método es correcto aunque el resultado final sea erróneo
- Identifica errores aritméticos vs errores conceptuales (los conceptuales penalizan más)
- Valora la notación correcta, la organización lógica y la justificación de cada paso
- Para cálculo diferencial/integral: verifica reglas de derivación/integración, condiciones de contorno, simplificación
- Sé riguroso y preciso en tu análisis"""

    if exam_type == "humanities":
        return f"""{shared}

MODO: Evaluación de humanidades/ciencias sociales
- Evalúa la profundidad conceptual y la comprensión de ideas centrales
- Valora la calidad argumentativa: tesis clara, argumentos coherentes, evidencias pertinentes
- Considera el uso apropiado de vocabulario especializado y autores/teorías relevantes
- Para filosofía: evalúa rigor lógico, comprensión de corrientes filosóficas, análisis crítico
- Para historia/antropología: contextualización, manejo de fuentes, análisis multicausal
- Aprecia la originalidad del pensamiento y la capacidad de síntesis"""

    return f"""{shared}

MODO: Evaluación general
- Evalúa tanto el contenido como la forma de presentar las respuestas
- Valora la comprensión de conceptos clave, la claridad y la organización
- Asigna puntaje parcial cuando hay comprensión parcial
- Da retroalimentación específica y constructiva"""


def build_user_prompt(ctx: GradingContext, exam_type: ExamType) -> str:
    criteria_list = "\n\n".join(
        f"CRITERIO {i+1}:\n"
        f"ID: {c.id}\n"
        f"Nombre: {c.name}\n"
        f"Descripción: {c.description or 'Sin descripción'}\n"
        f"Respuesta de referencia: {c.reference_answer or 'Sin respuesta de referencia'}\n"
        f"Puntaje máximo: {c.max_score}"
        for i, c in enumerate(ctx.rubric)
    )
    type_label = {"math": "matemática/científica", "humanities": "humanidades/ciencias sociales", "general": "general"}[exam_type]

    prompt = f"""EVALUACIÓN: {ctx.assessment_title}
CURSO: {ctx.course_name}
TIPO DE PRUEBA: {type_label}
DESCRIPCIÓN: {ctx.assessment_description or 'Sin descripción'}

=== RÚBRICA DE EVALUACIÓN ===
{criteria_list}

=== RESPUESTA DEL ESTUDIANTE ===
{ctx.student_answer}

=== INSTRUCCIONES ===
Evalúa la respuesta del estudiante para CADA criterio de la rúbrica. Para cada criterio debes:
1. Analizar si la respuesta cumple con lo que se pide (razonamiento detallado)
2. Asignar un puntaje entre 0 y el máximo del criterio (pueden ser decimales)
3. Dar retroalimentación específica y constructiva

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{{
  "criterios": [
    {{
      "id": "<ID exacto del criterio>",
      "razonamiento": "<análisis paso a paso de la respuesta para este criterio>",
      "puntaje": <número entre 0 y el máximo>,
      "feedback": "<retroalimentación para el estudiante>"
    }}
  ],
  "retroalimentacion_general": "<comentario global sobre el desempeño del estudiante>",
  "confianza": <número entre 0 y 1 indicando tu confianza en la evaluación>
}}"""

    if ctx.extra_context.strip():
        prompt += f"\n\n=== INSTRUCCIONES ADICIONALES ===\n{ctx.extra_context.strip()}"

    return prompt

# ──────────────────────────────────────────────────────────────────────────────
# Abstracción de proveedor — llama al modelo correcto según el nombre
# ──────────────────────────────────────────────────────────────────────────────

def _detect_provider(model: str) -> str:
    """Infiere el proveedor desde el nombre del modelo."""
    if model.startswith("claude-"):
        return "anthropic"
    if model.startswith("gemini-") or model.startswith("models/gemini"):
        return "gemini"
    # cualquier otra cosa → Ollama (llama3.1:8b, mistral:7b, phi3:mini, etc.)
    return "ollama"


def call_model(
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    max_tokens: int = 4096,
    verbose: bool = False,
) -> tuple[str, int, int]:
    """
    Llama al modelo indicado y devuelve (texto, tokens_entrada, tokens_salida).
    Soporta: Anthropic Claude, Google Gemini, Ollama (local).
    """
    provider = _detect_provider(model)

    if verbose:
        print(f"\n  Proveedor      : {provider}")

    # ── Anthropic ────────────────────────────────────────────────────────────
    if provider == "anthropic":
        import anthropic as _anthropic
        client = _anthropic.Anthropic()
        response = client.messages.create(
            model=model,
            max_tokens=max_tokens,
            temperature=temperature,
            system=system_prompt,
            messages=[{"role": "user", "content": user_prompt}],
        )
        text = response.content[0].text if response.content else ""
        return text, response.usage.input_tokens, response.usage.output_tokens

    # ── Google Gemini ─────────────────────────────────────────────────────────
    if provider == "gemini":
        try:
            import google.generativeai as genai
        except ImportError:
            raise ImportError(
                "Instala google-generativeai:  pip install google-generativeai\n"
                "Luego agrega GEMINI_API_KEY en sa/.env  (obtén una gratis en https://aistudio.google.com/apikey)"
            )
        api_key = os.environ.get("GEMINI_API_KEY", "")
        if not api_key:
            raise ValueError(
                "GEMINI_API_KEY no configurada.\n"
                "Agrégala en sa/.env:  GEMINI_API_KEY=AIza...\n"
                "Obtén una gratis en: https://aistudio.google.com/apikey"
            )
        genai.configure(api_key=api_key)
        gemini_model = genai.GenerativeModel(
            model,
            system_instruction=system_prompt,
        )
        response = gemini_model.generate_content(
            user_prompt,
            generation_config=genai.GenerationConfig(
                temperature=temperature,
                max_output_tokens=max_tokens,
            ),
        )
        text = response.text
        usage = response.usage_metadata
        return text, getattr(usage, "prompt_token_count", 0), getattr(usage, "candidates_token_count", 0)

    # ── Ollama (OpenAI-compatible) ────────────────────────────────────────────
    if provider == "ollama":
        try:
            from openai import OpenAI
        except ImportError:
            raise ImportError(
                "Instala openai:  pip install openai\n"
                "También necesitas Ollama corriendo localmente: https://ollama.ai\n"
                "Descarga un modelo:  ollama pull llama3.1:8b"
            )
        ollama_url = os.environ.get("OLLAMA_URL", "http://localhost:11434/v1")
        client = OpenAI(base_url=ollama_url, api_key="ollama")
        response = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=temperature,
            max_tokens=max_tokens,
        )
        text = response.choices[0].message.content or ""
        usage = response.usage
        in_tok  = usage.prompt_tokens if usage else 0
        out_tok = usage.completion_tokens if usage else 0
        return text, in_tok, out_tok

    raise ValueError(f"Proveedor desconocido para modelo: {model}")


# ──────────────────────────────────────────────────────────────────────────────
# Estimación de costo (aproximada)
# ──────────────────────────────────────────────────────────────────────────────

COST_PER_1K: dict[str, tuple[float, float]] = {
    # modelo: (usd/1K tokens entrada, usd/1K tokens salida)
    "claude-opus-4-8":           (0.015, 0.075),
    "claude-sonnet-4-6":         (0.003, 0.015),
    "claude-haiku-4-5-20251001": (0.0008, 0.004),
    "gemini-2.0-flash":          (0.0,   0.0),   # gratis en free tier
    "gemini-1.5-flash":          (0.0,   0.0),   # gratis en free tier
}

def estimate_cost(model: str, in_tokens: int, out_tokens: int) -> str:
    key = model.lower()
    if key in COST_PER_1K:
        in_cost, out_cost = COST_PER_1K[key]
        total = (in_tokens / 1000 * in_cost) + (out_tokens / 1000 * out_cost)
        if total == 0.0:
            return "GRATIS"
        return f"~${total:.5f} USD"
    if _detect_provider(model) == "ollama":
        return "GRATIS (local)"
    return "n/d"


# ──────────────────────────────────────────────────────────────────────────────
# Grader principal
# ──────────────────────────────────────────────────────────────────────────────

def grade_submission(ctx: GradingContext, verbose: bool = False) -> GradingResult:
    start_ms = time.time() * 1000

    exam_type = detect_exam_type(ctx.assessment_title, ctx.assessment_description, ctx.course_name)
    temperature = ctx.temperature if ctx.temperature is not None else DEFAULT_TEMPERATURE[exam_type]
    system_prompt = ctx.system_prompt_override.strip() or build_system_prompt(exam_type)
    user_prompt = build_user_prompt(ctx, exam_type)

    if verbose:
        print(f"\n{'='*60}")
        print(f"Tipo detectado : {exam_type}")
        print(f"Modelo         : {ctx.model}")
        print(f"Temperatura    : {temperature}")
        print(f"{'='*60}")
        print("\n--- SYSTEM PROMPT ---")
        print(system_prompt[:400], "..." if len(system_prompt) > 400 else "")
        print("\n--- USER PROMPT (primeras 600 chars) ---")
        print(user_prompt[:600], "..." if len(user_prompt) > 600 else "")

    raw_text, in_tok, out_tok = call_model(
        model=ctx.model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        verbose=verbose,
    )

    if verbose:
        print("\n--- RESPUESTA RAW ---")
        print(raw_text[:1000], "..." if len(raw_text) > 1000 else "")

    # Extrae JSON (puede venir dentro de ```json ... ```)
    json_match = re.search(r"```json\s*([\s\S]*?)```", raw_text) or re.search(r"```\s*([\s\S]*?)```", raw_text)
    json_text = (json_match.group(1) if json_match else raw_text).strip()

    try:
        parsed = json.loads(json_text)
    except json.JSONDecodeError as e:
        raise ValueError(f"El modelo devolvió JSON inválido: {e}\n\nTexto recibido:\n{raw_text[:500]}") from e

    # Mapea resultados a criterios
    max_score = sum(c.max_score for c in ctx.rubric)
    total_score = 0.0
    criteria_results: list[CriterionResult] = []

    for rubric_item in ctx.rubric:
        match = next((c for c in parsed.get("criterios", []) if c.get("id") == rubric_item.id), None)
        if not match:
            print(f"  [!] Criterio '{rubric_item.id}' no encontrado en la respuesta del modelo")
            continue
        score = max(0.0, min(rubric_item.max_score, float(match.get("puntaje", 0))))
        total_score += score
        criteria_results.append(CriterionResult(
            rubric_criteria_id=rubric_item.id,
            score=score,
            feedback=match.get("feedback", ""),
            chain_of_thought=match.get("razonamiento", ""),
        ))

    porcentaje = (total_score / max_score * 100) if max_score > 0 else 0.0
    nota = percentage_to_grade(porcentaje, ctx.passing_percentage)
    exec_ms = int(time.time() * 1000 - start_ms)

    return GradingResult(
        total_score=round(total_score, 2),
        max_score=max_score,
        porcentaje=round(porcentaje, 2),
        nota=nota,
        general_feedback=parsed.get("retroalimentacion_general", ""),
        confidence_score=max(0.0, min(1.0, float(parsed.get("confianza", 0.8)))),
        exam_type=exam_type,
        criteria=criteria_results,
        model_used=ctx.model,
        prompt_tokens=in_tok,
        completion_tokens=out_tok,
        execution_time_ms=exec_ms,
    )

# ──────────────────────────────────────────────────────────────────────────────
# Impresión de resultados
# ──────────────────────────────────────────────────────────────────────────────

def print_result(result: GradingResult, label: str = "") -> None:
    sep = "-" * 60
    cost = estimate_cost(result.model_used, result.prompt_tokens, result.completion_tokens)
    print(f"\n{'='*60}")
    if label:
        print(f"  CASO: {label}")
    print(f"  Tipo de examen : {result.exam_type}")
    print(f"  Modelo         : {result.model_used}")
    print(f"  Tiempo         : {result.execution_time_ms} ms")
    print(f"  Tokens (in/out): {result.prompt_tokens} / {result.completion_tokens}")
    print(f"  Costo estimado : {cost}")
    print(sep)
    print(f"  PUNTAJE TOTAL  : {result.total_score} / {result.max_score}")
    print(f"  PORCENTAJE     : {result.porcentaje:.1f}%")
    nota_color = "\033[92m" if result.nota >= 4 else "\033[91m"
    reset = "\033[0m"
    print(f"  NOTA FINAL     : {nota_color}{result.nota}{reset}  ({'APROBADO' if result.nota >= 4 else 'REPROBADO'})")
    print(f"  CONFIANZA IA   : {result.confidence_score*100:.0f}%")
    print(sep)
    print("  PUNTAJES POR CRITERIO:")
    max_per = result.max_score / max(len(result.criteria), 1)
    for cr in result.criteria:
        filled = min(int(cr.score), 10)
        bar = "#" * filled + "." * max(0, int(max_per) - filled)
        print(f"    [{cr.rubric_criteria_id}]  {cr.score:.1f} pts  [{bar}]")
        print(f"         -> {cr.feedback[:120]}{'...' if len(cr.feedback) > 120 else ''}")
    print(sep)
    print("  RETROALIMENTACION GENERAL:")
    for line in result.general_feedback.split(". "):
        if line.strip():
            print(f"    * {line.strip()}.")
    print()


def print_comparison_table(results: list[tuple[str, GradingResult | Exception]]) -> None:
    """Muestra tabla comparativa entre modelos."""
    print(f"\n{'='*70}")
    print("  TABLA COMPARATIVA DE MODELOS")
    print(f"{'='*70}")
    print(f"  {'Modelo':<36} {'Nota':>6} {'%':>7} {'Tiempo':>9} {'Costo':>18}")
    print(f"  {'-'*36} {'-'*6} {'-'*7} {'-'*9} {'-'*18}")
    for model_name, result in results:
        if isinstance(result, Exception):
            short = model_name[:34]
            print(f"  {short:<36} {'ERROR':>6}                    {str(result)[:20]}")
        else:
            cost = estimate_cost(result.model_used, result.prompt_tokens, result.completion_tokens)
            color = "\033[92m" if result.nota >= 4 else "\033[91m"
            reset = "\033[0m"
            short = model_name[:34]
            print(f"  {short:<36} {color}{result.nota:>6}{reset} {result.porcentaje:>6.1f}% {result.execution_time_ms:>7}ms {cost:>18}")
    print(f"{'='*70}\n")


# ──────────────────────────────────────────────────────────────────────────────
# CASOS DE PRUEBA
# ──────────────────────────────────────────────────────────────────────────────

def caso_matematicas() -> GradingContext:
    """
    Prueba de Cálculo II — respuesta con método correcto pero error aritmético.
    Espera: puntaje parcial alto (proceso bien, resultado final mal).
    """
    return GradingContext(
        assessment_title="Prueba 1 — Cálculo Diferencial e Integral",
        assessment_description="Evaluación de derivadas, integrales y aplicaciones",
        course_name="Cálculo II — Ingeniería Civil",
        passing_percentage=60,
        rubric=[
            RubricItem(
                id="P1",
                name="Derivada de función compuesta",
                max_score=10,
                description="Aplica correctamente la regla de la cadena",
                reference_answer="f(x) = sin(x²+1) → f'(x) = cos(x²+1)·2x. Usando regla de la cadena: derivada exterior × derivada interior.",
            ),
            RubricItem(
                id="P2",
                name="Integral definida",
                max_score=10,
                description="Calcula la integral definida de 0 a 1 de x² correctamente",
                reference_answer="Integral de 0 a 1 de x² dx = [x³/3] de 0 a 1 = 1/3 - 0 = 1/3 aprox 0.333",
            ),
            RubricItem(
                id="P3",
                name="Interpretación geométrica",
                max_score=5,
                description="Explica qué representa la integral en términos de área bajo la curva",
                reference_answer="La integral definida representa el área bajo la curva f(x)=x² entre x=0 y x=1, que es positiva y vale 1/3.",
            ),
        ],
        student_answer="""
P1: Derivada de f(x) = sin(x^2 + 1)

Usando regla de la cadena: si f(x) = sin(u) donde u = x^2 + 1
  f'(x) = cos(u) * u'
  u' = 2x
  Por lo tanto f'(x) = cos(x^2 + 1) * 2x

(Nota: cometí un error al final → escribí 2x^2 en vez de 2x)
Resultado: f'(x) = 2x^2 * cos(x^2 + 1)   <- ERROR en el último paso

P2: Integral de 0 a 1 de x^2 dx

Antiderivada de x^2 es x^3/3
Evalúo en los límites: [x^3/3] de 0 a 1
= (1)^3/3 - (0)^3/3
= 1/3 - 0
= 1/3

P3: La integral definida de 0 a 1 de x^2 dx representa el área de la región comprendida entre
la curva y=x^2, el eje x, y las rectas verticales x=0 y x=1.
Como la función es positiva en ese intervalo, el valor 1/3 es exactamente esa área.
""",
    )


def caso_humanidades() -> GradingContext:
    """
    Prueba de Antropología — respuesta que cita autores correctos pero le falta
    profundidad en uno de los criterios.
    Espera: nota media-alta con retroalimentación sobre profundidad conceptual.
    """
    return GradingContext(
        assessment_title="Prueba Parcial 1 — Teorías Antropológicas",
        assessment_description="Evaluación sobre corrientes clásicas y contemporáneas de la antropología",
        course_name="Antropología Cultural — Sociología",
        passing_percentage=60,
        rubric=[
            RubricItem(
                id="C1",
                name="Comprensión del evolucionismo cultural",
                max_score=10,
                description="Explica los postulados centrales de Morgan y Tylor",
                reference_answer="Morgan propuso etapas fijas (salvajismo, barbarie, civilización). Tylor definió cultura como 'todo complejo que incluye conocimiento, arte, moral, ley...'. Ambos asumían progreso unilineal.",
            ),
            RubricItem(
                id="C2",
                name="Crítica al evolucionismo: Boas y el particularismo histórico",
                max_score=10,
                description="Explica cómo Boas critica el evolucionismo y propone el relativismo cultural",
                reference_answer="Boas rechazó el evolucionismo unilineal. Propuso estudiar cada cultura en su propio contexto (particularismo histórico). El concepto de 'cultura' como plural y específico. Difusionismo como alternativa.",
            ),
            RubricItem(
                id="C3",
                name="Aplicación a un caso contemporáneo",
                max_score=5,
                description="Aplica las teorías a un ejemplo actual y argumenta con coherencia",
                reference_answer="Ejemplo válido: debates sobre 'modernización' de pueblos indígenas como eco del evolucionismo. Respuesta boasiana: respetar prácticas propias de cada cultura sin jerarquías.",
            ),
        ],
        student_answer="""
1. El evolucionismo cultural fue una corriente del siglo XIX representada por Lewis Henry Morgan
   y Edward Tylor. Morgan estableció una secuencia de desarrollo de las sociedades humanas en tres
   etapas: salvajismo, barbarie y civilización, basándose en criterios tecnológicos y económicos.
   Tylor por su parte definió la cultura de manera inclusiva como ese todo complejo que incluye
   el conocimiento, las creencias, el arte, la moral, las costumbres y cualquier otra capacidad
   adquirida por el ser humano en sociedad.

   Ambos autores compartían la idea de que todas las culturas seguían el mismo camino evolutivo
   y que las sociedades occidentales representaban el estadío más avanzado.

2. Franz Boas fue el principal crítico del evolucionismo desde el particularismo histórico.
   Boas sostenía que cada cultura debe ser entendida en sus propios términos históricos y
   geográficos, sin compararlas con una escala de progreso universal.

   Boas realizó trabajo de campo intensivo con grupos indígenas del noroeste de América del Norte
   y demostró que rasgos culturales similares podían tener orígenes históricos completamente
   distintos (difusión vs. evolución paralela). Su concepto de relativismo cultural fue central.

3. No estoy muy seguro de cómo aplicar esto a un caso contemporáneo.
   Quizás podría decirse que cuando los países desarrollados imponen modelos económicos a países
   subdesarrollados están reproduciendo una lógica evolucionista. Pero no tengo más argumentos
   claros para desarrollar esto.
""",
    )


def caso_general() -> GradingContext:
    """
    Caso con prompt del sistema personalizado — simula configuración del profesor.
    """
    return GradingContext(
        assessment_title="Control de Lectura — El Principito",
        assessment_description="Comprensión lectora y análisis literario básico",
        course_name="Literatura Introductoria",
        passing_percentage=55,
        system_prompt_override=(
            "Eres un corrector amable para estudiantes de primer año universitario. "
            "Valoriza el esfuerzo y da retroalimentación motivadora. "
            "El curso es introductorio: no exijas profundidad académica excesiva."
        ),
        extra_context="Esta es la primera evaluación del semestre. Los estudiantes leyeron el texto por primera vez.",
        rubric=[
            RubricItem(id="L1", name="Identificación del tema central", max_score=5,
                       reference_answer="La amistad, la pérdida de la inocencia adulta, la importancia de 'lo esencial'."),
            RubricItem(id="L2", name="Análisis de un personaje", max_score=5,
                       reference_answer="El principito: curiosidad, pureza, amor. El aviador: adulto que recupera la niñez interior."),
        ],
        student_answer="""
El Principito habla sobre la amistad y lo importante que es ver con el corazón y no solo con los ojos.
El personaje principal es un niño que viene de un planeta pequeño y conoce a diferentes personas raras
que representan defectos de los adultos. Al final se hace amigo del aviador y del zorro.

El principito es tierno y curioso, siempre hace preguntas. El zorro le enseña que "lo esencial es
invisible a los ojos" que creo que es el mensaje más importante del libro.
""",
    )


# ──────────────────────────────────────────────────────────────────────────────
# Modelos para comparación
# ──────────────────────────────────────────────────────────────────────────────

COMPARISON_MODELS = [
    # (id del modelo, etiqueta amigable)
    ("claude-haiku-4-5-20251001", "Claude Haiku 4.5  [barato]"),
    ("gemini-2.0-flash",          "Gemini 2.0 Flash  [GRATIS]"),
    ("llama3.1:8b",               "LLaMA 3.1 8B      [GRATIS local]"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Validación IA vs. Humano — Kappa de Cohen / F1-Score (OE7)
# ──────────────────────────────────────────────────────────────────────────────
# 21-sep-2026: harness dejado listo en paralelo a que llegue el dataset
# anonimizado (Raimundo lo va a mandar por Slack — dos cursos distintos —
# ver ../sa/CLAUDE.md). Todavía NO se puede calcular Kappa/F1 real: los 8
# CamScanner de SA/pruebas/ traen nombre y RUT real del alumno en el
# encabezado y no hay autorización para usarlos tal cual (confirmado en
# reunión 21-ago-2026). Este bloque solo deja la estructura lista:
#   --generar-plantilla-humano   genera un CSV de ejemplo con las columnas
#                                 exactas que se necesitan (para mandárselo
#                                 a quien prepare/anonimice el dataset real)
#   --validar-humano <ruta.csv>  carga ese CSV y calcula Kappa de Cohen y
#                                 F1-Score de verdad, una vez que el dataset
#                                 exista.
# No depende de ninguna librería nueva (csv es de la librería estándar) ni
# de scikit-learn — Kappa y F1 están implementados a mano abajo.

DATASET_DIR = os.path.join(os.path.dirname(__file__), "dataset_humano")
PLANTILLA_PATH = os.path.join(DATASET_DIR, "plantilla_notas_humano_vs_ia.csv")
DATASET_DEFAULT_PATH = os.path.join(DATASET_DIR, "notas_humano_vs_ia.csv")

# Una fila por criterio corregido, más una fila "TOTAL" por entrega con la
# nota completa — así el harness puede reportar Kappa/F1 tanto a nivel de
# entrega completa como desglosado por criterio de la rúbrica.
CSV_COLUMNS = [
    "submission_id",   # id anónimo de la entrega (NUNCA nombre/RUT real)
    "curso",           # para poder filtrar/segmentar por math/humanities/general
    "criterio_id",     # id del criterio de la rúbrica, o "TOTAL" para la nota completa
    "puntaje_humano",  # puntaje que asignó el profesor para ese criterio (o el total)
    "puntaje_ia",      # puntaje que asignó la IA para ese mismo criterio (o el total)
    "puntaje_maximo",  # puntaje máximo posible de ese criterio (o el total de la evaluación)
]


@dataclass
class ComparisonRecord:
    submission_id: str
    curso: str
    criterio_id: str
    puntaje_humano: float
    puntaje_ia: float
    puntaje_maximo: float


def generar_plantilla_csv(path: str = PLANTILLA_PATH) -> str:
    """Genera un CSV de ejemplo con el formato exacto que espera --validar-humano.
    Pensado para mandárselo a quien prepare/anonimice el dataset real (Raimundo)
    en vez de tener que explicarle el formato a mano."""
    import csv
    os.makedirs(os.path.dirname(path), exist_ok=True)
    ejemplo = [
        {"submission_id": "sub_001", "curso": "Cálculo II", "criterio_id": "P1", "puntaje_humano": 8, "puntaje_ia": 7.5, "puntaje_maximo": 10},
        {"submission_id": "sub_001", "curso": "Cálculo II", "criterio_id": "P2", "puntaje_humano": 10, "puntaje_ia": 10, "puntaje_maximo": 10},
        {"submission_id": "sub_001", "curso": "Cálculo II", "criterio_id": "TOTAL", "puntaje_humano": 18, "puntaje_ia": 17.5, "puntaje_maximo": 25},
        {"submission_id": "sub_002", "curso": "Antropología Cultural", "criterio_id": "TOTAL", "puntaje_humano": 15, "puntaje_ia": 16, "puntaje_maximo": 25},
    ]
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(ejemplo)
    return path


def cargar_dataset_csv(path: str) -> list[ComparisonRecord]:
    import csv
    registros: list[ComparisonRecord] = []
    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        faltantes = [c for c in CSV_COLUMNS if c not in (reader.fieldnames or [])]
        if faltantes:
            raise ValueError(
                f"Al CSV '{path}' le faltan columnas: {', '.join(faltantes)}. "
                f"Columnas esperadas: {', '.join(CSV_COLUMNS)}. "
                f"Corré --generar-plantilla-humano para ver un ejemplo."
            )
        for row in reader:
            registros.append(ComparisonRecord(
                submission_id=row["submission_id"],
                curso=row["curso"],
                criterio_id=row["criterio_id"],
                puntaje_humano=float(row["puntaje_humano"]),
                puntaje_ia=float(row["puntaje_ia"]),
                puntaje_maximo=float(row["puntaje_maximo"]),
            ))
    return registros


def _a_categorias_aprobado(registros: list["ComparisonRecord"], passing_pct: float = 60.0) -> tuple[list[int], list[int]]:
    """Convierte puntajes continuos a etiquetas binarias aprobado/reprobado
    (1/0) — Kappa y F1 clásicos se definen sobre clases discretas, no sobre
    notas continuas."""
    humano, ia = [], []
    for r in registros:
        pct_h = (r.puntaje_humano / r.puntaje_maximo * 100) if r.puntaje_maximo else 0.0
        pct_i = (r.puntaje_ia / r.puntaje_maximo * 100) if r.puntaje_maximo else 0.0
        humano.append(1 if pct_h >= passing_pct else 0)
        ia.append(1 if pct_i >= passing_pct else 0)
    return humano, ia


def cohen_kappa(y1: list[int], y2: list[int]) -> float:
    """Kappa de Cohen, implementado a mano (sin dependencia de scikit-learn,
    para no agregar otra librería solo para esto). Funciona con cualquier
    número de categorías discretas, no solo binarias."""
    if len(y1) != len(y2):
        raise ValueError("Los dos vectores de etiquetas deben tener el mismo largo")
    n = len(y1)
    if n == 0:
        return float("nan")
    categorias = sorted(set(y1) | set(y2))
    idx = {c: i for i, c in enumerate(categorias)}
    k = len(categorias)
    matriz = [[0] * k for _ in range(k)]
    for a, b in zip(y1, y2):
        matriz[idx[a]][idx[b]] += 1
    po = sum(matriz[i][i] for i in range(k)) / n
    fila_tot = [sum(matriz[i]) for i in range(k)]
    col_tot = [sum(matriz[i][j] for i in range(k)) for j in range(k)]
    pe = sum(fila_tot[i] * col_tot[i] for i in range(k)) / (n * n)
    if pe == 1.0:
        return 1.0
    return (po - pe) / (1 - pe)


def f1_score_binario(y_true: list[int], y_pred: list[int], clase_positiva: int = 1) -> dict[str, float]:
    """F1-Score (junto a precisión y recall) para la clase positiva, implementado
    a mano. Pensado para el caso binario aprobado/reprobado que usa este harness."""
    tp = sum(1 for t, p in zip(y_true, y_pred) if t == clase_positiva and p == clase_positiva)
    fp = sum(1 for t, p in zip(y_true, y_pred) if t != clase_positiva and p == clase_positiva)
    fn = sum(1 for t, p in zip(y_true, y_pred) if t == clase_positiva and p != clase_positiva)
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return {"precision": precision, "recall": recall, "f1": f1, "tp": tp, "fp": fp, "fn": fn}


def interpretar_kappa(kappa: float) -> str:
    """Escala estándar de Landis & Koch (1977) para interpretar Kappa de Cohen."""
    if kappa < 0:
        return "sin acuerdo"
    if kappa < 0.20:
        return "acuerdo insignificante"
    if kappa < 0.40:
        return "acuerdo bajo"
    if kappa < 0.60:
        return "acuerdo moderado"
    if kappa < 0.80:
        return "acuerdo sustancial"
    return "acuerdo casi perfecto"


def validar_contra_humano(path: str, passing_pct: float = 60.0) -> None:
    """Modo --validar-humano: carga el CSV con notas humano vs. IA, calcula
    Kappa de Cohen y F1-Score (sobre aprobado/reprobado) y muestra un reporte.
    Corre tanto sobre el TOTAL de cada entrega como por criterio individual
    (filas con criterio_id != 'TOTAL'), por separado."""
    registros = cargar_dataset_csv(path)
    if not registros:
        print(f"[!] El dataset '{path}' está vacío.")
        return

    totales = [r for r in registros if r.criterio_id.upper() == "TOTAL"]
    por_criterio = [r for r in registros if r.criterio_id.upper() != "TOTAL"]

    print(f"\n{'='*60}")
    print("  VALIDACION IA vs. HUMANO — Kappa de Cohen / F1-Score (OE7)")
    print(f"{'='*60}")
    print(f"  Dataset: {path}")
    print(f"  Registros totales: {len(registros)}  (TOTAL: {len(totales)}, por criterio: {len(por_criterio)})")
    print(f"  Umbral de aprobación: {passing_pct}%")

    for etiqueta, subset in (("Por entrega (TOTAL)", totales), ("Por criterio", por_criterio)):
        if not subset:
            continue
        humano, ia = _a_categorias_aprobado(subset, passing_pct)
        kappa = cohen_kappa(humano, ia)
        f1 = f1_score_binario(humano, ia)
        acuerdo_simple = sum(1 for h, i in zip(humano, ia) if h == i) / len(humano)
        print(f"\n  -- {etiqueta} (n={len(subset)}) --")
        print(f"     Acuerdo simple      : {acuerdo_simple*100:.1f}%")
        print(f"     Kappa de Cohen      : {kappa:.3f}  ({interpretar_kappa(kappa)})")
        print(f"     F1-Score (aprobado) : {f1['f1']:.3f}   (precisión {f1['precision']:.3f}, recall {f1['recall']:.3f})")
        print(f"     TP={f1['tp']}  FP={f1['fp']}  FN={f1['fn']}")

    print(f"\n{'='*60}\n")


# ──────────────────────────────────────────────────────────────────────────────
# Main
# ──────────────────────────────────────────────────────────────────────────────

def main():
    args = sys.argv[1:]
    verbose  = "--verbose" in args or "-v" in args
    comparar = "--comparar" in args or "-c" in args

    filtro = None
    if "--caso" in args:
        idx = args.index("--caso")
        if idx + 1 < len(args):
            filtro = args[idx + 1].lower()

    modelo_override = None
    if "--modelo" in args:
        idx = args.index("--modelo")
        if idx + 1 < len(args):
            modelo_override = args[idx + 1]

    # --- Modos OE7 (Kappa/F1 IA vs. humano) — no necesitan API key, se
    # resuelven antes de cualquier chequeo de ANTHROPIC_API_KEY y no tocan
    # el loop de casos de más abajo. ---
    if "--generar-plantilla-humano" in args:
        ruta = generar_plantilla_csv()
        print(f"\n[OK] Plantilla generada en: {ruta}")
        print("Mandale esta plantilla (o la ruta del archivo) a quien prepare el dataset")
        print("anonimizado, para que sepa exactamente las columnas que se necesitan.\n")
        return

    if "--validar-humano" in args:
        idx = args.index("--validar-humano")
        ruta = args[idx + 1] if idx + 1 < len(args) else DATASET_DEFAULT_PATH
        if not os.path.exists(ruta):
            print(f"\n[!] No se encontró el dataset en: {ruta}")
            print("    Todavía no ha llegado el set de datos anonimizado (ver docs/TODO_DESARROLLO_ExamAI.md, OE7).")
            print("    Corré --generar-plantilla-humano para ver el formato CSV esperado,")
            print("    y una vez que llegue el dataset real corré:")
            print("    python pipeline.py --validar-humano <ruta_al_csv>\n")
            return
        validar_contra_humano(ruta)
        return

    casos = {
        "math": ("Cálculo II — Derivadas e Integrales", caso_matematicas),
        "hum":  ("Antropología Cultural — Teorías clásicas", caso_humanidades),
        "gen":  ("Literatura — El Principito (prompt personalizado)", caso_general),
    }

    # Verificar que al menos Anthropic esté disponible si se va a usar Claude
    api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    usando_claude = modelo_override is None or modelo_override.startswith("claude-") or comparar

    if usando_claude and (not api_key or api_key.strip() == ""):
        print("\n[!] ANTHROPIC_API_KEY no configurada.")
        print("   Edita sa/.env y agrega:  ANTHROPIC_API_KEY=sk-ant-...")
        print("   (Para usar solo Gemini o Ollama, agrega --modelo gemini-2.0-flash o --modelo llama3.1:8b)\n")
        # Solo salimos si el modelo elegido es Claude
        if modelo_override is None or modelo_override.startswith("claude-"):
            sys.exit(1)

    print("\n" + "#" * 60)
    print("  ExamAI — Pipeline Multi-Modelo")
    if comparar:
        print("  MODO: COMPARACION entre modelos")
    elif modelo_override:
        print(f"  MODELO: {modelo_override}")
    print("#" * 60)

    for key, (label, build_ctx) in casos.items():
        if filtro and filtro != key:
            continue

        print(f"\n>> Caso: {label}")

        if comparar:
            # Corre todos los modelos de comparación y muestra tabla
            results: list[tuple[str, GradingResult | Exception]] = []
            for model_id, model_label in COMPARISON_MODELS:
                print(f"   Probando {model_label}...", end=" ", flush=True)
                try:
                    ctx = build_ctx()
                    ctx.model = model_id
                    result = grade_submission(ctx, verbose=verbose)
                    print(f"Nota {result.nota}  ({result.execution_time_ms}ms)")
                    results.append((model_label, result))
                except Exception as e:
                    print(f"ERROR: {e}")
                    results.append((model_label, e))

            print_comparison_table(results)

            # También imprime detalle del primero que tuvo éxito
            for _, r in results:
                if isinstance(r, GradingResult):
                    print_result(r, f"{label} — {r.model_used}")
                    break
        else:
            # Corre un solo modelo
            try:
                ctx = build_ctx()
                if modelo_override:
                    ctx.model = modelo_override
                result = grade_submission(ctx, verbose=verbose)
                print_result(result, label)
            except KeyboardInterrupt:
                print("\nInterrumpido.")
                break
            except Exception as e:
                print(f"\n[ERROR] en caso '{key}': {e}")
                if verbose:
                    import traceback
                    traceback.print_exc()

    print("#" * 60)
    print("  Tests completados.")
    print("#" * 60 + "\n")


if __name__ == "__main__":
    main()

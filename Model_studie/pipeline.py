# -*- coding: utf-8 -*-
"""
Métricas de validación ExamAI — IA vs. nota humana (OE7)
========================================================
Calcula Kappa de Cohen y F1-Score comparando el puntaje que asignó la IA con
el puntaje humano (profesor/ayudante) sobre las mismas entregas.

26-sep-2026: este script tenía además una copia en Python del corrector
(prompts, detección de tipo de examen, llamadas a Claude/Gemini/Ollama y un
modo --comparar). Se eliminó: estaba desactualizada respecto a
src/lib/grader.ts (corregía texto en vez del PDF, con los prompts previos a la
corrección holística) y comparar modelos ahí mediría un sistema distinto al
que usa la app. El benchmark de modelos se hace con el mismo código de la app
(ver docs/TODO_DESARROLLO_ExamAI.md, P2) y este script queda solo para las
métricas.

Uso:
    python pipeline.py --generar-plantilla-humano    # genera un CSV de ejemplo con el formato esperado
    python pipeline.py --validar-humano <ruta.csv>   # Kappa de Cohen / F1-Score IA vs. humano

Sin dependencias externas: solo la librería estándar de Python.
"""

import io
import os
import sys
from dataclasses import dataclass

# Fuerza UTF-8 en la salida de consola (Windows cp1252 no soporta caracteres especiales)
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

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
            print("    Corré --generar-plantilla-humano para ver el formato CSV esperado,")
            print("    y una vez que exista el dataset real corré:")
            print("    python pipeline.py --validar-humano <ruta_al_csv>\n")
            return
        validar_contra_humano(ruta)
        return

    print(__doc__)


if __name__ == "__main__":
    main()

# Fase 3 (18-oct-2026): efecto de las herramientas de cálculo con el código de la
# app. Lee herramientas_app/resultados.jsonl (una fila por corrección: config
# "sin"/"con", corrida, examen, puntajes por subpregunta, total, nota, llamadas a
# herramientas, costo) y la referencia humana de datos/humano.csv.
#
# Mismas medidas que RESULTADOS.md §5 (contra la hoja original):
#   error por pregunta (P1 y P2, 6 pts c/u), % dentro de ±1, sesgo, error del
#   total (12 pts), nota dentro de ±0,5, Kappa y F1 de aprobado (nota >= 4,0),
#   y la variación del total entre corridas.
#
#   python herramientas_app.py
import csv, io, itertools, json, os, statistics as st

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
RES = os.path.join(BASE, 'herramientas_app', 'resultados.jsonl')

human = {}
with io.open(os.path.join(BASE, 'datos', 'humano.csv'), encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        human[r['examen']] = {'P1': float(r['P1_puntos']), 'P2': float(r['P2_puntos']),
                              'total': float(r['total_puntos']), 'nota': float(r['nota_final'])}

rows = [json.loads(l) for l in io.open(RES, encoding='utf-8') if l.strip()]
for r in rows:
    r['P1'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P1'))
    r['P2'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P2'))


def kappa_f1(pairs):
    """pairs: (ia_aprueba, humano_aprueba). Kappa de Cohen y F1 de la clase 'aprueba'."""
    n = len(pairs)
    a = sum(1 for x, y in pairs if x == y) / n
    pi, ph = sum(x for x, _ in pairs) / n, sum(y for _, y in pairs) / n
    pe = pi * ph + (1 - pi) * (1 - ph)
    k = (a - pe) / (1 - pe) if pe < 1 else 1.0
    tp = sum(1 for x, y in pairs if x and y)
    fp = sum(1 for x, y in pairs if x and not y)
    fn = sum(1 for x, y in pairs if not x and y)
    f1 = 2 * tp / (2 * tp + fp + fn) if tp + fp + fn else 1.0
    return k, f1


def run_metrics(rs):
    q_err = [abs(r[p] - human[r['examen']][p]) for r in rs for p in ('P1', 'P2')]
    return {
        'n': len(rs),
        'error_pregunta': st.mean(q_err),
        'dentro_1': sum(e <= 1 for e in q_err) / len(q_err),
        'sesgo_P1': st.mean(r['P1'] - human[r['examen']]['P1'] for r in rs),
        'sesgo_P2': st.mean(r['P2'] - human[r['examen']]['P2'] for r in rs),
        'sesgo_total': st.mean(r['total'] - human[r['examen']]['total'] for r in rs),
        'error_total': st.mean(abs(r['total'] - human[r['examen']]['total']) for r in rs),
        'nota_05': sum(abs(r['nota'] - human[r['examen']]['nota']) <= 0.5 for r in rs) / len(rs),
        'kappa_f1': kappa_f1([(r['nota'] >= 4.0, human[r['examen']]['nota'] >= 4.0) for r in rs]),
        'herramientas': st.mean(r['toolCalls'] for r in rs),
        'costo': st.mean(r['costUsd'] for r in rs),
        'segundos': st.mean(r['segundos'] for r in rs),
    }


summary = {}
for config in ('sin', 'con'):
    sel = [r for r in rows if r['config'] == config]
    runs = sorted({r['run'] for r in sel})
    per_run = {k: run_metrics([r for r in sel if r['run'] == k]) for k in runs}
    complete = [k for k in runs if per_run[k]['n'] == 8]
    # Variación entre corridas: diferencia absoluta media del total entre pares de corridas, por examen.
    deltas = []
    for code in human:
        totals = [r['total'] for r in sel if r['examen'] == code]
        deltas += [abs(a - b) for a, b in itertools.combinations(totals, 2)]
    # Promediando corridas: el puntaje medio de cada examen contra el humano.
    avg = []
    for code in human:
        ex = [r for r in sel if r['examen'] == code]
        if ex:
            avg.append({'examen': code, 'P1': st.mean(r['P1'] for r in ex), 'P2': st.mean(r['P2'] for r in ex), 'total': st.mean(r['total'] for r in ex)})
    summary[config] = {
        'corridas_completas': len(complete),
        'medias': {m: st.mean(per_run[k][m] for k in complete) for m in ('error_pregunta', 'dentro_1', 'sesgo_P1', 'sesgo_P2', 'sesgo_total', 'error_total', 'nota_05', 'herramientas', 'costo', 'segundos')} if complete else {},
        'kappa': [round(per_run[k]['kappa_f1'][0], 2) for k in complete],
        'f1': [round(per_run[k]['kappa_f1'][1], 2) for k in complete],
        'error_total_por_corrida': [round(per_run[k]['error_total'], 2) for k in complete],
        'cambio_medio_total': st.mean(deltas) if deltas else None,
        'cambio_max_total': max(deltas) if deltas else None,
        'error_pregunta_promediando': st.mean(abs(a[p] - human[a['examen']][p]) for a in avg for p in ('P1', 'P2')),
        'error_total_promediando': st.mean(abs(a['total'] - human[a['examen']]['total']) for a in avg),
    }

os.makedirs(os.path.join(BASE, 'datos'), exist_ok=True)
with io.open(os.path.join(BASE, 'datos', 'herramientas_app.csv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f)
    w.writerow(['config', 'corrida', 'examen', 'P1', 'P2', 'total', 'nota', 'humano_P1', 'humano_P2', 'humano_total', 'humano_nota', 'llamadas_herramientas', 'costo_usd', 'segundos'])
    for r in sorted(rows, key=lambda r: (r['config'], r['run'], r['examen'])):
        h = human[r['examen']]
        w.writerow([r['config'], r['run'], r['examen'], round(r['P1'], 2), round(r['P2'], 2), r['total'], r['nota'], h['P1'], h['P2'], h['total'], h['nota'], r['toolCalls'], round(r['costUsd'], 4), round(r['segundos'], 1)])

print(json.dumps(summary, indent=1, ensure_ascii=False))

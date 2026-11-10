# 09-nov-2026: análisis del experimento de prompts en Antropología Médica
# (experimento_antropologia.tmp.test.ts). Sin nota humana: no mide acierto,
# mide cuánto y en qué dirección cambia la corrección respecto de la base (A)
# y cuánto varía cada variante entre corridas.
#
#   python analizar_antropologia.py <corridas.json> <salida.md> [<salida.xlsx> <nombres.json>]
#
# corridas.json sale de exportar_quick.cjs con claves A, B, C, D. El .md no
# lleva nombres; el .xlsx opcional sí (va fuera del repo).
import json, sys, statistics as st
from itertools import combinations

data = json.load(open(sys.argv[1], encoding='utf-8'))
md_path = sys.argv[2]
xlsx_path = sys.argv[3] if len(sys.argv) > 3 else None
nombres = json.load(open(sys.argv[4], encoding='utf-8')) if len(sys.argv) > 4 else {}
KEYS = [k for k in 'ABCD' if k in data]
RUNS = 3
DESC = {
    'A': 'Base: guía General, un paso',
    'B': 'Guía Antropología, un paso',
    'C': 'Guía General, dos pasos (transcripción de prosa)',
    'D': 'Guía Antropología, dos pasos (transcripción de prosa)',
}

def f1(x): return f'{x:.1f}'.replace('.', ',')
def f2(x): return f'{x:.2f}'.replace('.', ',')
def f3(x): return f'{x:.3f}'.replace('.', ',')
def sg(x): return ('+' if x > 0 else '−' if x < 0 else '') + f2(abs(x))

# runs[k][file] = lista de corridas ok (en orden), hasta RUNS
runs, fails, costs, secs = {}, {}, {}, {}
for k in KEYS:
    runs[k], fails[k] = {}, 0
    costs[k], secs[k] = [], []
    for r in data[k]['runs']:
        if r['status'] != 'ok':
            fails[k] += 1
            continue
        lst = runs[k].setdefault(r['file'], [])
        if len(lst) < RUNS:
            lst.append(r)
            if r['cost'] is not None: costs[k].append(r['cost'])
            if r['seconds'] is not None: secs[k].append(r['seconds'])
files = sorted(set.intersection(*(set(f for f, l in runs[k].items() if l) for k in KEYS)))
qnames = [q['name'].replace('Pregunta ', 'P') for q in runs['A'][files[0]][0]['questions']]
qmax = [q['maxScore'] for q in runs['A'][files[0]][0]['questions']]

def mean_grade(k, f): return st.mean(r['grade'] for r in runs[k][f])
def mean_q(k, f, i): return st.mean((r['questions'][i]['score'] or 0) for r in runs[k][f])
def first(k, f): return runs[k][f][0]['grade']

def pairwise_abs(vals):
    ps = list(combinations(vals, 2))
    return st.mean(abs(a - b) for a, b in ps) if ps else 0.0

def spearman(x, y):
    def rank(v):
        o = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
        while i < len(o):
            j = i
            while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
            for t in range(i, j + 1): r[o[t]] = (i + j) / 2 + 1
            i = j + 1
        return r
    rx, ry = rank(x), rank(y)
    mx, my = st.mean(rx), st.mean(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = (sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry)) ** 0.5
    return num / den if den else float('nan')

def icc_a1(x, y):
    # ICC(A,1): acuerdo absoluto entre dos «evaluadores» (Shrout y Fleiss / McGraw y Wong).
    n, k = len(x), 2
    if n < 3: return float('nan')
    rows = list(zip(x, y)); gm = st.mean(x + y)
    msr = k * sum((st.mean(r) - gm) ** 2 for r in rows) / (n - 1)
    cm = [st.mean(x), st.mean(y)]
    msc = n * sum((c - gm) ** 2 for c in cm) / (k - 1)
    sse = sum((v - st.mean(r) - cm[j] + gm) ** 2 for r in rows for j, v in enumerate(r))
    mse = sse / ((n - 1) * (k - 1))
    return (msr - mse) / (msr + (k - 1) * mse + k * (msc - mse) / n)

lines = []
P = lines.append
P('# Experimento de prompts — Antropología Médica (lote 3 de 3)\n')
P(f'Generado con `sa/Model_studie/benchmark/analizar_antropologia.py`. {len(files)} exámenes de desarrollo, '
  f'hasta {RUNS} corridas válidas por examen y variante, Gemini 3.6 Flash, escala al 60 % (27 de 45 puntos = 4,0). '
  '**No hay nota humana**: estas cifras dicen cuánto cambia la corrección respecto de la base y cuánto varía entre corridas, '
  'no cuál variante acierta más.\n')
P('## Variantes\n')
P('| | Variante | Guía de la asignatura | Pasos |')
P('|---|---|---|---|')
for k in KEYS:
    P(f"| {k} | {DESC[k]} | {'Antropología' if data[k]['subject'] == 'antropologia' else 'General'} | {'dos (transcripción de prosa)' if data[k]['twoStep'] else 'uno'} |")
P('')

# Resumen por variante
P('## Resumen por variante\n')
P('Nota = promedio de las corridas de cada examen. «Cambio entre corridas» = diferencia absoluta media entre pares de corridas del mismo examen.\n')
P('| Variante | Corridas ok | Fallidas | Nota media | Mín–máx | Puntaje medio /45 | Cambio entre corridas (máx.) | Decisión de aprobar estable | Costo por corrección | Tiempo |')
P('|---|---|---|---|---|---|---|---|---|---|')
summary = {}
for k in KEYS:
    g = [mean_grade(k, f) for f in files]
    tot = [st.mean(r['total'] for r in runs[k][f]) for f in files]
    var = [pairwise_abs([r['grade'] for r in runs[k][f]]) for f in files]
    mx = max(max(r['grade'] for r in runs[k][f]) - min(r['grade'] for r in runs[k][f]) for f in files)
    stable = sum(1 for f in files if len({r['grade'] >= 3.95 for r in runs[k][f]}) == 1)
    nrun = sum(len(runs[k][f]) for f in files)
    summary[k] = dict(g=g, var=st.mean(var))
    P(f'| {k} | {nrun} | {fails[k]} | {f2(st.mean(g))} | {f1(min(g))}–{f1(max(g))} | {f1(st.mean(tot))} | {f2(st.mean(var))} ({f1(mx)}) | '
      f'{stable} de {len(files)} | US$ {f3(st.mean(costs[k]))} | {st.mean(secs[k]):.0f} s |')
P('')

# Contra la base
P('## Diferencia con la base (A)\n')
P('Por examen, nota media de la variante menos nota media de A. El ruido de referencia es el cambio entre corridas de A '
  f'({f2(summary["A"]["var"])}): diferencias de ese tamaño no distinguen una variante de otra.\n')
P('| Variante | Diferencia media (sesgo) | Diferencia absoluta media | Exámenes que bajan / suben más de 0,5 | Spearman con A | ICC(A,1) con A |')
P('|---|---|---|---|---|---|')
ga = summary['A']['g']
for k in KEYS[1:]:
    gk = summary[k]['g']; d = [b - a for a, b in zip(ga, gk)]
    P(f'| {k} | {sg(st.mean(d))} | {f2(st.mean(abs(x) for x in d))} | {sum(1 for x in d if x < -0.5)} / {sum(1 for x in d if x > 0.5)} | '
      f'{f2(spearman(ga, gk))} | {f2(icc_a1(ga, gk))} |')
P('')

# Efectos del diseño 2x2
if all(k in KEYS for k in 'ABCD'):
    gm = {k: st.mean(summary[k]['g']) for k in 'ABCD'}
    eg = ((gm['B'] - gm['A']) + (gm['D'] - gm['C'])) / 2
    et = ((gm['C'] - gm['A']) + (gm['D'] - gm['B'])) / 2
    ei = ((gm['D'] - gm['C']) - (gm['B'] - gm['A'])) / 2
    P('## Efecto de cada factor (diseño 2 × 2, sobre la nota media)\n')
    P(f'- **Guía de Antropología** (promedio de B − A y D − C): {sg(eg)} puntos de nota.')
    P(f'- **Dos pasos con transcripción de prosa** (promedio de C − A y D − B): {sg(et)} puntos de nota.')
    P(f'- **Interacción** (cuánto cambia el efecto de la guía al pasar a dos pasos, dividido por 2): {sg(ei)}.\n')

# Por pregunta
P('## Por pregunta (porcentaje medio del puntaje)\n')
P('| Pregunta | Máx. | ' + ' | '.join(KEYS) + ' | ' + ' | '.join(f'{k} − A' for k in KEYS[1:]) + ' |')
P('|---|---|' + '---|' * (2 * len(KEYS) - 1))
for i, (qn, qm) in enumerate(zip(qnames, qmax)):
    pct = {k: 100 * st.mean(mean_q(k, f, i) for f in files) / qm for k in KEYS}
    P(f'| {qn} | {qm:g} | ' + ' | '.join(f'{pct[k]:.0f} %' for k in KEYS) + ' | ' +
      ' | '.join(f"{'+' if pct[k] - pct['A'] > 0 else ''}{pct[k] - pct['A']:.0f}" for k in KEYS[1:]) + ' |')
P('')

# Por examen
P('## Por examen (nota media de las corridas)\n')
P('| Examen | ' + ' | '.join(KEYS) + ' | Mayor diferencia con A |')
P('|---|' + '---|' * (len(KEYS) + 1))
for j, f in enumerate(files):
    gs = {k: summary[k]['g'][j] for k in KEYS}
    dk = max(KEYS[1:], key=lambda k: abs(gs[k] - gs['A']))
    P(f"| {f[:-4]} | " + ' | '.join(f1(gs[k]) for k in KEYS) + f" | {dk} {sg(gs[dk] - gs['A'])} |")
P('')
P('## Límites\n')
P('- Sin nota del profesor no se puede decir qué variante corrige mejor; solo que corrigen distinto. Para elegir hace falta la corrección humana de al menos una parte de estos exámenes.')
P('- Un solo lote (20 exámenes, una prueba, un curso) y un solo modelo.')
P('- Las variantes con dos pasos dependen de la calidad de la transcripción; se revisó a mano una (ANT3_01) y era fiel al manuscrito.')
P('- La guía de Antropología se escribió con esta pauta a la vista, así que puede estar ajustada a esta prueba.')
open(md_path, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
print('informe:', md_path)

if xlsx_path:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    wb = Workbook(); ws = wb.active; ws.title = 'Notas por variante'
    hdr = ['Código', 'Nombre'] + [f'Nota {k}\n(media)' for k in KEYS] + [f'{k} − A' for k in KEYS[1:]] + \
          [f'{k} corridas' for k in KEYS]
    ws.append(hdr)
    for j, f in enumerate(files):
        code = f[:-4]; gs = [summary[k]['g'][j] for k in KEYS]
        ws.append([code, nombres.get(code, {}).get('nombre', '')] + [round(x, 2) for x in gs] +
                  [round(summary[k]['g'][j] - gs[0], 2) for k in KEYS[1:]] +
                  [' / '.join(f"{r['grade']:.1f}" for r in runs[k][f]) for k in KEYS])
    ws2 = wb.create_sheet('Por pregunta')
    ws2.append(['Código', 'Nombre', 'Pregunta', 'Máx.'] + [f'{k} (media)' for k in KEYS] + [f'Comentario {k} (1.ª corrida)' for k in KEYS])
    for f in files:
        code = f[:-4]
        for i, (qn, qm) in enumerate(zip(qnames, qmax)):
            ws2.append([code, nombres.get(code, {}).get('nombre', ''), qn, qm] + [round(mean_q(k, f, i), 2) for k in KEYS] +
                       [runs[k][f][0]['questions'][i]['comment'] for k in KEYS])
    ws3 = wb.create_sheet('Variantes')
    for k in KEYS: ws3.append([k, DESC[k], data[k]['id']])
    for w in (ws, ws2, ws3):
        for c in w[1]:
            c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='1F4E78')
            c.alignment = Alignment(wrap_text=True, horizontal='center', vertical='center')
        w.freeze_panes = 'C2'
    for k, wd in enumerate([10, 26] + [9] * (2 * len(KEYS) - 1) + [16] * len(KEYS), 1): ws.column_dimensions[get_column_letter(k)].width = wd
    for k, wd in enumerate([10, 26, 9, 6] + [9] * len(KEYS) + [60] * len(KEYS), 1): ws2.column_dimensions[get_column_letter(k)].width = wd
    for row in ws2.iter_rows(min_row=2):
        for c in row[4 + len(KEYS):]: c.alignment = Alignment(wrap_text=True, vertical='top')
    ws3.column_dimensions['B'].width = 55; ws3.column_dimensions['C'].width = 40
    wb.save(xlsx_path)
    print('excel:', xlsx_path)

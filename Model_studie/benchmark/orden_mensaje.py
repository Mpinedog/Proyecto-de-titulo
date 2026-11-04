# Experimentos del 1-nov-2026.
#
# 1. Orden del mensaje: orden_mensaje/resultados.jsonl, con las transcripciones del 18-oct.
#    "antiguo" contra "nuevo" aísla el orden. "nuevo" contra medicion_costos/ (mismo orden,
#    transcripciones nuevas) aproxima el efecto de la transcripción. "antiguo" contra
#    herramientas_app "sin" (misma configuración, otro día) mide la repetibilidad.
# 2. Desacuerdo entre transcripciones: ¿los exámenes cuyas transcripciones M1..M3 más
#    difieren son los que tienen más error contra el corrector o más variación del total?
#    Es por examen (n = 8): la referencia humana no tiene puntaje por subpregunta.
#
#   python orden_mensaje.py
import csv, difflib, io, itertools, json, os, re, statistics as st

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
CODES = [f'A{i}' for i in range(1, 9)]

human = {}
with io.open(os.path.join(BASE, 'datos', 'humano.csv'), encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        human[r['examen']] = {'P1': float(r['P1_puntos']), 'P2': float(r['P2_puntos']),
                              'total': float(r['total_puntos']), 'nota': float(r['nota_final'])}


def load(path, config=None):
    rows = [json.loads(l) for l in io.open(path, encoding='utf-8') if l.strip()]
    if config:
        rows = [r for r in rows if r.get('config') == config]
    for r in rows:
        r['P1'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P1'))
        r['P2'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P2'))
    return rows


def kappa(pairs):
    n = len(pairs)
    a = sum(x == y for x, y in pairs) / n
    pi, ph = sum(x for x, _ in pairs) / n, sum(y for _, y in pairs) / n
    pe = pi * ph + (1 - pi) * (1 - ph)
    return (a - pe) / (1 - pe) if pe < 1 else 1.0


def summary(name, rows):
    runs = sorted({r['run'] for r in rows})
    errs, ks = [], []
    for k in runs:
        rs = [r for r in rows if r['run'] == k]
        errs.append(st.mean(abs(r[p] - human[r['examen']][p]) for r in rs for p in ('P1', 'P2')))
        ks.append(kappa([(r['nota'] >= 4.0, human[r['examen']]['nota'] >= 4.0) for r in rs]))
    deltas = []
    for c in CODES:
        deltas += [abs(a - b) for a, b in itertools.combinations([r['total'] for r in rows if r['examen'] == c], 2)]
    print(f'{name}: n={len(rows)} error preg {st.mean(errs):.2f} ({" ".join(f"{e:.2f}" for e in errs)}) '
          f'error total {st.mean(abs(r["total"] - human[r["examen"]]["total"]) for r in rows):.2f} '
          f'sesgo total {st.mean(r["total"] - human[r["examen"]]["total"] for r in rows):+.2f} '
          f'dentro 1 {st.mean(abs(r[p] - human[r["examen"]][p]) <= 1 for r in rows for p in ("P1", "P2")):.2f} '
          f'nota 0,5 {st.mean(abs(r["nota"] - human[r["examen"]]["nota"]) <= 0.5 for r in rows):.2f} '
          f'kappa {" ".join(f"{k:.2f}" for k in ks)} cambio {st.mean(deltas):.2f} (máx {max(deltas):.1f})')
    print('   por examen:', {c: [round(r['total'], 1) for r in sorted(rows, key=lambda r: r['run']) if r['examen'] == c] for c in CODES})
    return errs


antiguo = load(os.path.join(BASE, 'orden_mensaje', 'resultados.jsonl'), 'antiguo')
nuevo = load(os.path.join(BASE, 'orden_mensaje', 'resultados.jsonl'), 'nuevo')
m = load(os.path.join(BASE, 'medicion_costos', 'resultados.jsonl'))
oct18 = load(os.path.join(BASE, 'herramientas_app', 'resultados.jsonl'), 'sin')
print('humano:', {c: human[c]['total'] for c in CODES})
print('== 1. Orden del mensaje ==')
summary('18-oct, orden antiguo, transcripción 18-oct', oct18)
summary('1-nov,  orden antiguo, transcripción 18-oct', antiguo)
summary('1-nov,  orden nuevo,   transcripción 18-oct', nuevo)
summary('1-nov,  orden nuevo,   transcripción H1..H3 ', load(os.path.join(BASE, 'orden_mensaje_H', 'resultados.jsonl')))
summary('31-oct, orden nuevo,   transcripción nueva ', m)
for name, rows in (('antiguo', antiguo), ('nuevo', nuevo)):
    print(f"{name}: salida {st.mean(r['salida'] for r in rows):.0f}, entrada {st.mean(r['entrada'] for r in rows):.0f}, "
          f"caché {st.mean(r['cache'] for r in rows):.0f}, US$ {st.mean(r['costUsd'] for r in rows):.4f}, {st.mean(r['segundos'] for r in rows):.0f} s")
print('versiones:', {v for r in antiguo + nuevo for v in re.findall(r'respondió: ([\w.-]+)\.', r['notas'] or '')})
print('costo total US$', round(sum(r['costUsd'] for r in antiguo + nuevo), 3))


def normalize(t):
    t = t.replace('\u2212', '-').replace('\u2013', '-')
    t = re.sub(r'\\[dt]?frac\s*\{\s*(-?\d+)\s*\}\s*\{\s*(\d+)\s*\}', r'\1/\2', t)
    t = re.sub(r'-\s*(\d+/\d+)', r'-\1', t)
    t = re.sub(r'(\d)\s*/\s*(\d)', r'\1/\2', t)
    return t


def nums(t):
    return re.findall(r'-?\d+(?:/\d+)?(?:\.\d+)?', normalize(t))


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    out = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2
        i = j + 1
    return out


def spearman(a, b):
    ra, rb = ranks(a), ranks(b)
    ma, mb = st.mean(ra), st.mean(rb)
    num = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    den = (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** 0.5
    return num / den if den else float('nan')


print('\n== 2. Desacuerdo entre transcripciones (31-oct, por examen) ==')
rows = []
for c in CODES:
    ts = [nums(io.open(os.path.join(BASE, 'medicion_costos', f'M{k}', c + '.txt'), encoding='utf-8').read()) for k in (1, 2, 3)]
    pairs = list(itertools.combinations(ts, 2))
    des = st.mean(1 - difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() for a, b in pairs)
    ex = [r for r in m if r['examen'] == c]
    err = st.mean(abs(r['total'] - human[c]['total']) for r in ex)
    var = st.mean(abs(a['total'] - b['total']) for a, b in itertools.combinations(ex, 2))
    rows.append({'examen': c, 'desacuerdo': round(des, 3), 'error_total': round(err, 2), 'cambio_total': round(var, 2)})
    print(rows[-1])
d = [r['desacuerdo'] for r in rows]
print(f"Spearman desacuerdo-error: {spearman(d, [r['error_total'] for r in rows]):.2f}")
print(f"Spearman desacuerdo-cambio del total: {spearman(d, [r['cambio_total'] for r in rows]):.2f}")
with io.open(os.path.join(BASE, 'datos', 'desacuerdo_transcripcion.csv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

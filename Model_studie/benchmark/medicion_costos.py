# Medición del 31-oct-2026: dos pasos con las optimizaciones de costo (Gemini 3.6 Flash
# con su identificador real, razonamiento mínimo en la Ingesta, instrucciones antes del
# examen). Lee medicion_costos/resultados.jsonl y las transcripciones M1..M3.
#
# Mismas medidas que herramientas_app.py (acuerdo con el corrector) y que
# variacion_transcripcion.py (fidelidad en los 7 resultados verificados y variación).
# Línea base de costo: los tokens medidos en H1..H3 y en herramientas_app, recalculados
# al precio de Gemini 3.6 Flash, para separar el efecto del precio del de los cambios.
#
#   python medicion_costos.py
import csv, difflib, io, itertools, json, os, re, statistics as st
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
OUT = os.path.join(BASE, 'medicion_costos')
CODES = [f'A{i}' for i in range(1, 9)]
IN_PRICE, OUT_PRICE = 0.75 / 1e6, 3.75 / 1e6

CHECKS = {
    'A1': [['10', '-5', '1'], ['7/2', '-1/2', '-3/2'], ['-3/2', '1', '-1/2']],
    'A8': [['1', '3/2', '1'], ['5/2', '-1/2', '1/2'], ['-3/2', '0', '-1/2'], ['-3', '5', '-2']],
}


def normalize(t):
    t = t.replace('\u2212', '-').replace('\u2013', '-')
    t = re.sub(r'\\[dt]?frac\s*\{\s*(-?\d+)\s*\}\s*\{\s*(\d+)\s*\}', r'\1/\2', t)
    t = re.sub(r'-\s*(\d+/\d+)', r'-\1', t)
    t = re.sub(r'(\d)\s*/\s*(\d)', r'\1/\2', t)
    t = re.sub(r'\\(left|right|begin|end)\b(\{[a-z|*]*\})?(\{[a-z|]*\})?', ' ', t)
    t = t.replace('&', ' ').replace('\\\\', ' ; ').replace('\\', ' ')
    t = re.sub(r'\[(dudoso|ilegible|tachado)\]', r' @\1@ ', t, flags=re.I)
    t = re.sub(r'[\[\]\(\)\{\}$,;|]', ' ', t)
    t = re.sub(r'\+(\d)', r'\1', t)
    return re.sub(r'\s+', ' ', t)


def has_row(norm, row):
    pat = r'(?<![\d/.-])' + r'\s+'.join(re.escape(x) for x in row) + r'(?![\d/])'
    return re.search(pat, norm) is not None


def nums(text):
    return re.findall(r'-?\d+(?:/\d+)?(?:\.\d+)?', re.sub(r'@\w+@', ' ', normalize(text)))


def read(path):
    return io.open(path, encoding='utf-8').read() if os.path.exists(path) else None


human = {}
with io.open(os.path.join(BASE, 'datos', 'humano.csv'), encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        human[r['examen']] = {'P1': float(r['P1_puntos']), 'P2': float(r['P2_puntos']),
                              'total': float(r['total_puntos']), 'nota': float(r['nota_final'])}

rows = [json.loads(l) for l in io.open(os.path.join(OUT, 'resultados.jsonl'), encoding='utf-8') if l.strip()]
for r in rows:
    r['P1'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P1'))
    r['P2'] = sum(v for k, v in r['puntajes'].items() if k.startswith('P2'))


def kappa_f1(pairs):
    n = len(pairs)
    a = sum(x == y for x, y in pairs) / n
    pi, ph = sum(x for x, _ in pairs) / n, sum(y for _, y in pairs) / n
    pe = pi * ph + (1 - pi) * (1 - ph)
    tp = sum(x and y for x, y in pairs)
    fp = sum(x and not y for x, y in pairs)
    fn = sum(y and not x for x, y in pairs)
    return ((a - pe) / (1 - pe) if pe < 1 else 1.0), (2 * tp / (2 * tp + fp + fn) if tp + fp + fn else 1.0)


print('== Acuerdo con el corrector ==')
per = {}
for k in sorted({r['run'] for r in rows}):
    rs = [r for r in rows if r['run'] == k]
    q = [abs(r[p] - human[r['examen']][p]) for r in rs for p in ('P1', 'P2')]
    kf = kappa_f1([(r['nota'] >= 4.0, human[r['examen']]['nota'] >= 4.0) for r in rs])
    per[k] = dict(n=len(rs), err=st.mean(q), d1=sum(e <= 1 for e in q) / len(q),
                  s1=st.mean(r['P1'] - human[r['examen']]['P1'] for r in rs),
                  s2=st.mean(r['P2'] - human[r['examen']]['P2'] for r in rs),
                  st=st.mean(r['total'] - human[r['examen']]['total'] for r in rs),
                  et=st.mean(abs(r['total'] - human[r['examen']]['total']) for r in rs),
                  n05=sum(abs(r['nota'] - human[r['examen']]['nota']) <= 0.5 for r in rs) / len(rs),
                  k=kf[0], f1=kf[1])
    print(k, {a: round(b, 2) for a, b in per[k].items()})
for m in ('err', 'd1', 's1', 's2', 'st', 'et', 'n05'):
    print(f'media {m}: {st.mean(p[m] for p in per.values()):.2f}')
deltas = []
for c in CODES:
    deltas += [abs(a - b) for a, b in itertools.combinations([r['total'] for r in rows if r['examen'] == c], 2)]
print(f'cambio total entre corridas: {st.mean(deltas):.2f} (máx {max(deltas):.1f})')
print('por examen:')
for c in CODES:
    print(' ', c, 'humano', human[c]['total'], [round(r['total'], 1) for r in sorted(rows, key=lambda r: r['run']) if r['examen'] == c])

print('\n== Fidelidad (7 resultados verificados) ==')
hits = total = 0
for k in (1, 2, 3):
    line = {}
    for c, ch in CHECKS.items():
        t = read(os.path.join(OUT, f'M{k}', c + '.txt'))
        if t:
            n = sum(has_row(normalize(t), x) for x in ch)
            line[c] = n
            hits += n
            total += len(ch)
    print(f'M{k}', line)
print(f'total {hits}/{total} ({100 * hits / total:.0f} %); línea base H 17/21 (81 %)')
sims = []
for c in CODES:
    ts = [read(os.path.join(OUT, f'M{k}', c + '.txt')) for k in (1, 2, 3)]
    ts = [nums(t) for t in ts if t]
    sims.append(st.mean(difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() for a, b in itertools.combinations(ts, 2)))
print('similitud media entre corridas:', round(st.mean(sims), 2), [round(s, 2) for s in sims], '(línea base H 0,90)')

print('\n== Costo y tokens ==')
ing = [r['ingesta'] for r in rows if r['ingesta']]
gr = [r['grader'] for r in rows]
for name, xs in (('Ingesta', ing), ('Grader', gr)):
    print(f"{name}: n={len(xs)} entrada {st.mean(x['entrada'] for x in xs):.0f} salida {st.mean(x['salida'] for x in xs):.0f} "
          f"caché {st.mean(x['cache'] for x in xs):.0f} (aciertos {sum(x['cache'] > 0 for x in xs)}) US$ {st.mean(x['cost'] for x in xs):.4f} {st.mean(x['segundos'] for x in xs):.0f} s")
print('caracteres de transcripción:', round(st.mean(x['caracteres'] for x in ing)))
print('por examen (US$):', round(st.mean(r['costUsd'] for r in rows), 4), '; por 60:', round(60 * st.mean(r['costUsd'] for r in rows), 2))
vers = Counter(m for x in ing + gr for m in re.findall(r'Versión que respondió: ([^.]*(?:\.[0-9][^.]*)?)\.', x['notas'] or ''))
print('versiones:', vers)
th = [int(m) for x in ing for m in re.findall(r'Razonamiento: (\d+) tokens', x['notas'] or '')]
print('razonamiento Ingesta:', round(st.mean(th)) if th else None)
th = [int(m) for x in gr for m in re.findall(r'Razonamiento: (\d+) tokens', x['notas'] or '')]
print('razonamiento Grader:', round(st.mean(th)) if th else None)
print('errores en log:', sum('ERROR' in l for l in io.open(os.path.join(OUT, 'log.txt'), encoding='utf-8')))

# Línea base al precio de 3.6: promedios ya medidos (Ingesta 4482/3305, Grader dos pasos 6119/2908).
base = 4482 * IN_PRICE + 3305 * OUT_PRICE + 6119 * IN_PRICE + 2908 * OUT_PRICE
print(f'línea base al precio de 3.6: US$ {base:.4f} por examen; por 60: {60 * base:.2f}')

print('\n== Privacidad ==')
rut = re.compile(r'\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b')
name = re.compile(r'^\s*(nombre|rut)\s*:', re.I | re.M)
bad = [(k, c) for k in (1, 2, 3) for c in CODES if (t := read(os.path.join(OUT, f'M{k}', c + '.txt'))) and (rut.search(t) or name.search(t))]
print('transcripciones con RUT o línea de nombre:', bad)

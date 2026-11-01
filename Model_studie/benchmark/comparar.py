# Compara dos modelos contra el humano. Usa cruce.json (Sonnet 4.6 + notas
# humanas por código) y las entregas de la evaluación nueva (otro modelo).
import json, math, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EVAL = sys.argv[1]
base = json.load(open(os.path.join(HERE, 'cruce.json'), encoding='utf-8'))
subs = json.load(urllib.request.urlopen(f'http://localhost:3100/api/records?assessmentId={EVAL}'))['submissions']
new = {}
for s in subs:
    m = re.match(r'alumno\.(a\d)@', s['student']['email'])
    if m and s.get('grading'):
        new[m.group(1).upper()] = {x['rubricCriteria']['name']: float(x['aiScore']) for x in s['grading']['gradingDetails']}
codes = sorted(base)
names = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']


def mean(x): return sum(x) / len(x)
def sd(x):
    m = mean(x); return math.sqrt(sum((v - m) ** 2 for v in x) / (len(x) - 1))
def pearson(x, y):
    mx, my = mean(x), mean(y)
    den = math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / den if den else float('nan')
def icc(x, y):
    n = len(x); gm = mean(x + y); rows = [(a + b) / 2 for a, b in zip(x, y)]
    msr = 2 * sum((r - gm) ** 2 for r in rows) / (n - 1)
    msc = n * ((mean(x) - gm) ** 2 + (mean(y) - gm) ** 2)
    mse = sum((a - r - mean(x) + gm) ** 2 + (b - r - mean(y) + gm) ** 2 for a, b, r in zip(x, y, rows)) / (n - 1)
    return (msr - mse) / (msr + mse + 2 * (msc - mse) / n)
def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in set(a) | set(b))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def f1(a, b):
    tp = sum(x and y for x, y in zip(a, b)); fp = sum(x and not y for x, y in zip(a, b)); fn = sum((not x) and y for x, y in zip(a, b))
    return 2 * tp / (2 * tp + fp + fn) if tp else float('nan')


def part(q, pref): return round(sum(v for k, v in q.items() if k.startswith(pref)), 2)
models = {'Sonnet 4.6': {c: base[c]['ia'] for c in codes}, 'Modelo nuevo': new}

print('Subpreguntas modelo nuevo:')
print('     ' + ' '.join(f'{n:>8}' for n in names))
for c in codes: print(f'{c:4} ' + ' '.join(f'{new[c].get(n, float("nan")):8.2f}' for n in names))

for ref in ('hum', 'reco'):
    print('\n' + '#' * 10, 'referencia:', ref)
    h1 = [float(base[c][ref]['p1']) - 1 for c in codes]; h2 = [float(base[c][ref]['p2']) - 1 for c in codes]
    ht = [a + b for a, b in zip(h1, h2)]
    if ref == 'hum':
        print('cod | hum P1 P2 tot | ' + ' | '.join(f'{m} P1 P2 tot' for m in models))
        for i, c in enumerate(codes):
            print(f'{c} | {h1[i]:.1f} {h2[i]:.1f} {ht[i]:.1f} | ' + ' | '.join(f"{part(q[c], 'P1'):.1f} {part(q[c], 'P2'):.1f} {part(q[c], 'P1') + part(q[c], 'P2'):.1f}" for q in models.values()))
    for mname, q in models.items():
        a1 = [part(q[c], 'P1') for c in codes]; a2 = [part(q[c], 'P2') for c in codes]; at = [x + y for x, y in zip(a1, a2)]
        print(f'\n {mname}')
        for lab, ia, hu, mx in (('P1', a1, h1, 6), ('P2', a2, h2, 6), ('Total', at, ht, 12), ('P1+P2 (16 obs)', a1 + a2, h1 + h2, 6)):
            df = [x - y for x, y in zip(ia, hu)]
            print(f'  {lab:15} sesgo {mean(df):+.2f} | MAE {mean([abs(x) for x in df]):.2f} | RMSE {math.sqrt(mean([x * x for x in df])):.2f} | r {pearson(ia, hu):.2f} | ICC {icc(ia, hu):.2f} | DE IA {sd(ia):.2f} vs hum {sd(hu):.2f} | ±1: {sum(abs(x) <= 1 + 1e-9 for x in df)}/{len(df)}')
        nia = [1 + t / 2 for t in at]; nh = [1 + t / 2 for t in ht]
        dn = [x - y for x, y in zip(nia, nh)]
        ap_i = [int(round(n, 2) >= 3.95) for n in nia]; ap_h = [int(round(n, 2) >= 3.95) for n in nh]
        print(f'  Nota: sesgo {mean(dn):+.2f} | MAE {mean([abs(x) for x in dn]):.2f} | ±0,5: {sum(abs(x) <= 0.5 + 1e-9 for x in dn)}/8 | aprobado: acuerdo {sum(x == y for x, y in zip(ap_i, ap_h))}/8 kappa {kappa(ap_i, ap_h):.2f} F1 {f1(ap_i, ap_h):.2f} (IA aprueba {sum(ap_i)}, hum {sum(ap_h)})')

# acuerdo entre modelos
a = [part(models['Sonnet 4.6'][c], 'P1') + part(models['Sonnet 4.6'][c], 'P2') for c in codes]
b = [part(new[c], 'P1') + part(new[c], 'P2') for c in codes]
print(f'\nEntre modelos (total): dif media nuevo-4.6 {mean([y - x for x, y in zip(a, b)]):+.2f} | MAE {mean([abs(y - x) for x, y in zip(a, b)]):.2f} | r {pearson(a, b):.2f}')
sq = [abs(models['Sonnet 4.6'][c][n] - new[c][n]) for c in codes for n in names]
print(f'Subpreguntas con el mismo puntaje en ambos modelos: {sum(x < 1e-9 for x in sq)}/{len(sq)}')
print('Promedio por subpregunta (4.6 -> nuevo): ' + ', '.join(f"{n} {mean([models['Sonnet 4.6'][c][n] for c in codes]):.2f}->{mean([new[c][n] for c in codes]):.2f}" for n in names))

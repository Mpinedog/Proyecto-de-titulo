# Rendimiento de cada modelo contra el humano, sobre las pruebas que cada uno
# tiene corregidas, y sobre un subconjunto dado (argumento opcional: códigos).
import json, math, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
base = json.load(open(os.path.join(HERE, 'cruce.json'), encoding='utf-8'))


def load(ev):
    subs = json.load(urllib.request.urlopen(f'http://localhost:3100/api/records?assessmentId={ev}'))['submissions']
    out = {}
    for s in subs:
        m = re.match(r'alumno\.(a\d)@', s['student']['email'])
        if m and s.get('grading') and s['grading']['gradingDetails']:
            out[m.group(1).upper()] = {x['rubricCriteria']['name']: float(x['aiScore']) for x in s['grading']['gradingDetails']}
    return out


models = {
    'Sonnet 4.6': {c: base[c]['ia'] for c in base},
    'Sonnet 5': load('e1378bae-f336-4080-b509-d3d6129769bc'),
    'GPT-6 Luna': load('f930d9ae-4a62-4c4d-944f-32223e03b646'),
    'Gemini 3.8 Flash': load('744f4141-2af5-4ee3-89ab-b580f4f9650b'),
}
names = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']


def mean(x): return sum(x) / len(x)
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
def part(q, pref): return round(sum(v for k, v in q.items() if k.startswith(pref)), 2)


def block(title, pick):
    print('\n#####', title)
    for mname, q in models.items():
        codes = pick(q)
        if len(codes) < 3:
            print(f' {mname}: n={len(codes)}'); continue
        h1 = [float(base[c]['hum']['p1']) - 1 for c in codes]; h2 = [float(base[c]['hum']['p2']) - 1 for c in codes]; ht = [a + b for a, b in zip(h1, h2)]
        a1 = [part(q[c], 'P1') for c in codes]; a2 = [part(q[c], 'P2') for c in codes]; at = [x + y for x, y in zip(a1, a2)]
        print(f' {mname} n={len(codes)} {codes}')
        for lab, ia, hu in (('P1', a1, h1), ('P2', a2, h2), ('Total', at, ht), ('P1+P2', a1 + a2, h1 + h2)):
            df = [x - y for x, y in zip(ia, hu)]
            print(f'  {lab:6} sesgo {mean(df):+.2f} | MAE {mean([abs(x) for x in df]):.2f} | r {pearson(ia, hu):.2f} | ICC {icc(ia, hu):.2f} | ±1: {sum(abs(x) <= 1 + 1e-9 for x in df)}/{len(df)}')
        nia = [1 + t / 2 for t in at]; nh = [1 + t / 2 for t in ht]; dn = [x - y for x, y in zip(nia, nh)]
        ai = [int(round(n, 2) >= 3.95) for n in nia]; ah = [int(round(n, 2) >= 3.95) for n in nh]
        print(f'  Nota: sesgo {mean(dn):+.2f} | MAE {mean([abs(x) for x in dn]):.2f} | ±0,5: {sum(abs(x) <= 0.5 + 1e-9 for x in dn)}/{len(dn)} | aprobado acuerdo {sum(x == y for x, y in zip(ai, ah))}/{len(ai)} kappa {kappa(ai, ah):.2f} (IA {sum(ai)}, hum {sum(ah)})')


target = sys.argv[1] if len(sys.argv) > 1 else 'Gemini 3.8 Flash'
tcodes = sorted(models[target])
print(target, 'por subpregunta:')
print('     ' + ' '.join(f'{n:>8}' for n in names))
for c in tcodes: print(f'{c:4} ' + ' '.join(f'{models[target][c].get(n, float("nan")):8.2f}' for n in names))
print('\nP1 / P2 / total por prueba:')
for c in tcodes:
    h1 = float(base[c]['hum']['p1']) - 1; h2 = float(base[c]['hum']['p2']) - 1
    print(f'{c} | hum {h1:.1f} {h2:.1f} {h1 + h2:.1f} | ' + ' | '.join((f"{part(q[c], 'P1'):.1f} {part(q[c], 'P2'):.1f} {part(q[c], 'P1') + part(q[c], 'P2'):.1f}" if c in q else '—') for q in models.values()))

block('cada modelo con sus propias pruebas', lambda q: sorted(q))
block(f'solo las pruebas de {target}', lambda q: [c for c in tcodes if c in q])

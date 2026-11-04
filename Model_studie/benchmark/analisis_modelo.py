# 03-nov-2026: un modelo contra el corrector humano, con las mismas medidas que exportar.py.
# Uso: python analisis_modelo.py <carpeta con bench-<modelo>.json> <modelo> <humano.csv>
# (humano.csv está en Memoria/Datos validacion 2026-10/datos/, fuera del repo). Sin nombres ni RUT.
import csv, json, math, os, sys
BASE = os.path.dirname(os.path.abspath(__file__))
HERE = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else BASE
MODEL = sys.argv[2] if len(sys.argv) > 2 else 'gemini-3.1-pro-preview'
HUMCSV = sys.argv[3] if len(sys.argv) > 3 else os.path.join(BASE, '..', 'Datos validacion 2026-10', 'datos', 'humano.csv')
HUM = {r['examen']: (float(r['P1_puntos']), float(r['P2_puntos'])) for r in csv.DictReader(open(HUMCSV, encoding='utf-8-sig'))}
CODES = sorted(HUM)
d = json.load(open(os.path.join(HERE, f'bench-{MODEL}.json'), encoding='utf-8'))
runs = {int(k): v for k, v in d['runs'].items() if v}
mean = lambda x: sum(x) / len(x) if x else float('nan')
def icc(x, y):
    n = len(x); gm = mean(x + y); rws = [(a + b) / 2 for a, b in zip(x, y)]
    msr = 2 * sum((r - gm) ** 2 for r in rws) / (n - 1); msc = n * ((mean(x) - gm) ** 2 + (mean(y) - gm) ** 2)
    mse = sum((a - r - mean(x) + gm) ** 2 + (b - r - mean(y) + gm) ** 2 for a, b, r in zip(x, y, rws)) / (n - 1)
    den = msr + mse + 2 * (msc - mse) / n; return (msr - mse) / den if den else float('nan')
def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in set(a) | set(b)); return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def f1(a, b):
    tp = sum(x and y for x, y in zip(a, b)); fp = sum(x and not y for x, y in zip(a, b)); fn = sum((not x) and y for x, y in zip(a, b))
    return 2 * tp / (2 * tp + fp + fn) if tp else float('nan')
p1 = lambda s: sum(v for k, v in s.items() if k.startswith('P1')); p2 = lambda s: sum(v for k, v in s.items() if k.startswith('P2'))
def metrics(run):
    c = [x for x in CODES if x in run]
    a1 = [p1(run[x]) for x in c]; a2 = [p2(run[x]) for x in c]; at = [x + y for x, y in zip(a1, a2)]
    h1 = [HUM[x][0] for x in c]; h2 = [HUM[x][1] for x in c]; ht = [x + y for x, y in zip(h1, h2)]
    d1 = [x - y for x, y in zip(a1, h1)]; d2 = [x - y for x, y in zip(a2, h2)]; dt = [x - y for x, y in zip(at, ht)]; dq = [abs(x) for x in d1 + d2]
    ai = [int(round(1 + t / 2, 2) >= 3.95) for t in at]; ah = [int(round(1 + t / 2, 2) >= 3.95) for t in ht]
    return dict(n=len(c), err_preg=mean(dq), dentro1=100 * sum(x <= 1 + 1e-9 for x in dq) / len(dq), sesgo_p1=mean(d1), sesgo_p2=mean(d2),
                sesgo_tot=mean(dt), err_tot=mean([abs(x) for x in dt]), icc_tot=icc(at, ht),
                nota05=100 * sum(abs((1 + x / 2) - (1 + y / 2)) <= 0.5 + 1e-9 for x, y in zip(at, ht)) / len(at),
                aprueba_ia=sum(ai), kappa=kappa(ai, ah), f1=f1(ai, ah), totales=[round(t, 1) for t in at])
print('Humano:', [round(HUM[c][0] + HUM[c][1], 1) for c in CODES])
full = []
for r in sorted(runs):
    m = metrics(runs[r]); print(f'Corrida {r}:', json.dumps({k: (round(v, 2) if isinstance(v, float) else v) for k, v in m.items()}, ensure_ascii=False))
    if m['n'] == len(CODES): full.append(r)
if len(full) > 1:
    tot = lambda r, c: p1(runs[r][c]) + p2(runs[r][c])
    rng = [max(tot(r, c) for r in full) - min(tot(r, c) for r in full) for c in CODES]
    names = list(runs[full[0]][CODES[0]])
    same = 100 * mean([1.0 if len({runs[r][c][n] for r in full}) == 1 else 0.0 for c in CODES for n in names])
    agg = {k: mean([metrics(runs[r])[k] for r in full]) for k in ['err_preg', 'dentro1', 'sesgo_p1', 'sesgo_p2', 'sesgo_tot', 'err_tot', 'icc_tot', 'nota05', 'aprueba_ia', 'kappa', 'f1']}
    print('Promedio de', len(full), 'corridas:', json.dumps({k: round(v, 2) for k, v in agg.items()}))
    print(f'Cambio medio del total entre corridas: {mean(rng):.2f} (máx {max(rng):.2f}); subpreguntas idénticas: {same:.0f} %')
    avg = {c: {n: mean([runs[r][c][n] for r in full]) for n in names} for c in CODES}
    m = metrics(avg); print(f"Promediando corridas: error por pregunta {m['err_preg']:.2f}, error del total {m['err_tot']:.2f}")

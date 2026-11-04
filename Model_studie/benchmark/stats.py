# Estadísticas IA vs. humano sobre cruce.json (solo códigos A1..A8).
import json, math, os, random

HERE = os.path.dirname(os.path.abspath(__file__))
d = json.load(open(os.path.join(HERE, 'cruce.json'), encoding='utf-8'))
codes = sorted(d)


def mean(x): return sum(x) / len(x)
def sd(x):
    m = mean(x); return math.sqrt(sum((v - m) ** 2 for v in x) / (len(x) - 1))
def pearson(x, y):
    mx, my = mean(x), mean(y)
    num = sum((a - mx) * (b - my) for a, b in zip(x, y))
    den = math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))
    return num / den if den else float('nan')
def ranks(x):
    o = sorted(range(len(x)), key=lambda i: x[i]); r = [0] * len(x); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and x[o[j + 1]] == x[o[i]]: j += 1
        for k in range(i, j + 1): r[o[k]] = (i + j) / 2 + 1
        i = j + 1
    return r
def spearman(x, y): return pearson(ranks(x), ranks(y))
def kappa(a, b, weights=None):
    cats = sorted(set(a) | set(b)); k = len(cats); n = len(a)
    idx = {c: i for i, c in enumerate(cats)}
    O = [[0] * k for _ in range(k)]
    for x, y in zip(a, b): O[idx[x]][idx[y]] += 1
    ra = [sum(r) for r in O]; cb = [sum(O[i][j] for i in range(k)) for j in range(k)]
    def w(i, j):
        if weights == 'quadratic': return ((i - j) ** 2) / ((k - 1) ** 2) if k > 1 else 0
        return 0 if i == j else 1
    num = sum(w(i, j) * O[i][j] for i in range(k) for j in range(k))
    den = sum(w(i, j) * ra[i] * cb[j] / n for i in range(k) for j in range(k))
    return 1 - num / den if den else float('nan')
def icc_abs(x, y):
    # ICC(2,1) acuerdo absoluto, dos evaluadores
    n = len(x); gm = mean(x + y)
    rows = [(a + b) / 2 for a, b in zip(x, y)]
    msr = 2 * sum((r - gm) ** 2 for r in rows) / (n - 1)
    msc = n * ((mean(x) - gm) ** 2 + (mean(y) - gm) ** 2) / 1
    sse = sum((a - r - mean(x) + gm) ** 2 + (b - r - mean(y) + gm) ** 2 for a, b, r in zip(x, y, rows))
    mse = sse / (n - 1)
    return (msr - mse) / (msr + mse + 2 * (msc - mse) / n)
def boot_ci(diffs, f, B=10000):
    random.seed(7); n = len(diffs); v = sorted(f([random.choice(diffs) for _ in range(n)]) for _ in range(B))
    return v[int(0.025 * B)], v[int(0.975 * B)]


def report(name, ia, hu, scale_max):
    df = [a - b for a, b in zip(ia, hu)]
    mae = mean([abs(x) for x in df]); rmse = math.sqrt(mean([x * x for x in df]))
    t = mean(df) / (sd(df) / math.sqrt(len(df))) if sd(df) else float('nan')
    lo, hi = boot_ci(df, mean)
    print(f'\n== {name} (máx {scale_max}) ==')
    print(f' media IA {mean(ia):.2f} (DE {sd(ia):.2f}) | media hum {mean(hu):.2f} (DE {sd(hu):.2f})')
    print(f' sesgo {mean(df):+.2f} (IC95 bootstrap {lo:+.2f} a {hi:+.2f}; t={t:.2f}, gl={len(df) - 1})')
    print(f' MAE {mae:.2f} ({100 * mae / scale_max:.0f}% de la escala) | RMSE {rmse:.2f} | DE de las dif {sd(df):.2f}')
    print(f' límites de acuerdo 95% (Bland-Altman): {mean(df) - 1.96 * sd(df):+.2f} a {mean(df) + 1.96 * sd(df):+.2f}')
    print(f' Pearson r {pearson(ia, hu):.2f} | Spearman {spearman(ia, hu):.2f} | ICC(2,1) acuerdo absoluto {icc_abs(ia, hu):.2f}')
    for tol in (0.5, 1.0):
        print(f' dentro de ±{tol}: {sum(abs(x) <= tol + 1e-9 for x in df)}/{len(df)}')
    return df


for label, key in (('ORIGINAL (hoja Prueba 1)', 'hum'), ('RECORRECCIÓN', 'reco')):
    print('\n' + '#' * 20, label)
    ia1 = [d[c]['ia_p1'] for c in codes]; ia2 = [d[c]['ia_p2'] for c in codes]
    h1 = [float(d[c][key]['p1']) - 1 for c in codes]; h2 = [float(d[c][key]['p2']) - 1 for c in codes]
    report('P1 puntos', ia1, h1, 6)
    report('P2 puntos', ia2, h2, 6)
    iat = [a + b for a, b in zip(ia1, ia2)]; ht = [a + b for a, b in zip(h1, h2)]
    report('Total puntos', iat, ht, 12)
    nia = [1 + t / 2 for t in iat]; nh = [1 + t / 2 for t in ht]
    report('Nota final 1-7', nia, nh, 6)
    # categorías
    ap_ia = [int(round(n, 2) >= 3.95) for n in nia]; ap_h = [int(round(n, 2) >= 3.95) for n in nh]
    tp = sum(a and b for a, b in zip(ap_ia, ap_h)); fp = sum(a and not b for a, b in zip(ap_ia, ap_h))
    fn = sum((not a) and b for a, b in zip(ap_ia, ap_h)); tn = sum((not a) and (not b) for a, b in zip(ap_ia, ap_h))
    prec = tp / (tp + fp) if tp + fp else float('nan'); rec = tp / (tp + fn) if tp + fn else float('nan')
    f1 = 2 * prec * rec / (prec + rec) if tp else float('nan')
    print(f'\n Aprobado (nota >= 4,0): TP {tp} FP {fp} FN {fn} TN {tn} | acuerdo {(tp + tn)}/{len(codes)} | kappa {kappa(ap_ia, ap_h):.2f} | precisión {prec:.2f} recall {rec:.2f} F1 {f1:.2f}')
    band = lambda n: 0 if n < 3 else 1 if n < 4 else 2 if n < 5 else 3 if n < 6 else 4
    bi = [band(n) for n in nia]; bh = [band(n) for n in nh]
    print(f' Tramos de nota (<3, 3-3,9, 4-4,9, 5-5,9, 6-7): IA {bi} hum {bh} | acuerdo exacto {sum(a == b for a, b in zip(bi, bh))}/{len(codes)} | kappa {kappa(bi, bh):.2f} | kappa ponderado cuadrático {kappa(bi, bh, "quadratic"):.2f}')
    ri = [round(n) for n in nia]; rh = [round(n) for n in nh]
    print(f' Nota redondeada a entero: kappa ponderado cuadrático {kappa(ri, rh, "quadratic"):.2f}')
    # por pregunta, 16 observaciones
    report('P1 y P2 juntas (16 obs.)', ia1 + ia2, h1 + h2, 6)
    # compensación
    print(f'\n correlación entre dif P1 y dif P2: {pearson([a - b for a, b in zip(ia1, h1)], [a - b for a, b in zip(ia2, h2)]):.2f}')

# humano vs humano (original vs recorrección) como referencia
print('\n' + '#' * 20, 'HUMANO ORIGINAL vs RECORRECCIÓN (referencia)')
for q in ('p1', 'p2'):
    a = [float(d[c]['hum'][q]) - 1 for c in codes]; b = [float(d[c]['reco'][q]) - 1 for c in codes]
    df = [y - x for x, y in zip(a, b)]
    print(f' {q}: cambios {[round(x, 1) for x in df]} | cambió en {sum(abs(x) > 1e-9 for x in df)}/8 | MAE {mean([abs(x) for x in df]):.2f} | media {mean(df):+.2f}')
ta = [float(d[c]['hum']['p1']) + float(d[c]['hum']['p2']) - 2 for c in codes]; tb = [float(d[c]['reco']['p1']) + float(d[c]['reco']['p2']) - 2 for c in codes]
print(f' total: MAE {mean([abs(y - x) for x, y in zip(ta, tb)]):.2f} | r {pearson(ta, tb):.2f}')

# IA: uso de la escala por subpregunta
names = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']
mx = [1, 1, 2, 2, 1, 1, 2, 2]
print('\n' + '#' * 20, 'IA por subpregunta (% del máximo, media de los 8)')
for n, m in zip(names, mx):
    v = [d[c]['ia'][n] for c in codes]
    print(f' {n}: {100 * mean(v) / m:.0f}% | ceros {sum(x == 0 for x in v)} | completos {sum(x == m for x in v)}')

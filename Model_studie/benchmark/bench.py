# Benchmark consolidado: cada modelo contra el humano (hoja "Prueba 1"),
# con todas sus corridas. Solo códigos A1..A8.
import json, math, os, re, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
base = json.load(open(os.path.join(HERE, 'cruce.json'), encoding='utf-8'))
ALL = sorted(base)


def records(ev):
    subs = json.load(urllib.request.urlopen(f'http://localhost:3100/api/records?assessmentId={ev}'))['submissions']
    out = {}
    for s in subs:
        m = re.match(r'alumno\.(a\d)@', s['student']['email'])
        if m and s.get('grading') and s['grading']['gradingDetails']:
            out[m.group(1).upper()] = {x['rubricCriteria']['name']: float(x['aiScore']) for x in s['grading']['gradingDetails']}
    return out


def runs_of(model):
    b = os.path.join(HERE, f'bench-{model}.json')
    if os.path.exists(b):
        d = json.load(open(b, encoding='utf-8'))
        return [d['runs'][k] for k in sorted(d['runs'], key=int) if d['runs'][k]]
    f = json.load(open(os.path.join(HERE, f'flujo-{model}.json'), encoding='utf-8'))
    r = records(f['evaluationId'])
    return [r] if r else []


MODELS = [('Sonnet 4.6', None), ('Sonnet 5', 'claude-sonnet-5'), ('Haiku 4.5', 'claude-haiku-4-5'),
          ('Gemini 3.8 Flash', 'gemini-3.8-flash'), ('Gemini 3.7 Flash', 'gemini-3.7-flash'), ('Gemini 3.6 Flash', 'gemini-3.6-flash'),
          ('Gemini 3.5 Flash', 'gemini-3.5-flash'), ('Gemini 3.5 Flash Lite', 'gemini-3.5-flash-lite'),
          ('Gemini 3.1 Flash Lite', 'gemini-3.1-flash-lite'), ('Gemini 3 Flash (preview)', 'gemini-3-flash-preview'), ('GPT-6 Luna', 'gpt-6-luna')]
data = {}
for label, mid in MODELS:
    if mid is None:
        rs = [{c: base[c]['ia'] for c in base}]
        b = os.path.join(HERE, 'bench-claude-sonnet-4-6.json')
        if os.path.exists(b):
            d = json.load(open(b, encoding='utf-8'))
            rs += [d['runs'][k] for k in sorted(d['runs'], key=int) if d['runs'][k]]
    else:
        try: rs = runs_of(mid)
        except FileNotFoundError: rs = []
    mx = max((len(r) for r in rs), default=0)
    data[label] = [r for r in rs if len(r) == mx]  # solo corridas completas


def mean(x): return sum(x) / len(x)
def sd(x):
    if len(x) < 2: return 0.0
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
def hum(c): return float(base[c]['hum']['p1']) - 1, float(base[c]['hum']['p2']) - 1


def metrics(run, codes):
    h1 = [hum(c)[0] for c in codes]; h2 = [hum(c)[1] for c in codes]; ht = [a + b for a, b in zip(h1, h2)]
    a1 = [part(run[c], 'P1') for c in codes]; a2 = [part(run[c], 'P2') for c in codes]; at = [a + b for a, b in zip(a1, a2)]
    d1 = [x - y for x, y in zip(a1, h1)]; d2 = [x - y for x, y in zip(a2, h2)]; dt = [x - y for x, y in zip(at, ht)]
    dq = d1 + d2
    nia = [1 + t / 2 for t in at]; nh = [1 + t / 2 for t in ht]
    ai = [int(round(n, 2) >= 3.95) for n in nia]; ah = [int(round(n, 2) >= 3.95) for n in nh]
    return {
        'b1': mean(d1), 'm1': mean([abs(x) for x in d1]), 'b2': mean(d2), 'm2': mean([abs(x) for x in d2]),
        'mq': mean([abs(x) for x in dq]), 'q1': sum(abs(x) <= 1 + 1e-9 for x in dq) / len(dq),
        'bt': mean(dt), 'mt': mean([abs(x) for x in dt]), 'r': pearson(at, ht), 'icc': icc(at, ht),
        'iccq': icc(a1 + a2, h1 + h2),
        'n05': sum(abs(x - y) <= 0.5 + 1e-9 for x, y in zip(nia, nh)) / len(nia),
        'ap': sum(x == y for x, y in zip(ai, ah)) / len(ai), 'k': kappa(ai, ah), 'f1': f1(ai, ah), 'nap': sum(ai),
    }


def show(title, codes_for):
    print('\n#####', title)
    for label, rs in data.items():
        rs = [r for r in rs if r]
        if not rs: print(f'{label}: sin datos'); continue
        codes = codes_for(rs)
        if len(codes) < 3: print(f'{label}: n={len(codes)}'); continue
        ms = [metrics(r, codes) for r in rs if all(c in r for c in codes)]
        if not ms: print(f'{label}: corridas incompletas'); continue
        avg = {k: mean([m[k] for m in ms]) for k in ms[0]}
        rng = lambda k: f"{min(m[k] for m in ms):.2f}–{max(m[k] for m in ms):.2f}" if len(ms) > 1 else ''
        print(f"{label} | pruebas {len(codes)} | corridas {len(ms)}")
        print(f"  P1 sesgo {avg['b1']:+.2f} MAE {avg['m1']:.2f} | P2 sesgo {avg['b2']:+.2f} MAE {avg['m2']:.2f} | por pregunta MAE {avg['mq']:.2f} [{rng('mq')}] ±1: {100 * avg['q1']:.0f}% ICC {avg['iccq']:.2f}")
        print(f"  Total sesgo {avg['bt']:+.2f} MAE {avg['mt']:.2f} [{rng('mt')}] r {avg['r']:.2f} ICC {avg['icc']:.2f} | nota ±0,5: {100 * avg['n05']:.0f}% | aprobado acuerdo {100 * avg['ap']:.0f}% kappa {avg['k']:.2f} [{rng('k')}] F1 {avg['f1']:.2f} (IA aprueba {avg['nap']:.1f}, hum 2)")
        if len(ms) > 1:
            full = [r for r in rs if all(c in r for c in codes)]
            sds = [sd([part(r[c], 'P1') + part(r[c], 'P2') for r in full]) for c in codes]
            rngs = [max(part(r[c], 'P1') + part(r[c], 'P2') for r in full) - min(part(r[c], 'P1') + part(r[c], 'P2') for r in full) for c in codes]
            same = mean([1.0 if len({r[c][n] for r in full}) == 1 else 0.0 for c in codes for n in full[0][c]])
            # promedio de corridas contra el humano
            avg_run = {c: {n: mean([r[c][n] for r in full]) for n in full[0][c]} for c in codes}
            m = metrics(avg_run, codes)
            print(f"  variación entre corridas: DE media del total {mean(sds):.2f} pts, rango medio {mean(rngs):.2f}, rango máx {max(rngs):.1f} | subpreguntas con el mismo puntaje en todas las corridas: {100 * same:.0f}%")
            print(f"  promediando corridas: por pregunta MAE {m['mq']:.2f} | total MAE {m['mt']:.2f} sesgo {m['bt']:+.2f} ICC {m['icc']:.2f} | kappa {m['k']:.2f}")
            print('  totales por corrida: ' + ' | '.join(f"{c} " + '/'.join(f"{part(r[c], 'P1') + part(r[c], 'P2'):.1f}" for r in full) for c in codes))


show('cada modelo con todas sus pruebas', lambda rs: [c for c in ALL if all(c in r for r in rs)] or [c for c in ALL if c in rs[0]])
luna = data['GPT-6 Luna'][0] if data['GPT-6 Luna'] else {}
if 0 < len(luna) < 8:
    show(f'solo las {len(luna)} pruebas de Luna', lambda rs: [c for c in sorted(luna) if c in rs[0]])

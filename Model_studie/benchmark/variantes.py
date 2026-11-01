# Compara variantes de calibración contra el humano (hoja "Prueba 1").
# Uso: python variantes.py base35 guia2 ...
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
base = json.load(open(os.path.join(HERE, 'cruce.json'), encoding='utf-8'))
CODES = sorted(base)
NAMES = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']


def mean(x): return sum(x) / len(x)
def sd(x):
    m = mean(x); return math.sqrt(sum((v - m) ** 2 for v in x) / (len(x) - 1)) if len(x) > 1 else 0.0
def part(q, p): return sum(v for k, v in q.items() if k.startswith(p))
def tot(q): return part(q, 'P1') + part(q, 'P2')
def hum(c): return float(base[c]['hum']['p1']) - 1, float(base[c]['hum']['p2']) - 1


def metrics(run):
    codes = [c for c in CODES if c in run]
    d1 = [part(run[c], 'P1') - hum(c)[0] for c in codes]
    d2 = [part(run[c], 'P2') - hum(c)[1] for c in codes]
    dt = [a + b for a, b in zip(d1, d2)]
    dq = [abs(x) for x in d1 + d2]
    ap = sum(1 for c in codes if 1 + tot(run[c]) / 2 >= 3.95)
    return dict(n=len(codes), mq=mean(dq), in1=sum(x <= 1 + 1e-9 for x in dq) / len(dq), b1=mean(d1), b2=mean(d2), m1=mean([abs(x) for x in d1]), m2=mean([abs(x) for x in d2]), bt=mean(dt), mt=mean([abs(x) for x in dt]), ap=ap)


def load(name):
    d = json.load(open(os.path.join(HERE, f'variante-{name}.json'), encoding='utf-8'))
    runs = [d['runs'][k] for k in sorted(d['runs'], key=int) if len(d['runs'][k]) == len(CODES)]
    return d, runs


extra = {}
# corrida ya guardada en la app (misma configuración que "base35")
b = json.load(open(os.path.join(HERE, 'bench-gemini-3.5-flash.json'), encoding='utf-8'))['runs']
extra['base35'] = [b['1']] if len(b['1']) == len(CODES) else []

for name in sys.argv[1:]:
    d, runs = load(name)
    runs = extra.get(name, []) + runs
    print(f"\n== {name} | modelo {d['model']} | corridas completas {len(runs)} | costo US${d['costUsd']:.2f} | {mean([u['ms'] for u in d['usage']]) / 1000:.0f} s y US${mean([u['cost'] for u in d['usage']]):.3f} por prueba, salida media {mean([u['out'] for u in d['usage']]):.0f} tokens")
    ms = [metrics(r) for r in runs]
    for i, m in enumerate(ms, 1):
        print(f"  corrida {i}: error preg {m['mq']:.2f} | ±1: {100 * m['in1']:.0f}% | P1 sesgo {m['b1']:+.2f} err {m['m1']:.2f} | P2 sesgo {m['b2']:+.2f} err {m['m2']:.2f} | total sesgo {m['bt']:+.2f} err {m['mt']:.2f} | aprueba {m['ap']}")
    if len(ms) > 1:
        print(f"  promedio: error preg {mean([m['mq'] for m in ms]):.2f} (rango {min(m['mq'] for m in ms):.2f}–{max(m['mq'] for m in ms):.2f}, DE {sd([m['mq'] for m in ms]):.2f}) | P1 sesgo {mean([m['b1'] for m in ms]):+.2f} | P2 sesgo {mean([m['b2'] for m in ms]):+.2f} | total err {mean([m['mt'] for m in ms]):.2f} (rango {min(m['mt'] for m in ms):.2f}–{max(m['mt'] for m in ms):.2f})")
        rng = [max(tot(r[c]) for r in runs) - min(tot(r[c]) for r in runs) for c in CODES]
        same = mean([1.0 if len({r[c][n] for r in runs}) == 1 else 0.0 for c in CODES for n in NAMES])
        print(f"  variación entre corridas: cambio medio del total {mean(rng):.2f} pts (máx {max(rng):.1f}); subpreguntas idénticas en todas: {100 * same:.0f}%")
        avg = {c: {n: mean([r[c][n] for r in runs]) for n in NAMES} for c in CODES}
        m = metrics(avg)
        print(f"  promediando las corridas: error preg {m['mq']:.2f} | ±1: {100 * m['in1']:.0f}% | total sesgo {m['bt']:+.2f} err {m['mt']:.2f} | aprueba {m['ap']}")
    print('  totales: ' + ' | '.join(f"{c} " + '/'.join(f'{tot(r[c]):.1f}' for r in runs) + f" (h {sum(hum(c)):.1f})" for c in CODES))
    print('  P1:      ' + ' | '.join(f"{c} " + '/'.join(f"{part(r[c], 'P1'):.1f}" for r in runs) + f" (h {hum(c)[0]:.1f})" for c in CODES))
    print('  P2:      ' + ' | '.join(f"{c} " + '/'.join(f"{part(r[c], 'P2'):.1f}" for r in runs) + f" (h {hum(c)[1]:.1f})" for c in CODES))
    print('  media por subpregunta: ' + ' '.join(f"{n[3:]}={mean([r[c][n] for r in runs for c in CODES]):.2f}" for n in NAMES))

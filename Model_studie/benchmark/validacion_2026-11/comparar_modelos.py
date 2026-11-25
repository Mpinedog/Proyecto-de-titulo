# 21-nov-2026: compara dos modelos correctores sobre la MISMA muestra de validación,
# examen por examen (diseño pareado), contra la nota humana.
#
# Uso: python comparar_modelos.py <seleccion.json> <corridas_A.json> <corridas_B.json> \
#          --nombres "Gemini 3.6 Flash" "Gemini 4 Hydrogen" [--md salida.md]
#   corridas_*.json: de exportar.cjs (mismas claves AL / EDO). Todo fuera del repo.
#
# Primera corrida válida de cada examen en cada sesión; solo exámenes corregidos por
# ambos. Diferencias B − A con intervalo bootstrap pareado del 95 % (2.000 remuestreos,
# semilla fija): si el intervalo cruza el 0, la muestra no distingue a los modelos.
# Aprobación: tabla de McNemar (exámenes donde solo uno de los dos acierta).
# Salida con códigos (AL01…), sin nombres ni RUT.
import json, random, re, sys
from collections import defaultdict

args = sys.argv[1:]
md_out = None
if '--md' in args:
    i = args.index('--md'); md_out = args[i + 1]; del args[i:i + 2]
names_ab = ['A', 'B']
if '--nombres' in args:
    i = args.index('--nombres'); names_ab = args[i + 1:i + 3]; del args[i:i + 3]
SEL = json.load(open(args[0], encoding='utf-8'))
RA, RB = (json.load(open(a, encoding='utf-8')) for a in args[1:3])
QS = {'AL': ['P1', 'P2', 'P3'], 'EDO': ['P1', 'P2']}
num = lambda s: float(str(s).replace(',', '.'))
mean = lambda x: sum(x) / len(x) if x else float('nan')
dec = lambda x: ('−' if x < -0.005 else '+' if x > 0.005 else '') + f'{abs(x):.2f}'.replace('.', ',')
d0 = lambda x: ('−' if x < -0.005 else '') + f'{abs(x):.2f}'.replace('.', ',')

def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in (True, False))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def wkappa(a, h):
    r1 = lambda x: round(x + 1e-9, 1); a = [r1(x) for x in a]; h = [r1(x) for x in h]; n = len(a)
    obs = sum((x - y) ** 2 for x, y in zip(a, h)) / n; exp = sum((x - y) ** 2 for x in a for y in h) / (n * n)
    return 1 - obs / exp if exp else float('nan')

def first_ok(runs, k):
    by = defaultdict(list)
    for c in runs[k]['corridas']: by[c['archivo']].append(c)
    out = {n: next((c for c in cs if c['estado'] == 'ok' and c['nota'] is not None), None) for n, cs in by.items()}
    return {n: c for n, c in out.items() if c}, by

L = []; P = L.append
A, B = names_ab
P(f'# {B} contra {A} — muestra de validación del 8-nov (pareado)\n')
P(f'Generado con `sa/Model_studie/benchmark/validacion_2026-11/comparar_modelos.py`. Mismos exámenes, misma pauta y misma ruta; solo cambia el modelo corrector. Primera corrida válida de cada examen. Diferencia = {B} − {A}; intervalos bootstrap pareados del 95 %. Puntos por pregunta sobre 6; aprueba con nota ≥ 3,95.\n')
for k in ('AL', 'EDO'):
    if k not in RA or k not in RB: continue
    pre = 'recorr' if k == 'AL' else 'nota'
    hum = {}
    for r in SEL[k]:
        qn = [num(r[f'{pre}_{q}']) for q in QS[k]]
        hum[r['archivo'].split('/')[-1]] = ([x - 1 for x in qn], mean(qn))
    codes = {n: f'{k}{i + 1:02d}' for i, n in enumerate(sorted(hum))}
    oa, bya = first_ok(RA, k); ob, byb = first_ok(RB, k)
    names = sorted(n for n in hum if n in oa and n in ob)
    only = sorted(codes[n] for n in hum if (n in oa) != (n in ob))
    aiq = lambda c: [sum(num(s['score']) for s in (c['puntajes'] or []) if s['name'].split('.')[0] == q) for q in QS[k]]
    hu = [hum[n][1] for n in names]
    na = [oa[n]['nota'] for n in names]; nb = [ob[n]['nota'] for n in names]
    # error por pregunta medio de cada examen
    eq = lambda o, n: mean([abs(a - h) for a, h in zip(aiq(o[n]), hum[n][0])])
    ea = [eq(oa, n) for n in names]; eb = [eq(ob, n) for n in names]
    ga = [abs(a - h) for a, h in zip(na, hu)]; gb = [abs(b - h) for b, h in zip(nb, hu)]
    sa_ = [a - h for a, h in zip(na, hu)]; sb_ = [b - h for b, h in zip(nb, hu)]
    pa = [x >= 3.95 for x in na]; pb = [x >= 3.95 for x in nb]; ph = [x >= 3.95 for x in hu]
    rng = random.Random(7); m = len(names)
    def boot_diff(fa, fb):
        vals = []
        for _ in range(2000):
            idx = [rng.randrange(m) for _ in range(m)]
            va, vb = fa(idx), fb(idx)
            if va == va and vb == vb: vals.append(vb - va)
        vals.sort(); return vals[int(0.025 * len(vals))], vals[int(0.975 * len(vals)) - 1]
    sub = lambda xs, idx: [xs[i] for i in idx]
    rows = [
        ('Error por pregunta (/6)', lambda idx: mean(sub(ea, idx)), lambda idx: mean(sub(eb, idx))),
        ('Error de la nota', lambda idx: mean(sub(ga, idx)), lambda idx: mean(sub(gb, idx))),
        ('Sesgo de la nota', lambda idx: mean(sub(sa_, idx)), lambda idx: mean(sub(sb_, idx))),
        ('K corte 4,0', lambda idx: kappa(sub(pa, idx), sub(ph, idx)), lambda idx: kappa(sub(pb, idx), sub(ph, idx))),
        ('K ponderado cuadrático', lambda idx: wkappa(sub(na, idx), sub(hu, idx)), lambda idx: wkappa(sub(nb, idx), sub(hu, idx))),
    ]
    full = list(range(m))
    P(f'## {"Álgebra Lineal, Prueba 1 (dos pasos)" if k == "AL" else "EDO, Prueba 1 (un paso)"}\n')
    P(f'- **Exámenes comparados:** {m} (corregidos sin error por los dos)' + (f'; quedan fuera {", ".join(only)} (solo uno de los dos lo corrigió)' if only else '') + '.')
    P('')
    P(f'| Métrica | {A} | {B} | Diferencia | IC 95 % de la diferencia |'); P('|---|---|---|---|---|')
    for lab, fa, fb in rows:
        va, vb = fa(full), fb(full); lo, hi = boot_diff(fa, fb)
        P(f'| {lab} | {d0(va)} | {d0(vb)} | {dec(vb - va)} | {dec(lo)} a {dec(hi)} |')
    P('')
    P('| Pregunta | Sesgo ' + A + ' | Sesgo ' + B + ' | Error ' + A + ' | Error ' + B + ' |'); P('|---|---|---|---|---|')
    for i, q in enumerate(QS[k]):
        da = [aiq(oa[n])[i] - hum[n][0][i] for n in names]; db = [aiq(ob[n])[i] - hum[n][0][i] for n in names]
        P(f'| {q} | {dec(mean(da))} | {dec(mean(db))} | {d0(mean([abs(x) for x in da]))} | {d0(mean([abs(x) for x in db]))} |')
    ca = [x == y for x, y in zip(pa, ph)]; cb = [x == y for x, y in zip(pb, ph)]
    P(f'\n**Aprobación:** {A} acierta en {sum(ca)} de {m}, {B} en {sum(cb)}. Solo {A} acierta en {sum(x and not y for x, y in zip(ca, cb))}' +
      (f' ({", ".join(codes[n] for n, x, y in zip(names, ca, cb) if x and not y)})' if any(x and not y for x, y in zip(ca, cb)) else '') +
      f'; solo {B} en {sum(y and not x for x, y in zip(ca, cb))}' +
      (f' ({", ".join(codes[n] for n, x, y in zip(names, ca, cb) if y and not x)})' if any(y and not x for x, y in zip(ca, cb)) else '') + '.')
    better = sum(b < a - 0.05 for a, b in zip(ea, eb)); worse = sum(b > a + 0.05 for a, b in zip(ea, eb))
    P(f'\n**Examen por examen (error por pregunta):** {B} se acerca más al humano en {better} exámenes, se aleja en {worse} y empata (±0,05) en {m - better - worse}.')
    # consistencia de B
    rep = [n for n in SEL['repetir'][k] if len([c for c in byb.get(n, []) if c['estado'] == 'ok']) >= 3]
    repa = [n for n in SEL['repetir'][k] if len([c for c in bya.get(n, []) if c['estado'] == 'ok']) >= 3]
    def cons(by, rs):
        r = [max(g) - min(g) for g in ([c['nota'] for c in by[n] if c['estado'] == 'ok'][:3] for n in rs)]
        s = sum(len({x >= 3.95 for x in [c['nota'] for c in by[n] if c['estado'] == 'ok'][:3]}) == 1 for n in rs)
        return mean(r), s
    if rep and repa:
        (ra, sa2), (rb, sb2) = cons(bya, repa), cons(byb, rep)
        P(f'\n**Consistencia (3 corridas, transcripción nueva en cada una si es en dos pasos):** la nota cambia en promedio {d0(ra)} con {A} ({len(repa)} exámenes; aprobación estable en {sa2}) y {d0(rb)} con {B} ({len(rep)} exámenes; estable en {sb2}).')
    def fails(by):
        allr = [c for cs in by.values() for c in cs if not re.search(r'clave de API|tope de gasto|saldo', c['error'] or '')]
        return sum(c['estado'] != 'ok' or c['nota'] is None for c in allr), len(allr)
    fa_, ta_ = fails(bya); fb_, tb_ = fails(byb)
    okc = lambda by: [c for cs in by.values() for c in cs if c['costo'] is not None]
    cost = lambda by: f"{mean([c['costo'] for c in okc(by)]):.4f}".replace('.', ',')
    secs = lambda by: mean([c['segundos'] for c in okc(by)])
    P(f'\n**Fallas del modelo:** {fa_} de {ta_} corridas con {A}, {fb_} de {tb_} con {B}. **Costo por corrección:** US$ {cost(bya)} con {A} y {cost(byb)} con {B}; {secs(bya):.0f} s y {secs(byb):.0f} s (en dos pasos, el costo de una corrida incluye la transcripción solo si se hizo de nuevo).\n')
text = '\n'.join(L) + '\n'
sys.stdout.reconfigure(encoding='utf-8'); print(text)
if md_out: open(md_out, 'w', encoding='utf-8').write(text)
